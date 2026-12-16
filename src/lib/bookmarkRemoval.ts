import type { Day, Item } from './types'
import { formatDayLabel } from './date'
import { displayName } from './itinerary'

// 書籤列表與書籤詳情共用：已排入某天的地點不可從書籤刪除（2026-12 定案：已排入＝在書籤），
// 要先在行程「移出這天」；未排入則整筆地點刪除。兩個入口的文案與確認必須一致。

export function scheduledDayText(item: Item, days: Day[]): string | null {
  const d = item.day_id != null ? days.find((x) => x.id === item.day_id) : undefined
  return d ? `${formatDayLabel(d.date)} · Day ${d.day_index}` : null
}

// 已排入時回傳擋下的原因（顯示給使用者）；可刪時回傳 null
export function bookmarkRemovalBlockedText(item: Item, days: Day[]): string | null {
  const dayText = scheduledDayText(item, days)
  if (!dayText) return null
  return `「${displayName(item)}」排在 ${dayText} 的行程中。要刪除請先到行程按「移出這天」。`
}

// 未排入：整筆刪除不可復原，先確認。刪除後果要和行程端（MoveRemoveActions）說法一致：
// 區域會連同候選店家一起刪（DB on delete cascade）
export function confirmBookmarkRemoval(item: Item, candidateCount = 0): boolean {
  const lost = ['備註', '#標籤',...(candidateCount > 0 ? [`${candidateCount} 個候選地點`] : [])]
  return window.confirm(
    `刪除「${displayName(item)}」？\n它沒有排進任何一天，它的${lost.join('、')}會一併刪除，無法復原。`,
  )
}
