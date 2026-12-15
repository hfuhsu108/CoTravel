import type { Day, Item } from './types'
import { formatDayLabel } from './date'
import { displayName } from './itinerary'

// 書籤列表與書籤詳情共用：同一個「移除」依是否已排入，後果完全不同（見 itinerary.removeFromBookmarks）
// —— 已排入只取消收藏、行程保留；未排入則整筆地點刪除。兩個入口的文案與確認必須一致。

export function scheduledDayText(item: Item, days: Day[]): string | null {
  const d = item.day_id != null ? days.find((x) => x.id === item.day_id) : undefined
  return d ? `${formatDayLabel(d.date)} · Day ${d.day_index}` : null
}

export function bookmarkRemoveLabel(item: Item, days: Day[]): string {
  return scheduledDayText(item, days) ? '取消收藏' : '刪除此地點'
}

// 已排入：可逆（再按愛心即可收回），不打斷；未排入：整筆刪除不可復原，先確認
export function confirmBookmarkRemoval(item: Item, days: Day[]): boolean {
  if (scheduledDayText(item, days)) return true
  return window.confirm(
    `刪除地點「${displayName(item)}」？\n它沒有排進任何一天，刪除後備註與標籤會一併移除，無法復原。`,
  )
}
