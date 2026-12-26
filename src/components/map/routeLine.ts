import { mixHex } from '../../lib/bookmarkLists'

// 主地圖與交通詳情預覽共用的路線畫法：單色主線＋白邊＋方向箭頭（使用者 2026-12-26 選定，取代依交通方式分色）

export type RouteKind =
  | 'solid' // 有真實路線：實線
  | 'dots' // 步行：圓點
  | 'dashed' // 沒有真實路線，只是兩點相連：虛線
export type RouteTone = 'normal' | 'focus' | 'faded'

const UNSET_COLOR = '#7d768f'
const FADED_COLOR = '#a49fb8'

// Google Maps 的 strokeColor 不吃 CSS 變數與 color-mix()，照 index.css 的 --primary-solid／--primary-deep 同比例換算
function lineColor(tone: RouteTone): string {
  if (tone === 'faded') return FADED_COLOR
  const primary = getComputedStyle(document.documentElement).getPropertyValue('--primary').trim()
  return mixHex(primary, '#1e1340', tone === 'focus' ? 0.7 : 0.85) ?? '#6c5fd5'
}

interface RouteLineOptions {
  map: google.maps.Map
  path: google.maps.LatLngLiteral[]
  kind: RouteKind
  tone?: RouteTone
  unset?: boolean // 還沒設定交通：灰色
  zIndex?: number
  onClick?: (at: google.maps.LatLngLiteral | null) => void
}

export function drawRouteLine({
  map,
  path,
  kind,
  tone = 'normal',
  unset = false,
  zIndex = 0,
  onClick,
}: RouteLineOptions): google.maps.Polyline[] {
  const color = unset && tone !== 'focus' ? UNSET_COLOR : lineColor(tone)
  const faded = tone === 'faded'
  const weight = tone === 'focus' ? 8 : faded ? 3 : 6
  const lines: google.maps.Polyline[] = []
  const add = (options: google.maps.PolylineOptions) => {
    const line = new google.maps.Polyline({ map, path, clickable: false, ...options })
    lines.push(line)
    return line
  }

  if (kind === 'dashed') {
    add({
      strokeOpacity: 0,
      zIndex: zIndex + 1,
      icons: [
        {
          icon: {
            path: 'M 0,-1 0,1',
            strokeOpacity: faded ? 0.75 : 1,
            strokeColor: color,
            strokeWeight: tone === 'focus' ? 5 : 3,
            scale: 3,
          },
          offset: '0',
          repeat: '14px',
        },
      ],
    })
  } else if (faded) {
    add({ strokeColor: color, strokeOpacity: 0.75, strokeWeight: weight, zIndex: zIndex + 1 })
  } else {
    // 白邊：讓線從道路與綠地底色中跳出來
    add({ strokeColor: '#ffffff', strokeOpacity: 1, strokeWeight: weight + 4, zIndex })
    if (kind === 'dots') {
      add({
        strokeOpacity: 0,
        zIndex: zIndex + 1,
        icons: [
          {
            icon: {
              path: google.maps.SymbolPath.CIRCLE,
              scale: weight / 2,
              fillColor: color,
              fillOpacity: 1,
              strokeWeight: 0,
            },
            offset: '0',
            repeat: `${weight + 5}px`,
          },
        ],
      })
    } else {
      add({
        strokeColor: color,
        strokeOpacity: 1,
        strokeWeight: weight,
        zIndex: zIndex + 1,
        icons: [
          {
            icon: {
              path: tone === 'focus' ? 'M -4,2 0,-2 4,2' : 'M -3,1.5 0,-1.5 3,1.5',
              strokeColor: '#ffffff',
              strokeOpacity: 1,
              strokeWeight: 2,
              scale: 1,
            },
            offset: '30px',
            repeat: '70px',
          },
        ],
      })
    }
  }

  if (onClick) {
    // 線只有 3～8px，手指點不準：另鋪一條看不見的寬線接點擊
    add({ clickable: true, strokeOpacity: 0.001, strokeWeight: 20, zIndex: zIndex + 2 }).addListener(
      'click',
      (e: google.maps.PolyMouseEvent) => onClick(e.latLng?.toJSON() ?? null),
    )
  }
  return lines
}
