// 每趟旅程記住文件匣的分類、清單頁開著的那份：切去地圖再回來不跳回預設（Codex 2026-12-16）。
// 同 selectedDay.ts 用 sessionStorage：同一分頁內延續，關掉 App 重開回預設。
type Kind = 'docsTab' | 'openChecklist'

const key = (kind: Kind, tripId: string) => `cotravel:${kind}:${tripId}`

export function recall(kind: Kind, tripId: string): string | null {
  try {
    return sessionStorage.getItem(key(kind, tripId))
  } catch {
    // 隱私模式等情況讀不到：退回預設
    return null
  }
}

export function remember(kind: Kind, tripId: string, value: string | null) {
  try {
    if (value) sessionStorage.setItem(key(kind, tripId), value)
    else sessionStorage.removeItem(key(kind, tripId))
  } catch {
    // 寫不進去只是失去記憶，不影響操作
  }
}
