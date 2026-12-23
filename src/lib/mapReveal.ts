// 日期列下緣：再往上的標記會被頂列蓋住
const TOP_BAR_BOTTOM = 112
const EDGE = 28

interface RevealInput {
  x: number // 標記在地圖上的位置（px）
  y: number
  width: number
  cardTop: number
  cardBottom: number
  panelTop: number // 行程面板上緣；沒有面板時傳地圖高度
}

// 點標記後，小卡會不會把標記自己蓋住：會的話回傳地圖要移動多少（給 panBy），不會回 null。
// 小卡上方與下方取較大的空位，標記移到空位中央。
export function revealShift({ x, y, width, cardTop, cardBottom, panelTop }: RevealInput): { dx: number; dy: number } | null {
  const above = [TOP_BAR_BOTTOM, Math.min(cardTop, panelTop)]
  const below = [cardBottom, panelTop]
  const [from, to] = below[1] - below[0] >= above[1] - above[0] ? below : above
  const room = to - from
  if (room < 24) return null
  const margin = Math.min(26, room / 2)
  const tx = Math.min(Math.max(x, EDGE), width - EDGE)
  const ty = y < from + margin || y > to - margin ? (from + to) / 2 : y
  if (Math.abs(tx - x) < 1 && Math.abs(ty - y) < 1) return null
  return { dx: x - tx, dy: y - ty }
}
