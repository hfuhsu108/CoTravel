// 清單卡片的背景色票（Google Keep 式）。
// 不沿用 bookmarkLists 的 LIST_COLORS——那是地圖 marker 用的飽和色，鋪成整張卡片底色會太重、
// 且與 --ink 對比不足。這裡一律取高明度低彩度，配 --ink（#231d33）對比皆在 12:1 以上。
export interface CardColor {
  name: string
  value: string | null // null = 預設白底（用 --surface，跟著日後 theme 走）
}

export const CARD_COLORS: CardColor[] = [
  { name: '預設', value: null },
  { name: '珊瑚', value: '#fbdad3' },
  { name: '蜜桃', value: '#fde4cd' },
  { name: '奶油', value: '#fcf3cf' },
  { name: '抹茶', value: '#dcefd4' },
  { name: '薄荷', value: '#d3eee6' },
  { name: '天藍', value: '#d5e8f7' },
  { name: '霧藍', value: '#dce0f5' },
  { name: '薰衣草', value: '#e4dcf8' },
  { name: '藕粉', value: '#f6d9ea' },
  { name: '奶茶', value: '#ece0d5' },
  { name: '石灰', value: '#e6e5ea' },
]

// DB 可能存著色票外的舊值 → 收斂：認得的照用，認不得的退回預設白底
export function safeCardColor(color: string | null | undefined): string | null {
  if (!color) return null
  return CARD_COLORS.some((c) => c.value === color) ? color : null
}

// 卡片實際套用的背景（預設白底跟著 token 走，才能與其餘卡片一致）
export function cardBackground(color: string | null | undefined): string {
  return safeCardColor(color) ?? 'var(--surface)'
}
