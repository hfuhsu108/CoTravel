// 住宿（比照航班）：在文件→住宿新增；送出時自動在住宿期間每個日期的頭/尾建住宿項目。
// 沿用 itinerary/transports 慣例：薄包裝 Supabase、出錯即 throw（訊息交給 errMessage 顯示）。
// RLS 已限定只有該趟成員可讀寫（見 supabase/schema.sql 的 "members rw lodgings"）。
import { supabase } from './supabase'
import {
  addItem,
  dedupeDays,
  eachDate,
  headOrderIndex,
  listDays,
  listItems,
  moveItemToDay,
  nextOrderIndex,
} from './itinerary'
import { daysBetween, formatDateParen } from './date'
import { tzForCoords } from './time'
import type { Day, Item, Lodging } from './types'

export async function listLodgings(tripId: string): Promise<Lodging[]> {
  const { data, error } = await supabase
    .from('lodgings')
    .select('*')
    .eq('trip_id', tripId)
    .order('check_in', { ascending: true })
  if (error) throw error
  return (data ?? []) as Lodging[]
}

export interface CreateLodgingInput {
  trip_id: string
  name: string
  lat: number | null
  lng: number | null
  google_place_id: string | null
  photo_url?: string | null
  check_in: string // 'YYYY-MM-DD'
  check_out: string // 'YYYY-MM-DD'
  notes?: string | null
  doc_id?: string | null
}

type Role = 'night' | 'morning' // night＝當天最尾（回飯店睡）；morning＝當天最頭（從飯店出發）

interface Slot {
  date: string
  dayId: string
  role: Role
}

type Stay = Pick<Lodging, 'check_in' | 'check_out'>

// 住宿期間應有的站點：d<check_out 放當天最尾、d>check_in 放當天最頭。
// 落在旅程日範圍外的日期略過（不自動建 day）
function slotsOf(stay: Stay, days: Day[]): Slot[] {
  const dayByDate = new Map(days.map((d) => [d.date, d.id]))
  return eachDate(stay.check_in, stay.check_out).flatMap((date) => {
    const dayId = dayByDate.get(date)
    if (!dayId) return []
    // 先尾後頭：尾用 max+1、頭用 min-1，兩者互不影響（尾插入不改變 min）
    return [
      ...(date < stay.check_out ? [{ date, dayId, role: 'night' as const }] : []),
      ...(date > stay.check_in ? [{ date, dayId, role: 'morning' as const }] : []),
    ]
  })
}

async function addLodgingItem(lodging: Lodging, slot: Slot): Promise<void> {
  await addItem({
    trip_id: lodging.trip_id,
    type: 'point',
    status: 'scheduled',
    day_id: slot.dayId,
    name: lodging.name,
    lat: lodging.lat,
    lng: lodging.lng,
    google_place_id: lodging.google_place_id,
    photo_url: lodging.photo_url, // 飯店照片帶到行程地標
    lodging_id: lodging.id,
    lodging_auto: true, // 自動產生的頭/尾；手動複製本為 false，編輯住宿時不動它
    place_category: 'lodging',
    order_index: await (slot.role === 'night' ? nextOrderIndex : headOrderIndex)(slot.dayId),
  })
}

// 每個自動站點是「第幾天的早上或晚上」。旅程改期後站點跟著每日行程平移、訂房日期沒動，
// 所以先找出兩者差幾天（能讓最多站點對得上的平移量），再換算回訂房的第幾天
function rolesOf(autos: Item[], all: Item[], days: Day[], stay: Stay): Map<string, { offset: number; role: Role }> {
  const nights = daysBetween(stay.check_in, stay.check_out)
  const groups = days
    .map((d) => ({
      at: daysBetween(stay.check_in, d.date),
      dayItems: all.filter((i) => i.day_id === d.id).sort((a, b) => a.order_index - b.order_index),
    }))
    .map((g) => ({ ...g, mine: g.dayItems.filter((i) => autos.some((a) => a.id === i.id)) }))
    .filter((g) => g.mine.length > 0)
  const capacity = (offset: number) => (offset < 0 || offset > nights ? 0 : offset === 0 || offset === nights ? 1 : 2)

  let shift = 0
  let best = -1
  const candidates = new Set(groups.flatMap((g) => Array.from({ length: nights + 1 }, (_, k) => g.at - k)))
  for (const c of [...candidates].sort((a, b) => Math.abs(a) - Math.abs(b))) {
    const fit = groups.reduce((n, g) => n + Math.min(g.mine.length, capacity(g.at - c)), 0)
    if (fit > best) [best, shift] = [fit, c]
  }

  const out = new Map<string, { offset: number; role: Role }>()
  for (const { at, dayItems, mine } of groups) {
    const offset = at - shift
    if (capacity(offset) === 0) continue
    const first = mine[0]
    const last = mine[mine.length - 1]
    if (offset === 0) out.set(last.id, { offset, role: 'night' })
    else if (offset === nights) out.set(first.id, { offset, role: 'morning' })
    else if (mine.length > 1) {
      out.set(first.id, { offset, role: 'morning' })
      out.set(last.id, { offset, role: 'night' })
    } else {
      // 中間的日子只剩一站（另一站被刪過）：看它排在當天的前半還後半
      const before = dayItems.indexOf(first)
      const after = dayItems.length - 1 - before
      const morning = before === after ? !!first.departure_time : before < after
      out.set(first.id, { offset, role: morning ? 'morning' : 'night' })
    }
  }
  return out
}

