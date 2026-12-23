import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { supabase } from './supabase'
import { getTripWithMembers } from './api'
import { getLatestForeignActivity } from './activity'
import type { ActivityEntry, TripMemberWithProfile, TripPerson, TripWithMembers } from './types'

// 即時同步（階段 6）：單一 channel 訂閱該 trip 的資料表變更。
// 鐵律：事件 payload 一律不讀內容、只當「該表變了」的訊號 → bump tick，
// 由各分頁依 tripId refetch（refetch 受 RLS 保護）。原因：Realtime 的 DELETE
// 事件不套 RLS 也不吃 filter（官方行為），payload 內容不可信也不完整。
// activity_log 例外：INSERT 有套 RLS 與 filter，payload.new 可直接拿來顯示 banner。

export type TableKey =
  | 'items'
  | 'area_candidates'
  | 'transports'
  | 'lodgings'
  | 'documents'
  | 'checklists'
  | 'checklist_items'
  | 'bookmark_lists'
  | 'reminders'
  | 'days' // 旅程日期（trips／days 任一變動）

// 主頻道訂閱的表。days 不在這裡：它另開頻道（見下方），未跑 SQL 時訂閱失敗才不會連累這些表
const CHANNEL_TABLES: TableKey[] = [
  'items',
  'area_candidates',
  'transports',
  'lodgings',
  'documents',
  'checklists',
  'checklist_items',
  'bookmark_lists',
  'reminders',
]

const ZERO_TICKS: Record<TableKey, number> = {
  items: 0,
  area_candidates: 0,
  transports: 0,
  lodgings: 0,
  documents: 0,
  checklists: 0,
  checklist_items: 0,
  bookmark_lists: 0,
  reminders: 0,
  days: 0,
}
const TABLE_KEYS = Object.keys(ZERO_TICKS) as TableKey[]
// 離開畫面超過這個時間再回來就全部重讀：手機把 App 放到背景時連線可能悄悄中斷，事件也就漏了
const RESUME_RELOAD_MS = 30_000

export interface TripRealtimeValue {
  // 各表變更遞增 counter：分頁 useEffect 訂閱後靜默 refetch
  ticks: Record<TableKey, number>
  // 自己存檔成功後直接通知其他分頁重讀：分頁保留在背景時，若只等即時事件，
  // 事件晚到的那段時間切過去會看到舊資料（Codex 2026-12-17：文件頁改航班，地圖頁仍是舊的天）
  bumpLocal: (keys: TableKey[]) => void
  // 旅程本體（Provider 載一次；設定頁判斷「我是否建立者」用 created_by）
  trip: TripWithMembers | null
  // 旅程成員（banner / 最近改動 / 清單分頁共用）；trip_name 為這趟的自訂顯示名稱
  members: TripMemberWithProfile[]
  // 旅伴名額（設定頁改名、加入後選名稱、訂位代號標誰的）
  people: TripPerson[]
  // 名額變動（改名、認領）遞增：自己載成員的分頁（文件匣）據此重讀
  peopleTick: number
  reloadPeople: () => Promise<void>
  // 鈴鐺紅點：有比 lastSeen 新、且非自己的 activity
  unread: boolean
  // 對方最新改動（只由即時事件設定，驅動 banner；初始載入不彈舊訊息）
  latest: ActivityEntry | null
  markSeen: () => void
  dismissBanner: () => void
}

const TripRealtimeContext = createContext<TripRealtimeValue | null>(null)

function seenKey(tripId: string): string {
  return `cotravel:activitySeen:${tripId}`
}

