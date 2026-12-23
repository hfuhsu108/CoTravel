// 日期顯示小工具。DB 的日期欄位皆為 'YYYY-MM-DD' 字串，這裡只做純字串/本地解析格式化。
const WEEKDAY = ['日', '一', '二', '三', '四', '五', '六']

function parts(dateStr: string): { y: number; m: number; d: number } {
  const [y, m, d] = dateStr.split('-').map(Number)
  return { y, m, d }
}

// '2027-01-25' → '1/25(一)'（使用者指定半形括號）。
// 全站同一種寫法：不加括號時「1/25 一」的「一」看起來像破折號
export function formatDateParen(dateStr: string): string {
  const { y, m, d } = parts(dateStr)
  if (!y || !m || !d) return dateStr
  return `${m}/${d}(${WEEKDAY[new Date(y, m - 1, d).getDay()]})`
}

// 'YYYY-MM-DD' 加減天數（本地曆法，不經 UTC 以免跨時區差一天）
export function addDays(dateStr: string, n: number): string {
  const { y, m, d } = parts(dateStr)
  const dt = new Date(y, m - 1, d + n)
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
}

// 兩日期相差天數（b - a）
export function daysBetween(a: string, b: string): number {
  const pa = parts(a)
  const pb = parts(b)
  return Math.round(
    (new Date(pb.y, pb.m - 1, pb.d).getTime() - new Date(pa.y, pa.m - 1, pa.d).getTime()) / 86_400_000,
  )
}

// 旅程第幾天（1 起算）；不在旅程範圍回 null
export function tripDayIndex(dateStr: string, start: string | null, end: string | null): number | null {
  if (!start || !end || dateStr < start || dateStr > end) return null
  return daysBetween(start, dateStr) + 1
}

// 選日按鈕統一用「7/13(日) · Day 2」：只寫 Day N 時，使用者得自己換算是星期幾
export function formatDayChoice(day: { date: string; day_index: number }): string {
  return `${formatDateParen(day.date)} · Day ${day.day_index}`
}

// timestamptz ISO 字串 → 相對時間（通知清單用）。超過 7 天直接顯示日期，避免「53 天前」這種沒資訊量的字
export function formatRelative(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime()
  const min = Math.floor(diffMs / 60_000)
  if (min < 1) return '剛剛'
  if (min < 60) return `${min} 分鐘前`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr} 小時前`
  const day = Math.floor(hr / 24)
  if (day <= 7) return `${day} 天前`
  const d = new Date(iso)
  return `${d.getMonth() + 1}/${d.getDate()}`
}

// 離線副本的儲存時間：'12/22 08:05'
export function formatSyncTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '未知時間'
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

// 旅程日期區間：'7/12 – 7/16'；缺值回 null
export function formatRange(start: string | null, end: string | null): string | null {
  if (!start && !end) return null
  if (start && end) {
    const s = parts(start)
    const e = parts(end)
    return `${s.m}/${s.d} – ${e.m}/${e.d}`
  }
  const only = parts((start ?? end) as string)
  return `${only.m}/${only.d}`
}