export interface LodgingPlan {
  slots: { slot: Slot; item: Item | null }[] // item null＝要新增
  removed: Item[]
  removedNotes: string[] // 給使用者確認用：哪一天、上面填了什麼
}

// 試算改完之後每個站點去哪（不寫入）。原站點一律移動，不刪掉重建：
// 重建會弄丟手填的時間與備註，連帶刪掉交通、文件連結與提醒（Codex 2026-12-29）
export async function planLodgingUpdate(old: Lodging, next: Stay): Promise<LodgingPlan> {
  const [dayRows, all] = await Promise.all([listDays(old.trip_id), listItems(old.trip_id)])
  const days = dedupeDays(dayRows)
  const autos = all.filter((i) => i.lodging_id === old.id && i.lodging_auto)
  const roles = rolesOf(autos, all, days, old)

  // 晚數沒變＝整段平移，照第幾晚對應；晚數有變＝照訂房日期對應，沒取消的那幾晚留在原日期
  const sameLength = daysBetween(old.check_in, old.check_out) === daysBetween(next.check_in, next.check_out)
  const slots = slotsOf(next, days).map((slot) => ({ slot, item: null as Item | null }))
  const left = new Set(autos)
  const take = (s: { slot: Slot; item: Item | null }, fits: (i: Item) => boolean) => {
    if (s.item) return
    const hit = [...left].find(fits)
    if (!hit) return
    s.item = hit
    left.delete(hit)
  }
  for (const s of slots) {
    const offset = daysBetween(sameLength ? next.check_in : old.check_in, s.slot.date)
    take(s, (i) => roles.get(i.id)?.offset === offset && roles.get(i.id)?.role === s.slot.role)
  }
  // 對不上日期的，補進同樣是早上（或晚上）的空位；看不出角色的（被移出當天）最後補
  for (const s of slots) take(s, (i) => roles.get(i.id)?.role === s.slot.role)
  for (const s of slots) take(s, (i) => !roles.has(i.id))

  const whenOf = (i: Item) => (days.find((d) => d.id === i.day_id)?.date ?? '') + (roles.get(i.id)?.role === 'night' ? 2 : 1)
  const removed = [...left].sort((a, b) => whenOf(a).localeCompare(whenOf(b)))
  return { slots, removed, removedNotes: await describeRemoved(removed, days, roles) }
}

async function describeRemoved(
  removed: Item[],
  days: Day[],
  roles: Map<string, { role: Role }>,
): Promise<string[]> {
  if (removed.length === 0) return []
  const ids = removed.map((i) => i.id)
  const [docs, from, to, reminders] = await Promise.all([
    supabase.from('document_items').select('item_id').in('item_id', ids),
    supabase.from('transports').select('from_item_id').in('from_item_id', ids),
    supabase.from('transports').select('to_item_id').in('to_item_id', ids),
    supabase.from('reminders').select('target_id').eq('target_type', 'item').in('target_id', ids),
  ])
  const failed = [docs, from, to, reminders].find((r) => r.error)
  if (failed?.error) throw failed.error
  const count = (rows: unknown[] | null, id: string) =>
    (rows ?? []).filter((r) => Object.values(r as Record<string, unknown>).includes(id)).length

  return removed.map((i) => {
    const date = days.find((d) => d.id === i.day_id)?.date
    const role = roles.get(i.id)?.role
    const linked = [
      [count(docs.data, i.id), '份文件連結'],
      [count(from.data, i.id) + count(to.data, i.id), '段交通'],
      [count(reminders.data, i.id), '個提醒'],
    ] as const
    const filled = [
      i.scheduled_time && `${i.scheduled_time.slice(0, 5)} 抵達`,
      i.departure_time && `${i.departure_time.slice(0, 5)} 離開`,
      i.stay_minutes != null && `停留 ${i.stay_minutes} 分`,
      i.alias && `別名「${i.alias}」`,
      i.notes && `備註「${i.notes}」`,
      ...linked.map(([n, what]) => n > 0 && `${n} ${what}`),
    ].filter(Boolean)
    const where = date
      ? `${formatDateParen(date)}${role ? (role === 'morning' ? '早上' : '晚上') : ''}`
      : '未排入日期'
    return `${where}：${filled.length > 0 ? filled.join('、') : '沒有手填內容'}`
  })
}

