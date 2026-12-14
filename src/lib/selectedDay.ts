// 每趟旅程記住「目前看的那天」：切去文件/清單再回地圖、或斷線改走離線行程時不跳回今天。
// 用 sessionStorage：同一個分頁內延續，關掉 App 重開則回到今天（出門當天開 App 應先看到今天）。
const key = (tripId: string) => `cotravel:selectedDay:${tripId}`

function todayStr(): string {
  const n = new Date()
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`
}

export function initialDayId(tripId: string, days: { id: string; date: string }[]): string | null {
  let stored: string | null = null
  try {
    stored = sessionStorage.getItem(key(tripId))
  } catch {
    // 隱私模式等情況讀不到 sessionStorage：退回今天
  }
  if (stored && days.some((d) => d.id === stored)) return stored
  return days.find((d) => d.date === todayStr())?.id ?? days[0]?.id ?? null
}

export function rememberDayId(tripId: string, dayId: string | null) {
  try {
    if (dayId) sessionStorage.setItem(key(tripId), dayId)
  } catch {
    // 寫不進去只是失去記憶，不影響操作
  }
}

export function todayDayId(days: { id: string; date: string }[]): string | null {
  return days.find((d) => d.date === todayStr())?.id ?? null
}
