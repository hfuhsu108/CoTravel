export interface Px {
  x: number
  y: number
}

// 經緯度 → 指定縮放下的世界像素座標（Web Mercator），用來判斷標記與標籤在畫面上會不會疊住
export function toWorldPx(lat: number, lng: number, zoom: number): Px {
  const scale = 256 * 2 ** zoom
  const s = Math.sin((lat * Math.PI) / 180)
  return {
    x: ((lng + 180) / 360) * scale,
    y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * scale,
  }
}

function fromWorldPx({ x, y }: Px, zoom: number): google.maps.LatLngLiteral {
  const scale = 256 * 2 ** zoom
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / scale))) * 180) / Math.PI
  return { lat, lng: (x / scale) * 360 - 180 }
}

export interface LabelObstacle {
  lat: number
  lng: number
  radius: number // 標記半徑（px）
}

export interface LabelRequest {
  key: string
  path: google.maps.LatLngLiteral[]
  width: number // 標籤寬（px）
  force: boolean // 聚焦中的那一段：再擠也要顯示
}

const LABEL_HEIGHT = 24
const GAP = 3
// 優先放正中間，被擋住才往兩側移
const POSITIONS = [0.5, 0.45, 0.55, 0.4, 0.6, 0.35, 0.65, 0.3, 0.7]
// 比這短的路段不往旁邊移：標籤離開線之後看不出是哪一段的
const MIN_LENGTH_BESIDE = 60

// 沿著路線走到總長的 ratio 處
function pointAlong(px: Px[], lengths: number[], total: number, ratio: number): Px {
  let left = total * ratio
  for (let i = 0; i < lengths.length; i++) {
    if (left <= lengths[i] && lengths[i] > 0) {
      const f = left / lengths[i]
      return { x: px[i].x + (px[i + 1].x - px[i].x) * f, y: px[i].y + (px[i + 1].y - px[i].y) * f }
    }
    left -= lengths[i]
  }
  return px[0]
}

// 決定每段交通標籤放在哪：先試線上、再試線旁，避開地點標記與其他標籤；
// 沒有空位就不放（縮小地圖時自動收起，放大後再出現）
export function placeRouteLabels(
  labels: LabelRequest[],
  obstacles: LabelObstacle[],
  zoom: number,
): Map<string, google.maps.LatLngLiteral> {
  const markers = obstacles.map((o) => ({ ...toWorldPx(o.lat, o.lng, zoom), radius: o.radius }))
  const taken: { at: Px; width: number }[] = []
  const placed = new Map<string, google.maps.LatLngLiteral>()

  function isFree(c: Px, width: number): boolean {
    const hitsMarker = markers.some(
      (m) =>
        // 圓心到標籤方框的距離：用方框對方框會連斜角的空位也算擋住，標籤太容易被收掉
        Math.hypot(
          Math.max(0, Math.abs(m.x - c.x) - width / 2),
          Math.max(0, Math.abs(m.y - c.y) - LABEL_HEIGHT / 2),
        ) <
        m.radius + GAP,
    )
    const hitsLabel = taken.some(
      (t) =>
        Math.abs(t.at.x - c.x) < (t.width + width) / 2 + GAP &&
        Math.abs(t.at.y - c.y) < LABEL_HEIGHT + GAP,
    )
    return !hitsMarker && !hitsLabel
  }

  // 聚焦的先佔位，其他標籤讓它
  for (const l of [...labels].sort((a, b) => Number(b.force) - Number(a.force))) {
    if (l.path.length < 2) continue
    const px = l.path.map((p) => toWorldPx(p.lat, p.lng, zoom))
    const lengths = px.slice(1).map((p, i) => Math.hypot(p.x - px[i].x, p.y - px[i].y))
    const total = lengths.reduce((a, b) => a + b, 0)
    const onLine = POSITIONS.map((r) => pointAlong(px, lengths, total, r))
    const dy = LABEL_HEIGHT / 2 + 10
    const dx = l.width / 2 + 10
    const beside =
      total < MIN_LENGTH_BESIDE
        ? []
        : onLine.flatMap(({ x, y }) => [
            { x, y: y - dy },
            { x, y: y + dy },
            { x: x + dx, y },
            { x: x - dx, y },
          ])
    const spot =
      [...onLine, ...beside].find((s) => isFree(s, l.width)) ?? (l.force ? onLine[0] : undefined)
    if (!spot) continue
    taken.push({ at: spot, width: l.width })
    placed.set(l.key, fromWorldPx(spot, zoom))
  }
  return placed
}
