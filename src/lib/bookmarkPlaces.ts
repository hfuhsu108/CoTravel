import type { Day, Item } from './types'
import { findSamePlace } from './itinerary'
import { badgeKeyOf, badgeOf, type BadgeKey } from './placeCategory'
import { tagLabel } from './bookmarkLists'

// 書籤以「景點」為單位（使用者 2026-12-17 選定「合成一張卡」）：同一景點可排在不同天、或同一天兩次，
// 資料上是多筆 item，書籤列表與地圖篩選都要把它們併成一個景點。
export interface PlaceGroup {
  key: string // 取代表筆的 id，穩定可當 React key
  rep: Item // 代表筆：名稱、照片、類型、開詳情都用它
  items: Item[] // 這個景點所有已收藏的筆（含已排入與未排入）
  scheduled: Item[] // 已排入某天的筆
  unscheduled: Item[] // 未排入的書籤筆
  tags: string[] // 各筆標籤聯集
}

// 同景點判定沿用加入書籤時的 findSamePlace（google_place_id，否則 30 公尺內且都無 id）。
// 區域不併：同中心的兩個圈各有自己的候選店家，併起來會混在一起。
export function groupBookmarks(bookmarks: Item[]): PlaceGroup[] {
  const groups: PlaceGroup[] = []
  for (const it of bookmarks) {
    const g =
      it.type === 'point'
        ? groups.find((x) => x.rep.type === 'point' && findSamePlace(x.items, it) !== null)
        : undefined
    if (g) g.items.push(it)
    else groups.push({ key: it.id, rep: it, items: [it], scheduled: [], unscheduled: [], tags: [] })
  }
  for (const g of groups) {
    g.scheduled = g.items.filter((i) => i.day_id != null)
    g.unscheduled = g.items.filter((i) => i.day_id == null)
    // 代表筆優先取有照片的、再取未排入的（書籤詳情編輯的是它）
    g.rep = g.items.find((i) => i.photo_url) ?? g.unscheduled[0] ?? g.items[0]
    g.tags = [...new Set(g.items.flatMap((i) => i.tags))]
  }
  return groups
}

// 搜尋結果／地圖地標卡上的收藏狀態（muse 回報「沒有已收藏標記」）：排過的列出每一天，
// 否則有收藏就說「已在書籤」。不只看書籤：沒收藏但排進行程的（如住宿）也算「已排入」
export interface PlaceStatus {
  text: string
  scheduled: Item | null // 「查看」要跳去的那天那筆（取天序最早的）
  bookmark: Item | null // 沒排入時「查看」開它的書籤詳情
}

export function placeStatusOf(
  items: Item[],
  days: Day[],
  target: { google_place_id?: string | null; lat?: number | null; lng?: number | null },
): PlaceStatus | null {
  const same = items.filter((i) => i.type === 'point' && findSamePlace([i], target) !== null)
  if (same.length === 0) return null
  const scheduled = same.filter((i) => i.day_id != null)
  const dayText = groupDayText({ scheduled }, days)
  const indexOf = (i: Item) => days.find((d) => d.id === i.day_id)?.day_index ?? Infinity
  const first = [...scheduled].sort((a, b) => indexOf(a) - indexOf(b))[0] ?? null
  const bookmark = same.find((i) => i.is_bookmarked && i.day_id == null) ?? same.find((i) => i.is_bookmarked) ?? null
  if (dayText) return { text: `已排入 ${dayText}`, scheduled: first, bookmark }
  if (bookmark) return { text: '已在書籤', scheduled: null, bookmark }
  return null
}

// 日期晶片文字：「Day 2・Day 4」，同天兩次「Day 2 ×2」；依天序排
export function groupDayText(g: Pick<PlaceGroup, 'scheduled'>, days: Day[]): string | null {
  const counts = new Map<number, number>()
  for (const it of g.scheduled) {
    const d = days.find((x) => x.id === it.day_id)
    if (d) counts.set(d.day_index, (counts.get(d.day_index) ?? 0) + 1)
  }
  if (counts.size === 0) return null
  return [...counts.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([idx, n]) => (n > 1 ? `Day ${idx} ×${n}` : `Day ${idx}`))
    .join('・')
}

export interface BookmarkFilter {
  q: string
  cat: BadgeKey | null
  tag: string | null
}

export const EMPTY_FILTER: BookmarkFilter = { q: '', cat: null, tag: null }

export function filterActive(f: BookmarkFilter): boolean {
  return f.q.trim() !== '' || f.cat !== null || f.tag !== null
}

// 不分大小寫、忽略空白；「#拉麵」「拉麵」都對得到標籤
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, '')

export function groupMatches(g: PlaceGroup, f: BookmarkFilter): boolean {
  if (f.cat !== null && badgeKeyOf(g.rep) !== f.cat) return false
  if (f.tag !== null && !g.tags.includes(f.tag)) return false
  const q = norm(f.q)
  if (!q) return true
  const hay = norm(
    [
      ...g.items.flatMap((i) => [i.name, i.alias ?? '', i.notes ?? '']),
      badgeOf(badgeKeyOf(g.rep)).label,
      ...g.tags.map(tagLabel),
    ].join(' '),
  )
  return hay.includes(q.replace(/^#/, '')) || hay.includes(q)
}

// 篩選條件的一行摘要（地圖頂端「篩選中：…」用）
export function filterSummary(f: BookmarkFilter): string {
  return [f.q.trim() ? `「${f.q.trim()}」` : null, f.cat ? badgeOf(f.cat).label : null, f.tag ? tagLabel(f.tag) : null]
    .filter(Boolean)
    .join('・')
}