// 先移動、補新增，最後才刪：中途失敗時原站點都還在，重存會重新試算接著做完
async function applyLodgingPlan(lodging: Lodging, plan: LodgingPlan): Promise<void> {
  for (const { slot, item } of plan.slots) {
    if (!item) {
      await addLodgingItem(lodging, slot)
      continue
    }
    if (item.day_id !== slot.dayId) await moveItemToDay(item.id, slot.dayId, slot.role === 'night' ? 'end' : 'head')
    const moved =
      item.lat !== lodging.lat ||
      item.lng !== lodging.lng ||
      (item.google_place_id ?? null) !== (lodging.google_place_id ?? null)
    if (!moved && item.name === lodging.name) continue
    const { error } = await supabase
      .from('items')
      .update({
        name: lodging.name,
        lat: lodging.lat,
        lng: lodging.lng,
        google_place_id: lodging.google_place_id,
        photo_url: lodging.photo_url,
        timezone: tzForCoords(lodging.lat, lodging.lng),
        // 換了一間飯店：舊飯店的別名與營業時間不能留著
        ...(moved ? { alias: null, opening_hours: null, hours_fetched_at: null } : {}),
      })
      .eq('id', item.id)
    if (error) throw error
    if (!moved) continue
    // 到舊飯店的路線與車程已經不對，留著會算錯抵達時間；自訂交通有手填內容，留給使用者自己改
    for (const end of ['from_item_id', 'to_item_id']) {
      const res = await supabase
        .from('transports')
        .delete()
        .eq(end, item.id)
        .in('mode', ['walk', 'transit', 'drive', 'bike'])
      if (res.error) throw res.error
    }
  }
  if (plan.removed.length === 0) return
  const { error } = await supabase
    .from('items')
    .delete()
    .in('id', plan.removed.map((i) => i.id))
  if (error) throw error
}

export async function createLodging(input: CreateLodgingInput): Promise<Lodging> {
  const {
    data: { session },
  } = await supabase.auth.getSession()
  const created_by = session?.user.id ?? null

  const { data, error } = await supabase
    .from('lodgings')
    .insert({
      trip_id: input.trip_id,
      name: input.name,
      lat: input.lat,
      lng: input.lng,
      google_place_id: input.google_place_id,
      photo_url: input.photo_url ?? null,
      timezone: tzForCoords(input.lat, input.lng),
      check_in: input.check_in,
      check_out: input.check_out,
      doc_id: input.doc_id ?? null,
      notes: input.notes ?? null,
      created_by,
    })
    .select()
    .single()
  if (error) throw error
  const lodging = data as Lodging
  for (const slot of slotsOf(lodging, dedupeDays(await listDays(lodging.trip_id)))) await addLodgingItem(lodging, slot)
  return lodging
}

export interface UpdateLodgingInput {
  name?: string
  lat?: number | null
  lng?: number | null
  google_place_id?: string | null
  photo_url?: string | null
  check_in?: string
  check_out?: string
  notes?: string | null
  doc_id?: string | null
}

// plan＝使用者看過的那份試算（planLodgingUpdate）：要刪哪幾站以它為準，不在這裡另外決定
export async function updateLodging(id: string, patch: UpdateLodgingInput, plan: LodgingPlan): Promise<Lodging> {
  const update: Record<string, unknown> = { ...patch }
  // 座標變更時重算時區
  if (patch.lat !== undefined || patch.lng !== undefined) {
    update.timezone = tzForCoords(patch.lat ?? null, patch.lng ?? null)
  }
  const { data, error } = await supabase
    .from('lodgings')
    .update(update)
    .eq('id', id)
    .select()
    .single()
  if (error) throw error
  const lodging = data as Lodging
  await applyLodgingPlan(lodging, plan)
  return lodging
}

// 刪除住宿：items.lodging_id on delete cascade → 自動清掉住宿項目。訂房單檔保留。
export async function removeLodging(id: string): Promise<void> {
  const { error } = await supabase.from('lodgings').delete().eq('id', id)
  if (error) throw error
}
