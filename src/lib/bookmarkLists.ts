// 書籤分組 metadata（功能擴充）：分組本體仍是 items.tags 的「名稱」（保留一個地點多分組與
// 既有改名/合併邏輯）；本表以 (trip_id, name) 為鍵掛 icon/顏色，供地圖 marker 顯示。
// 命名：地圖端一律稱「書籤」/「標籤」（2026-12-16 起介面不再叫「分組」），「清單」一詞留給 checklists。
// 改名/刪除時連同 items 的 tag 一起改（重用 lists.ts 的 tag 變更）。
import { supabase } from './supabase'
import type { BookmarkList } from './types'
import type { IconName } from '../components/Icon'
import { deleteTagAcrossTrip, renameTagAcrossTrip } from './lists'

// 標籤在畫面上一律寫成「#名稱」；# 只是顯示用，資料仍存不含 # 的名稱
export const tagLabel = (t: string) => `#${t}`
// 使用者常會自己打 #：輸入時去掉開頭的 #，免得存成「#美食」再顯示成「##美食」
export const normalizeTag = (raw: string) => raw.trim().replace(/^[#＃]+/, '').trim()

// 清單可選 icon（Icon 集精選子集）與顏色色票（簡潔，不做全色盤）
export const LIST_ICONS: IconName[] = [
  // 美食飲品
  'food',
  'coffee',
  'wine',
  'icecream',
  'pizza',
  'bowl',
  // 自然戶外
  'mountain',
  'beach',
  'tree',
  'water',
  'camp',
  'seedling',
  // 文化古蹟
  'landmark',
  'torii',
  'monument',
  'museum',
  'palette',
  // 購物娛樂
  'mall',
  'ferris',
  'shopping',
  'gift',
  'gem',
  // 住宿休憩
  'bed',
  'onsen',
  'spa',
  'tent',
  // 交通移動
  'walk',
  'train',
  'car',
  'ferry',
  'bicycle',
  // 攝影紀念
  'camera',
  'cameraRetro',
  'panorama',
  'binoculars',
  // 通用收藏
  'heart',
  'star',
  'bookmark',
  'flag',
  'compass',
]
export const LIST_COLORS = [
  '#f08fb0',
  '#c770e0',
  '#7a6cf0',
  '#4a90e8',
  '#3bb98f',
  '#58c47a',
  '#d4c030',
  '#f0a04b',
  '#e8607a',
  '#8a8a8a',
]
// 選擇器的報讀名稱：key 是資料契約（英文代碼），使用者聽到的要是中文
export const LIST_ICON_LABELS: Record<string, string> = {
  food: '餐廳',
  coffee: '咖啡',
  wine: '酒吧',
  icecream: '冰品甜點',
  pizza: '披薩',
  bowl: '麵飯丼',
  mountain: '山景',
  beach: '海灘',
  tree: '森林公園',
  water: '水岸',
  camp: '露營區',
  seedling: '植物花園',
  landmark: '地標',
  torii: '神社',
  monument: '紀念碑',
  museum: '博物館',
  palette: '藝術',
  mall: '商店',
  ferris: '表演娛樂',
  shopping: '購物',
  gift: '伴手禮',
  gem: '珠寶飾品',
  bed: '住宿',
  onsen: '溫泉',
  spa: 'SPA 按摩',
  tent: '帳篷',
  walk: '步行',
  train: '鐵路',
  car: '開車',
  ferry: '渡輪',
  bicycle: '單車',
  camera: '攝影',
  cameraRetro: '復古相機',
  panorama: '全景',
  binoculars: '觀景台',
  heart: '最愛',
  star: '星號',
  bookmark: '書籤',
  flag: '想去',
  compass: '探索',
}
export const LIST_COLOR_LABELS: Record<string, string> = {
  '#f08fb0': '粉紅',
  '#c770e0': '紫紅',
  '#7a6cf0': '紫',
  '#4a90e8': '藍',
  '#3bb98f': '青綠',
  '#58c47a': '綠',
  '#d4c030': '黃',
  '#f0a04b': '橙',
  '#e8607a': '紅',
  '#8a8a8a': '灰',
}

// ---- 分組色上的前景色 ----
// 白色圖示壓在淺色（黃、淡化後的書籤底）上對比只有 1.5–2.6∶1。改成在白色與 --ink 間取對比高者，
// 地圖 marker、設定預覽、色票勾號共用，配色本身不動。
const INK = '#231d33'

function parseHex(c: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{6})$/i.exec(c.trim())
  if (!m) return null
  const n = Number.parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function toHex([r, g, b]: [number, number, number]): string {
  return `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`
}

// 等同 CSS color-mix(in srgb, color p%, target)；顏色不是 #rrggbb 時回 null，呼叫端自行退回
export function mixHex(color: string, target: string, p: number): string | null {
  const a = parseHex(color)
  const b = parseHex(target)
  if (!a || !b) return null
  return toHex([0, 1, 2].map((i) => a[i] * p + b[i] * (1 - p)) as [number, number, number])
}

function luminance([r, g, b]: [number, number, number]): number {
  const ch = (v: number) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b)
}

function contrast(a: [number, number, number], b: [number, number, number]): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

// 底色上的圖示／勾號顏色：白或深墨，取對比較高者；無法解析的顏色維持白色
export function readableOn(bg: string): string {
  const c = parseHex(bg)
  if (!c) return '#fff'
  const white: [number, number, number] = [255, 255, 255]
  const ink = parseHex(INK) as [number, number, number]
  return contrast(c, white) >= contrast(c, ink) ? '#fff' : INK
}

// 把 color 逐步混黑，直到與 against 的對比達 min（圖示屬圖形物件，WCAG 1.4.11 標準 3∶1）。
// 用途：地圖標記固定白圖示時加深底色、淡底時加深圖示色——保留色相，不退成黑色。
export function deepenForContrast(color: string, against: string, min = 3): string {
  const b = parseHex(against)
  let cur = parseHex(color)
  if (!cur || !b) return color
  for (let i = 0; i < 20 && contrast(cur, b) < min; i++) {
    cur = cur.map((v) => v * 0.92) as [number, number, number]
  }
  return toHex(cur)
}

export function contrastRatio(a: string, b: string): number | null {
  const x = parseHex(a)
  const y = parseHex(b)
  return x && y ? contrast(x, y) : null
}

// 預設比照 Google 地圖「儲存」的書籤形；heart 仍留在 LIST_ICONS，既有分組選了 heart 的照舊顯示
export const DEFAULT_LIST_ICON: IconName = 'bookmark'
export const DEFAULT_LIST_COLOR = '#f08fb0'

// icon 字串可能來自 DB 的舊值/未知值 → 收斂回合法 IconName，否則回退預設
export function safeListIcon(icon: string | null | undefined): IconName {
  return icon && (LIST_ICONS as string[]).includes(icon) ? (icon as IconName) : DEFAULT_LIST_ICON
}

export async function listBookmarkLists(tripId: string): Promise<BookmarkList[]> {
  const { data, error } = await supabase
    .from('bookmark_lists')
    .select('*')
    .eq('trip_id', tripId)
    .order('sort_order', { ascending: true })
    .order('name', { ascending: true })
  if (error) throw error
  return (data ?? []) as BookmarkList[]
}

// 旅程中 items 實際用到的所有清單名（distinct）；供設定頁自我修復缺漏的 metadata 列
export async function listInUseTags(tripId: string): Promise<string[]> {
  const { data, error } = await supabase.from('items').select('tags').eq('trip_id', tripId)
  if (error) throw error
  const s = new Set<string>()
  for (const r of data ?? []) for (const t of (r as { tags: string[] }).tags ?? []) s.add(t)
  return [...s]
}

// 建立書籤選到新清單名時補建預設列（冪等：unique(trip_id,name) 擋重複）
export async function ensureListsExist(tripId: string, names: string[]): Promise<void> {
  const rows = names
    .map((n) => n.trim())
    .filter((n) => n.length > 0)
    .map((name) => ({ trip_id: tripId, name }))
  if (rows.length === 0) return
  const { error } = await supabase
    .from('bookmark_lists')
    .upsert(rows, { onConflict: 'trip_id,name', ignoreDuplicates: true })
  if (error) throw error
}

export async function createBookmarkList(
  tripId: string,
  input: { name: string; icon: string; color: string },
): Promise<BookmarkList> {
  const { data, error } = await supabase
    .from('bookmark_lists')
    .insert({ trip_id: tripId, name: input.name.trim(), icon: input.icon, color: input.color })
    .select()
    .single()
  if (error) throw error
  return data as BookmarkList
}

// 只改 icon/顏色（不動名稱）
export async function setListStyle(
  id: string,
  patch: { icon?: string; color?: string },
): Promise<void> {
  const { error } = await supabase.from('bookmark_lists').update(patch).eq('id', id)
  if (error) throw error
}

// 改名（或合併到既有名）：同步 metadata 列與所有 items 的 tag。
// 先動 metadata（單列、原子）：嘗試純改名；撞唯一鍵（23505，代表 target 並發已存在）→ 合併＝刪來源列。
// tag 同步放最後：即使該步失敗，metadata 仍自洽（不會出現「tag 改了但 metadata 對不上」的半套狀態）。
export async function renameBookmarkList(tripId: string, from: string, to: string): Promise<void> {
  const target = to.trim()
  if (!target || target === from) return

  const { error } = await supabase
    .from('bookmark_lists')
    .update({ name: target })
    .eq('trip_id', tripId)
    .eq('name', from)
  if (error) {
    if (error.code === '23505') {
      const { error: delErr } = await supabase
        .from('bookmark_lists')
        .delete()
        .eq('trip_id', tripId)
        .eq('name', from)
      if (delErr) throw delErr
    } else {
      throw error
    }
  }

  await renameTagAcrossTrip(tripId, from, target)
}

// 刪除清單：移除所有 items 的該 tag（景點保留）＋刪 metadata 列
export async function deleteBookmarkList(tripId: string, name: string): Promise<void> {
  await deleteTagAcrossTrip(tripId, name)
  const { error } = await supabase
    .from('bookmark_lists')
    .delete()
    .eq('trip_id', tripId)
    .eq('name', name)
  if (error) throw error
}
