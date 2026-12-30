// 行程核心資料存取（階段 2）：days / items / area_candidates 的 CRUD。
// 沿用 api.ts 的慣例：薄包裝 Supabase、出錯即 throw（訊息交給 errMessage 顯示）。
// RLS 已限定只有該趟成員可讀寫（見 supabase/schema.sql），故這裡不再自行過濾成員。
import { supabase } from './supabase'
import { tzForCoords } from './time'
import type { AreaCandidate, Day, Item, ItemStatus, ItemType, Trip } from './types'

// 顯示名稱（功能 1）：有別名用別名，否則用原名。搜尋/Google 詳情仍用原 name/google_place_id。
export function displayName(item: Pick<Item, 'alias' | 'name'>): string {
  return item.alias?.trim() || item.name
}

// ---- 日期工具（避免時區誤差：以本地年月日逐日遞增） ----
function todayStr(): string {
  const n = new Date()
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`
}

// 回傳 start..end（含兩端）每一天的 'YYYY-MM-DD'；end < start 時退回只含 start。
export function eachDate(start: string, end: string): string[] {
  const [sy, sm, sd] = start.split('-').map(Number)
  const [ey, em, ed] = end.split('-').map(Number)
  const cur = new Date(sy, sm - 1, sd)
  const last = new Date(ey, em - 1, ed)
  if (last < cur) return [start]
  const dates: string[] = []
  // guard 上限避免異常大區間把畫面灌爆（旅程一般不會超過一年）
  for (let guard = 0; cur <= last && guard < 366; guard++) {
    const y = cur.getFullYear()
    const m = String(cur.getMonth() + 1).padStart(2, '0')
    const d = String(cur.getDate()).padStart(2, '0')
    dates.push(`${y}-${m}-${d}`)
    cur.setDate(cur.getDate() + 1)
  }
  return dates
}

// ---- days ----

export async function listDays(tripId: string): Promise<Day[]> {
  const { data, error } = await supabase
    .from('days')
    .select('*')
    .eq('trip_id', tripId)
    // 次序鍵 created_at：萬一 DB 殘留重複 day_index，去重時能穩定保留最早建立的那筆
    .order('day_index', { ascending: true })
    .order('created_at', { ascending: true })
  if (error) throw error
  return (data ?? []) as Day[]
}

// 依 day_index 去重，保留每組第一筆（防禦：即使 DB 殘留重複日，UI 也只顯示一份且穩定）
export function dedupeDays(days: Day[]): Day[] {
  const seen = new Set<number>()
  const out: Day[] = []
  for (const d of days) {
    if (seen.has(d.day_index)) continue
    seen.add(d.day_index)
    out.push(d)
  }
  return out
}

// 冪等：trip 已有 days 直接回傳；否則依 start_date..end_date 逐日建立。
// 無日期的 trip → 建單一 Day 1（date=今天），讓使用者仍能加項目（UI 另提示可補日期）。
// 併發保護：days 有 (trip_id, day_index) 唯一約束（見 supabase/schema.sql），
// React StrictMode 重複觸發或兩人同時首開時，第二次 insert 會撞 23505 → 視為已建立、讀回即可。
export async function ensureDays(trip: Trip): Promise<Day[]> {
  const existing = await listDays(trip.id)
  if (existing.length > 0) return dedupeDays(existing)

  const dates =
    trip.start_date && trip.end_date
      ? eachDate(trip.start_date, trip.end_date)
      : trip.start_date
        ? [trip.start_date]
        : [todayStr()]

  const rows = dates.map((date, i) => ({ trip_id: trip.id, date, day_index: i + 1 }))
  const { error } = await supabase.from('days').insert(rows)
  if (error && error.code !== '23505') throw error
  return dedupeDays(await listDays(trip.id))
}

// ---- items ----

export async function listItems(tripId: string): Promise<Item[]> {
  const { data, error } = await supabase
    .from('items')
    .select('*')
    .eq('trip_id', tripId)
    .order('order_index', { ascending: true })
  if (error) throw error
  return (data ?? []) as Item[]
}

export interface AddItemInput {
  trip_id: string
  type: ItemType
  status: ItemStatus
  day_id?: string | null
  name: string
  lat?: number | null
  lng?: number | null
  google_place_id?: string | null
  photo_url?: string | null
  scheduled_time?: string | null // 抵達時間
  departure_time?: string | null // 離開時間（功能 4；航班出發機場用：起飛時間）
  stay_minutes?: number | null
  time_slot?: string | null
  radius_m?: number | null
  is_bookmarked?: boolean // 省略時：非住宿項目一律 true（已排入＝在書籤），住宿項目 false
  tags?: string[]
  place_category?: string | null // 地點類型（lib/placeCategory）；null＝待背景辨識
  timezone?: string | null // 省略時：有座標則自動由 tz-lookup 推得
  alias?: string | null // 自定義別名（功能 1）
  lodging_id?: string | null // 住宿自動產生的項目掛在此 lodging（住宿管理）
  lodging_auto?: boolean // 住宿自動產生的頭/尾＝true；手動複製本＝false
  order_index?: number // 提供時直接用（住宿頭/尾定位）；否則自動接末位
  notes?: string | null
}

// 取某天現有 order_index 的下一個（接在末位）
export async function nextOrderIndex(dayId: string): Promise<number> {
  const { data, error } = await supabase
    .from('items')
    .select('order_index')
    .eq('day_id', dayId)
    .order('order_index', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw error
  return data ? (data as { order_index: number }).order_index + 1 : 0
}

// 取某天現有最小 order_index 的前一位（插在最前）；空天回 0。住宿「最頭」用。
export async function headOrderIndex(dayId: string): Promise<number> {
  const { data, error } = await supabase
    .from('items')
    .select('order_index')
    .eq('day_id', dayId)
    .order('order_index', { ascending: true })
    .limit(1)
    .maybeSingle()
  if (error) throw error
  return data ? (data as { order_index: number }).order_index - 1 : 0
}

export async function addItem(input: AddItemInput): Promise<Item> {
  // created_by 設為目前使用者（詳情頁「誰加的」頭像用）；getSession 讀本地快取、不打網路
  const {
    data: { session },
  } = await supabase.auth.getSession()
  const created_by = session?.user.id ?? null

  const order_index =
    input.order_index ??
    (input.status === 'scheduled' && input.day_id ? await nextOrderIndex(input.day_id) : 0)

  const { data, error } = await supabase
    .from('items')
    .insert({
      trip_id: input.trip_id,
      day_id: input.day_id ?? null,
      type: input.type,
      status: input.status,
      name: input.name,
      lat: input.lat ?? null,
      lng: input.lng ?? null,
      google_place_id: input.google_place_id ?? null,
      photo_url: input.photo_url ?? null,
      scheduled_time: input.scheduled_time ?? null,
      departure_time: input.departure_time ?? null,
      stay_minutes: input.stay_minutes ?? null,
      time_slot: input.time_slot ?? null,
      radius_m: input.radius_m ?? null,
      // 已加入的地點一律也在書籤（2026-12 定案）；住宿項目除外，否則同一間飯店會在書籤重複出現
      is_bookmarked: input.is_bookmarked ?? input.lodging_id == null,
      tags: input.tags ?? [],
      place_category: input.place_category ?? null,
      // 有座標就自動推時區（功能 5）；通知/換算用
      timezone: input.timezone ?? tzForCoords(input.lat, input.lng),
      alias: input.alias ?? null,
      lodging_id: input.lodging_id ?? null,
      lodging_auto: input.lodging_auto ?? false,
      notes: input.notes ?? null,
      order_index,
      created_by,
    })
    .select()
    .single()
  if (error) throw error
  return data as Item
}

// 部分更新（notes / scheduled_time / time_slot / radius_m / name / tags / is_bookmarked…）
export type ItemPatch = Partial<
  Pick<
    Item,
    | 'name'
    | 'alias'
    | 'notes'
    | 'scheduled_time'
    | 'departure_time'
    | 'stay_minutes'
    | 'time_slot'
    | 'radius_m'
    | 'tags'
    | 'is_bookmarked'
    | 'photo_url'
    | 'opening_hours'
    | 'hours_fetched_at'
    | 'place_category'
  >
>

// 旅伴在我編輯期間先改了同一欄。current＝資料庫現在的樣子，讓畫面顯示對方改成什麼
export class ItemConflictError extends Error {
  constructor(readonly current: Item) {
    super('旅伴剛改過這一欄，你打的內容還沒儲存')
  }
}

// 存的時間帶秒（12:00:00）、畫面上不帶，比較前要對齊
const comparable = (v: unknown) =>
  typeof v === 'string' && /^\d\d:\d\d:\d\d$/.test(v) ? v.slice(0, 5) : (v ?? null)

// base＝開始編輯時看到的值：資料庫還是那個值才寫入，否則後存的人會無聲蓋掉先存的人。
// 不給 base 就照舊直接寫（背景補資料、使用者已看過對方的值並決定覆蓋）。
export async function updateItem(id: string, patch: ItemPatch, base?: ItemPatch): Promise<Item> {
  if (base) {
    // 先讀再比，不把原值放進更新條件：條件走網址，長備註會超過網址長度上限
    const { data, error } = await supabase.from('items').select('*').eq('id', id).maybeSingle()
    if (error) throw error
    if (!data) throw new Error('這個地點已經被旅伴刪除')
    const current = data as Item
    const matches = (want: ItemPatch) =>
      Object.entries(want).every(([k, v]) => comparable(current[k as keyof Item]) === comparable(v))
    // 兩人剛好改成一樣（或上一次其實寫成了、只是沒收到回應）：不算衝突
    if (matches(patch)) return current
    if (!matches(base)) throw new ItemConflictError(current)
  }
  const { data, error } = await supabase.from('items').update(patch).eq('id', id).select().single()
  if (error) throw error
  return data as Item
}

// 移到某天（書籤→排入某天也走這支：設 status=scheduled、day_id、接末位 order_index）。
// 功能 2：不動 is_bookmarked，故從書籤排入某天後，該地點仍留在書籤列表。
// position='head' 插在最前（航班改期時的抵達機場：一落地就是當天第一站）。
export async function moveItemToDay(itemId: string, dayId: string, position: 'end' | 'head' = 'end'): Promise<Item> {
  const order_index = position === 'head' ? await headOrderIndex(dayId) : await nextOrderIndex(dayId)
  const { data, error } = await supabase
    .from('items')
    .update({ day_id: dayId, status: 'scheduled', order_index })
    .eq('id', itemId)
    .select()
    .single()
  if (error) throw error
  return data as Item
}

// 同一天內依新順序寫 order_index。走資料庫函式一次寫完，斷線時不會只改到一半。
// 函式還不存在（第 15 節 SQL 未跑）時退回逐筆寫入。
export async function reorderItems(dayId: string, orderedIds: string[]): Promise<void> {
  const { error: rpcError } = await supabase.rpc('reorder_day_items', { p_day: dayId, p_ids: orderedIds })
  if (!rpcError) return
  if (rpcError.code !== 'PGRST202') throw rpcError
  await Promise.all(
    orderedIds.map((id, i) =>
      supabase
        .from('items')
        .update({ order_index: i })
        .eq('id', id)
        .then(({ error }) => {
          if (error) throw error
        }),
    ),
  )
}

export async function removeItem(id: string): Promise<void> {
  // area_candidates 對 items 有 on delete cascade，候選會一併刪除
  const { error } = await supabase.from('items').delete().eq('id', id)
  if (error) throw error
}

// 條件走網址，太長的文字放不進去（見 updateItem）；超過就只靠刪除前的比對
const MAX_FILTER_CHARS = 300

// 使用者會改到的欄位。背景補上的（照片、營業時間、原本空白的類型）與順序不算，免得沒人動過卻不給復原
const EDITABLE = [
  'day_id', 'status', 'type', 'name', 'alias', 'scheduled_time', 'departure_time', 'stay_minutes',
  'time_slot', 'radius_m', 'tags', 'is_bookmarked', 'notes',
] as const satisfies readonly (keyof Item)[]

// 「復原」新增（加入行程、再排一天、複製）：這幾秒內旅伴已經移動、填寫或掛上東西就保留，不刪
// （Codex 2026-12-28）。candidates＝新增當下一起帶過去的候選店家
export async function undoAddedItem(added: Item, candidates: AreaCandidate[] = []): Promise<void> {
  const id = added.id
  const [item, cands, docs, from, to, reminders] = await Promise.all([
    supabase.from('items').select('*').eq('id', id).maybeSingle(),
    supabase.from('area_candidates').select('*').eq('item_id', id),
    supabase.from('document_items').select('document_id').eq('item_id', id),
    supabase.from('transports').select('id').eq('from_item_id', id),
    supabase.from('transports').select('id').eq('to_item_id', id),
    supabase.from('reminders').select('id').eq('target_type', 'item').eq('target_id', id),
  ])
  const failed = [item, cands, docs, from, to, reminders].find((r) => r.error)
  if (failed?.error) throw failed.error

  const kept = new Error(`「${displayName(added)}」剛被改過或刪除，沒有復原`)
  const now = item.data as Item | null
  if (!now) throw kept
  const same = (a: unknown, b: unknown) => JSON.stringify(comparable(a)) === JSON.stringify(comparable(b))
  const candKey = (cs: AreaCandidate[]) =>
    cs.map((c) => JSON.stringify([c.id, c.name, c.chosen, c.notes ?? null])).sort().join()
  const untouched =
    EDITABLE.every((k) => same(now[k], added[k])) &&
    (added.place_category === null || now.place_category === added.place_category) &&
    candKey((cands.data ?? []) as AreaCandidate[]) === candKey(candidates) &&
    [docs, from, to, reminders].every((r) => (r.data ?? []).length === 0)
  if (!untouched) throw kept

  // 刪除條件把同一批欄位再帶一次：檢查完到刪除之間旅伴剛好改了，也不會誤刪
  let del = supabase.from('items').delete().eq('id', id)
  for (const k of [...EDITABLE, 'place_category'] as const) {
    const v = added[k]
    if (k === 'place_category' && v === null) continue
    if (Array.isArray(v)) del = del.eq(k, `{${v.map((t) => JSON.stringify(t)).join()}}`)
    else if (v === null) del = del.is(k, null)
    else if (typeof v !== 'string' || v.length <= MAX_FILTER_CHARS) del = del.eq(k, v)
  }
  const { data, error } = await del.select('id')
  if (error) throw error
  if (!data || data.length === 0) throw kept
}

// 複製景點（功能 3）：插在原項目之後。保留來源特性（含 lodging_id → 飯店複本仍帶床標記），
// 但 lodging_auto=false，住宿編輯重產生時不會刪到這筆手動複本。不複製時間/備註（複本為新的造訪）。
export async function duplicateItem(source: Item): Promise<Item> {
  // 先加在當天最後，成功了再移到來源後面：移動失敗頂多位置在最後，不會把原本的順序弄亂
  const copy = await addItem({
    trip_id: source.trip_id,
    type: source.type,
    status: source.status,
    day_id: source.day_id,
    name: source.name,
    alias: source.alias,
    lat: source.lat,
    lng: source.lng,
    google_place_id: source.google_place_id,
    photo_url: source.photo_url,
    time_slot: source.time_slot,
    radius_m: source.radius_m,
    tags: source.tags,
    place_category: source.place_category,
    timezone: source.timezone,
    lodging_id: source.lodging_id,
    lodging_auto: false,
    order_index: source.day_id ? undefined : source.order_index + 1,
  })
  if (source.day_id) {
    try {
      const { data, error } = await supabase
        .from('items')
        .select('id')
        .eq('day_id', source.day_id)
        .neq('id', copy.id)
        .order('order_index', { ascending: true })
      if (error) throw error
      const ids = (data ?? []).map((r) => (r as { id: string }).id)
      ids.splice(ids.indexOf(source.id) + 1, 0, copy.id)
      await reorderItems(source.day_id, ids)
    } catch (e) {
      // 複本已建立，這時報「複製失敗」會讓人再按一次、多出一份
      console.warn('[itinerary] 複製後移動位置失敗，複本留在當天最後', e)
    }
  }
  return copy
}

// 「復原」換天／排入／移出（使用者 2026-12-23）：放回原本的日期與順序。
// 只在日期還是自己剛改成的那天才寫，這幾秒內旅伴又搬過就不蓋掉。
export async function restorePlacement(before: Item, movedTo: string | null): Promise<Item> {
  const q = supabase
    .from('items')
    .update({
      day_id: before.day_id,
      status: before.status,
      order_index: before.order_index,
      is_bookmarked: before.is_bookmarked,
    })
    .eq('id', before.id)
  const { data, error } = await (movedTo === null ? q.is('day_id', null) : q.eq('day_id', movedTo)).select()
  if (error) throw error
  const row = (data as Item[] | null)?.[0]
  if (!row) throw new Error(`「${displayName(before)}」剛被旅伴改過日期或刪除，沒有復原`)
  return row
}

// 移出當天、留在書籤：比照旅程縮短時的退回書籤（tripDates），不刪資料
export async function unscheduleToBookmark(itemId: string): Promise<Item> {
  const { data, error } = await supabase
    .from('items')
    .update({ day_id: null, status: 'bookmark', is_bookmarked: true })
    .eq('id', itemId)
    .select()
    .single()
  if (error) throw error
  return data as Item
}

// 已排入某天者不可單獨移出書籤（2026-12 定案：已排入＝在書籤）。UI 會先擋下並提示，這裡是最後防線。
export async function removeFromBookmarks(item: Item): Promise<void> {
  if (item.day_id != null) {
    throw new Error(`「${displayName(item)}」還排在行程中，請先在行程「移出這天」再刪除`)
  }
  // 前端資料可能過時（旅伴剛排進行程）：刪除條件也限定「目前未排入」，沒刪到就告知原因而非默默成功
  const { data, error } = await supabase
    .from('items')
    .delete()
    .eq('id', item.id)
    .is('day_id', null)
    .select('id')
  if (error) throw error
  if (!data || data.length === 0) {
    throw new Error(`「${displayName(item)}」剛被排進行程或已不存在，沒有刪除。請重新整理後再確認`)
  }
}

export interface ItemDocLink {
  document_id: string
  item_id: string
}

// 刪除前先記下地點連結的文件：document_items 會隨地點刪除連帶清掉，復原時要靠這份補回
export async function listItemDocLinks(itemIds: string[]): Promise<ItemDocLink[]> {
  if (itemIds.length === 0) return []
  const { data, error } = await supabase
    .from('document_items')
    .select('document_id, item_id')
    .in('item_id', itemIds)
  if (error) throw error
  return (data ?? []) as ItemDocLink[]
}

// 書籤刪除後的「復原」（使用者 2026-12-17 選定）：用原本的 id 與欄位寫回，旅伴那邊也會看到它回來。
// 先寫地點再寫候選與文件連結（兩者都有外鍵指向地點）。刪除的只會是未排入的書籤筆，沒有交通段要補。
// 文件在這 6 秒內被刪掉的話連結補不回（外鍵不成立），只略過那幾條，不讓整個復原失敗
export async function restoreItems(
  items: Item[],
  candidates: AreaCandidate[],
  links: ItemDocLink[] = [],
): Promise<void> {
  if (items.length > 0) {
    const { error } = await supabase.from('items').insert(items)
    if (error) throw error
  }
  if (candidates.length > 0) {
    const { error } = await supabase.from('area_candidates').insert(candidates)
    if (error) throw error
  }
  if (links.length > 0) {
    const { error } = await supabase
      .from('document_items')
      .upsert(links, { onConflict: 'document_id,item_id' })
    if (error) {
      const results = await Promise.all(
        links.map((l) =>
          supabase.from('document_items').upsert(l, { onConflict: 'document_id,item_id' }),
        ),
      )
      const failed = results.filter((r) => r.error).length
      if (failed > 0) console.warn(`[restoreItems] ${failed} 條文件連結補不回（文件可能已刪除）`)
    }
  }
}

// 「同一地點」門檻：約 30 公尺（緯度 1 度 ≈ 111km）。兩個都無 google_place_id 的點才用座標比，
// 避免把相鄰但不同的店家（各有不同 place_id）誤判成同一個。
const SAME_PLACE_DEG = 0.0003

// 書籤 upsert 用：在本趟既有 items 中找出與目標「同一地點」的那筆。
// 優先用 google_place_id 完全相等；若目標或既有點缺 id，再退用座標近似（SAME_PLACE_DEG 內）。
// 目的：「加入書籤」時若該地點已存在（不論已排入或已是書籤），改標收藏旗標而非新增重複 item，
// 否則會產生「同地點兩筆、且新書籤筆 day_id=null 顯示未排入」的錯亂。找不到回 null。
export function findSamePlace(
  items: Item[],
  target: { google_place_id?: string | null; lat?: number | null; lng?: number | null },
): Item | null {
  if (target.google_place_id) {
    const byId = items.find((i) => i.google_place_id === target.google_place_id)
    if (byId) return byId
  }
  if (target.lat != null && target.lng != null) {
    const { lat, lng } = target
    const byCoord = items.find(
      (i) =>
        // 有 place_id 的已在上面比過；這裡只配「既有點無 id」者，免得把不同 place_id 的鄰店硬併
        i.google_place_id == null &&
        i.lat != null &&
        i.lng != null &&
        Math.abs(i.lat - lat) < SAME_PLACE_DEG &&
        Math.abs(i.lng - lng) < SAME_PLACE_DEG,
    )
    if (byCoord) return byCoord
  }
  return null
}

// ---- area_candidates ----

// 一次撈多個區域 item 的候選（側欄計數＋展開、區域詳情共用）
export async function listCandidatesByItems(itemIds: string[]): Promise<AreaCandidate[]> {
  if (itemIds.length === 0) return []
  const { data, error } = await supabase
    .from('area_candidates')
    .select('*')
    .in('item_id', itemIds)
    .order('created_at', { ascending: true })
  if (error) throw error
  return (data ?? []) as AreaCandidate[]
}

export interface AddCandidateInput {
  item_id: string
  name: string
  lat?: number | null
  lng?: number | null
  google_place_id?: string | null
  notes?: string | null
}

export async function addCandidate(input: AddCandidateInput): Promise<AreaCandidate> {
  const { data, error } = await supabase
    .from('area_candidates')
    .insert({
      item_id: input.item_id,
      name: input.name,
      lat: input.lat ?? null,
      lng: input.lng ?? null,
      google_place_id: input.google_place_id ?? null,
      notes: input.notes ?? null,
    })
    .select()
    .single()
  if (error) throw error
  return data as AreaCandidate
}

// 區域再排一天時把候選店家一起帶過去（Codex 2026-12-17：新區域原本是空的）。
// 「這天決定去哪間」是各天自己的選擇，不沿用
export async function copyCandidates(from: AreaCandidate[], toItemId: string): Promise<AreaCandidate[]> {
  if (from.length === 0) return []
  const { data, error } = await supabase
    .from('area_candidates')
    .insert(
      from.map((c) => ({
        item_id: toItemId,
        name: c.name,
        lat: c.lat,
        lng: c.lng,
        google_place_id: c.google_place_id,
        notes: c.notes,
      })),
    )
    .select()
  if (error) throw error
  return (data ?? []) as AreaCandidate[]
}

export async function setCandidateChosen(id: string, chosen: boolean): Promise<void> {
  const { error } = await supabase.from('area_candidates').update({ chosen }).eq('id', id)
  if (error) throw error
}

export async function removeCandidate(id: string): Promise<void> {
  const { error } = await supabase.from('area_candidates').delete().eq('id', id)
  if (error) throw error
}
