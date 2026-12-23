// Supabase Edge Function：每分鐘由 pg_cron 呼叫，檢查到期提醒並發送 Web Push。
// 先執行 schema.sql 第 15 節（用到 suspended／attempts／sent_to／delivery_status 欄位）再部署。
// 部署：supabase functions deploy check-reminders
// 密鑰：VAPID_PUBLIC_KEY、VAPID_PRIVATE_KEY、VAPID_SUBJECT（supabase secrets set ...）

import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3'

const supabaseUrl = Deno.env.get('SUPABASE_URL')!
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const vapidPublicKey = Deno.env.get('VAPID_PUBLIC_KEY')!
const vapidPrivateKey = Deno.env.get('VAPID_PRIVATE_KEY')!
const vapidSubject = Deno.env.get('VAPID_SUBJECT') || 'mailto:noreply@cotravel.app'

webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey)

const supabase = createClient(supabaseUrl, serviceRoleKey)

interface Reminder {
  id: string
  trip_id: string
  target_type: string
  target_id: string
  target_name: string
  template: string
  message: string | null
  fire_at: string
  offset_minutes: number
  attempts: number
  sent_to: string[]
}

interface PushSub {
  id: string
  endpoint: string
  keys_p256dh: string
  keys_auth: string
}

const TEMPLATE_LABELS: Record<string, string> = {
  restaurant: '餐廳訂位提醒',
  checkin: '線上劃位提醒',
  airport_arrival: '機場提早抵達提醒',
  boarding: '登機提醒',
  checkout: '退房提醒',
  custom: '提醒',
}

// 暫時性失敗（推播服務或資料庫忙線）下一分鐘再試；超過這個次數才放棄並標成「沒有送達」
const MAX_ATTEMPTS = 30

type Outcome = { status: 'sent' | 'failed' | 'no_device' | 'retry'; sentTo: string[] }

// 發送一則提醒給這趟的所有裝置。查詢失敗會 throw，由呼叫端當成「稍後再試」，不可當成沒有裝置。
async function deliver(reminder: Reminder): Promise<Outcome> {
  const { data: members, error: memErr } = await supabase
    .from('trip_members')
    .select('user_id')
    .eq('trip_id', reminder.trip_id)
  if (memErr) throw memErr
  if (!members || members.length === 0) return { status: 'no_device', sentTo: [] }

  const { data: subs, error: subErr } = await supabase
    .from('push_subscriptions')
    .select('id, endpoint, keys_p256dh, keys_auth')
    .in('user_id', members.map((m: { user_id: string }) => m.user_id))
  if (subErr) throw subErr

  const sentTo = [...(reminder.sent_to ?? [])]
  let transient = false

  const payload = JSON.stringify({
    title: TEMPLATE_LABELS[reminder.template] || '同行提醒',
    body: reminder.message ? `${reminder.target_name}：${reminder.message}` : reminder.target_name,
    tag: `reminder-${reminder.id}`,
    url: `/CoTravel/#/trips/${reminder.trip_id}/map`,
  })

  for (const sub of (subs ?? []) as PushSub[]) {
    if (sentTo.includes(sub.id)) continue // 前一次已送達這台，重試時不再響
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.keys_p256dh, auth: sub.keys_auth } },
        payload,
        // urgency high：讓 FCM 用高優先級，穿透 Android Doze（螢幕關閉省電）即時喚醒裝置；
        // TTL 1 小時：到期提醒過久才送已無意義，避免裝置長時間離線後補送過時通知。
        { urgency: 'high', TTL: 3600 },
      )
      sentTo.push(sub.id)
    } catch (pushErr: unknown) {
      const status = (pushErr as { statusCode?: number }).statusCode
      // 410 Gone / 404：訂閱已失效，清除（不是暫時失敗，重試也沒用）
      if (status === 410 || status === 404) {
        const { error } = await supabase.from('push_subscriptions').delete().eq('id', sub.id)
        if (error) console.warn('[push] 清除失效訂閱失敗', error)
      } else {
        transient = true
        console.error('[push] 發送失敗，稍後重試', sub.id, status, pushErr)
      }
    }
  }

  if (transient && (reminder.attempts ?? 0) + 1 < MAX_ATTEMPTS) return { status: 'retry', sentTo }
  if (sentTo.length > 0) return { status: 'sent', sentTo }
  return { status: transient ? 'failed' : 'no_device', sentTo }
}

Deno.serve(async (req) => {
  // 僅接受 POST（pg_cron 用 net.http_post 呼叫）
  if (req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 })
  }

  try {
    // 查到期且未觸發的提醒（suspended＝對象目前沒有時間）
    const { data: dueReminders, error: remErr } = await supabase
      .from('reminders')
      .select('*')
      .lte('fire_at', new Date().toISOString())
      .eq('fired', false)
      .eq('suspended', false)
      // 先處理試過最少次的：一批送不出去的提醒不會把後面的擋住
      .order('attempts', { ascending: true })
      .order('fire_at', { ascending: true })
      .limit(50)

    if (remErr) throw remErr

    let processed = 0
    let retrying = 0
    for (const reminder of (dueReminders ?? []) as Reminder[]) {
      let outcome: Outcome
      try {
        outcome = await deliver(reminder)
      } catch (e) {
        console.error('[check-reminders] 讀取收件裝置失敗，稍後重試', reminder.id, e)
        outcome = {
          status: (reminder.attempts ?? 0) + 1 < MAX_ATTEMPTS ? 'retry' : 'failed',
          sentTo: reminder.sent_to ?? [],
        }
      }
      const done = outcome.status !== 'retry'
      const { error: upErr } = await supabase
        .from('reminders')
        .update({
          fired: done,
          attempts: (reminder.attempts ?? 0) + 1,
          sent_to: outcome.sentTo,
          delivery_status: done ? outcome.status : null,
        })
        .eq('id', reminder.id)
        // 發送期間使用者剛好改了時間：那筆已是新的提醒，不可被標成已通知
        .eq('fire_at', reminder.fire_at)
      if (upErr) console.error('[check-reminders] 更新提醒狀態失敗', reminder.id, upErr)
      if (done) processed++
      else retrying++
    }

    return Response.json({ processed, retrying })
  } catch (err) {
    console.error('[check-reminders] 執行失敗', err)
    return Response.json({ error: String(err) }, { status: 500 })
  }
})