export function TripRealtimeProvider({
  tripId,
  meId,
  children,
}: {
  tripId: string
  meId: string
  children: ReactNode
}) {
  const [ticks, setTicks] = useState<Record<TableKey, number>>(ZERO_TICKS)
  const [trip, setTrip] = useState<TripWithMembers | null>(null)
  const [members, setMembers] = useState<TripMemberWithProfile[]>([])
  const [unread, setUnread] = useState(false)
  const [latest, setLatest] = useState<ActivityEntry | null>(null)

  // 已知最新一筆對方活動的時間：markSeen 存它而非 client now，避免兩端時鐘誤差
  const latestForeignAtRef = useRef<string | null>(null)

  const bumpAll = useCallback(() => {
    setTicks((t) => {
      const next = { ...t }
      for (const k of TABLE_KEYS) next[k] = t[k] + 1
      return next
    })
  }, [])

  // 查對方最新活動並比對 lastSeen → 設定紅點（初始載入與斷線重連後補課用）
  const refreshUnread = useCallback(async () => {
    try {
      const entry = await getLatestForeignActivity(tripId, meId)
      if (!entry) return
      latestForeignAtRef.current = entry.created_at
      const seen = localStorage.getItem(seenKey(tripId))
      // timestamptz 一律為同格式 ISO 字串，字串比較即時間比較
      if (!seen || entry.created_at > seen) setUnread(true)
    } catch (e) {
      console.warn('[realtime] 讀取未讀活動失敗', e)
    }
  }, [tripId, meId])

  const [people, setPeople] = useState<TripPerson[]>([])
  const [peopleTick, setPeopleTick] = useState(0)

  // 成員與名額一起讀（名稱要套到成員上）。成員本身異動極罕見；名額改名、認領則靠下方頻道即時更新
  const reloadPeople = useCallback(async () => {
    try {
      const t = await getTripWithMembers(tripId)
      if (!t) return
      setTrip(t)
      setMembers(t.members)
      setPeople(t.people ?? [])
    } catch (e) {
      console.warn('[realtime] 載入成員失敗', e)
    }
  }, [tripId])

  useEffect(() => {
    void reloadPeople()
  }, [reloadPeople])

  const reloadDates = useCallback(() => {
    void reloadPeople() // 頂列的旅程名與日期
    setTicks((t) => ({ ...t, days: t.days + 1 }))
  }, [reloadPeople])

  // 旅程改名、改期也另開頻道：第 15 節 SQL 未跑時這條沒有事件，靠下方改動紀錄 trip_update 補上
  useEffect(() => {
    if (!tripId) return
    const ch = supabase
      .channel(`trip-dates-${tripId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'trips', filter: `id=eq.${tripId}` }, reloadDates)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'days', filter: `trip_id=eq.${tripId}` }, reloadDates)
      .subscribe()
    return () => {
      void supabase.removeChannel(ch)
    }
  }, [tripId, reloadDates])

  // 名額另開一條頻道：第 13 節 SQL 未跑（表不在 publication）時訂閱失敗，不可連累主頻道其他表
  useEffect(() => {
    if (!tripId) return
    const ch = supabase
      .channel(`trip-people-${tripId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'trip_people', filter: `trip_id=eq.${tripId}` }, () => {
        void reloadPeople()
        setPeopleTick((n) => n + 1)
      })
      .subscribe()
    return () => {
      void supabase.removeChannel(ch)
    }
  }, [tripId, reloadPeople])

  // 斷線重連、從背景回來：這段時間的事件可能漏接，全部重讀補上
  const catchUp = useCallback(() => {
    bumpAll()
    void reloadPeople()
    void refreshUnread()
  }, [bumpAll, reloadPeople, refreshUnread])

  useEffect(() => {
    if (!tripId || !meId) return
    void refreshUnread()

    const wasSubscribedRef = { current: false }
    let channel = supabase.channel(`trip-${tripId}`)
    for (const table of CHANNEL_TABLES) {
      channel = channel.on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table,
          // area_candidates 無 trip_id 欄位 → 不掛 filter（INSERT/UPDATE 靠 RLS 限縮）
          ...(table === 'area_candidates' ? {} : { filter: `trip_id=eq.${tripId}` }),
        },
        () => setTicks((t) => ({ ...t, [table]: t[table] + 1 })),
      )
    }
    channel = channel.on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'activity_log', filter: `trip_id=eq.${tripId}` },
      (payload) => {
        const entry = payload.new as ActivityEntry
        // 改期的紀錄最後才寫入，收到時日期已全部改完。自己在另一台裝置改的也算，所以放在下面的判斷之前
        if (entry.action === 'trip_update') reloadDates()
        if (entry.user_id === meId) return
        latestForeignAtRef.current = entry.created_at
        setLatest(entry)
        setUnread(true)
      },
    )
    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        if (wasSubscribedRef.current) {
          // 斷線重連：離線期間的事件已漏接，全表 refetch + 重查未讀補課
          catchUp()
        }
        wasSubscribedRef.current = true
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        // realtime-js 內建自動重試，這裡只留線索
        console.warn('[realtime] channel 狀態異常', status)
      }
    })

    return () => {
      void supabase.removeChannel(channel)
    }
  }, [tripId, meId, catchUp, refreshUnread, reloadDates])

  useEffect(() => {
    let hiddenAt: number | null = null
    function onVisibility() {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now()
        return
      }
      if (hiddenAt !== null && Date.now() - hiddenAt > RESUME_RELOAD_MS && navigator.onLine) catchUp()
      hiddenAt = null
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [catchUp])

  const markSeen = useCallback(() => {
    localStorage.setItem(
      seenKey(tripId),
      latestForeignAtRef.current ?? new Date().toISOString(),
    )
    setUnread(false)
  }, [tripId])

  const dismissBanner = useCallback(() => setLatest(null), [])

  const bumpLocal = useCallback((keys: TableKey[]) => {
    setTicks((t) => {
      const next = { ...t }
      for (const k of keys) next[k] = t[k] + 1
      return next
    })
  }, [])

  const value: TripRealtimeValue = {
    ticks,
    bumpLocal,
    trip,
    members,
    people,
    peopleTick,
    reloadPeople,
    unread,
    latest,
    markSeen,
    dismissBanner,
  }
  return <TripRealtimeContext.Provider value={value}>{children}</TripRealtimeContext.Provider>
}

export function useTripRealtime(): TripRealtimeValue {
  const ctx = useContext(TripRealtimeContext)
  if (!ctx) throw new Error('useTripRealtime 必須在 TripRealtimeProvider 內使用')
  return ctx
}
