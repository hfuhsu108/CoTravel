import { useEffect, useMemo } from 'react'
import {
  AdvancedMarker,
  AdvancedMarkerAnchorPoint,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps'
import type { Transport } from '../../lib/types'
import { placeRouteLabels } from '../../lib/routeLabels'
import { formatDurationZh } from '../../lib/time'
import Icon, { type IconName } from '../Icon'
import { drawRouteLine, type RouteKind, type RouteTone } from './routeLine'
import { modeWord, transportIcon, transportLabel, transportMinutes } from './transitMeta'

// 當天逐段交通的地圖路線：單色主線＋每段的交通標籤，點線或標籤只突顯那一段（使用者 2026-12-26 選定 A 加 C）。
// 有 transport.route_polyline → 解碼畫真實路線（步行畫圓點）；否則（自訂／航班／未設定）→ 虛線相連。
export interface RouteStop {
  id: string
  lat: number
  lng: number
}

export const legKeyOf = (fromId: string, toId: string) => `${fromId}|${toId}`

interface DayRoutesProps {
  stops: RouteStop[] // 當天依 order_index、且有座標的項目（含 area 圓心）
  bookmarks: { lat: number | null; lng: number | null }[] // 交通標籤要避開的書籤標記
  transportByPair: Map<string, Transport> // key: `${fromId}|${toId}`
  zoom: number
  focusedLeg: string | null
  interactive: boolean // 圈區域時關閉，點擊要落到地圖上
  focusedAt: google.maps.LatLngLiteral | null // 點線的位置：聚焦標籤放這裡，拉近地圖時路段中點常在畫面外
  onLegClick: (key: string, at: google.maps.LatLngLiteral | null) => void
}

interface Leg {
  key: string
  path: google.maps.LatLngLiteral[]
  kind: RouteKind
  unset: boolean
  icon: IconName
  text: string
  title: string
}

// 標記半徑：站點 34px、書籤 28px（見 TripMap 的 CircleMarker）
const STOP_RADIUS = 17
const BOOKMARK_RADIUS = 14
const GEODESIC_STEPS = 32

function buildLeg(
  a: RouteStop,
  b: RouteStop,
  t: Transport | undefined,
  geometry: google.maps.GeometryLibrary | null,
): Leg {
  let path: google.maps.LatLngLiteral[] = [
    { lat: a.lat, lng: a.lng },
    { lat: b.lat, lng: b.lng },
  ]
  let kind: RouteKind = 'dashed'
  if (geometry && t?.route_polyline) {
    path = geometry.encoding.decodePath(t.route_polyline).map((p) => p.toJSON())
    kind = t.mode === 'walk' ? 'dots' : 'solid'
  } else if (geometry) {
    // 自己內插大圓弧（航班等長距離），標籤才會落在畫出來的弧線上
    const [from, to] = path
    path = Array.from({ length: GEODESIC_STEPS + 1 }, (_, i) =>
      geometry.spherical.interpolate(from, to, i / GEODESIC_STEPS).toJSON(),
    )
  }
  const minutes = t ? transportMinutes(t) : null
  const time = minutes != null ? formatDurationZh(minutes) : null
  return {
    key: legKeyOf(a.id, b.id),
    path,
    kind,
    unset: !t,
    icon: t ? transportIcon(t) : 'route',
    text: t ? (time ?? transportLabel(t)) : '未設定交通',
    title: t ? `${modeWord(t.mode)}${time ? ` ${time}` : ''}` : '未設定交通',
  }
}

// 標籤寬度估算：全形 12px、半形 7px，加圖示與左右留白
function labelWidth(text: string): number {
  const chars = [...text].reduce((w, c) => w + (c.charCodeAt(0) > 255 ? 12 : 7), 0)
  return Math.min(chars, 96) + 34
}

export default function DayRoutes({
  stops,
  bookmarks,
  transportByPair,
  zoom,
  focusedLeg,
  focusedAt,
  interactive,
  onLegClick,
}: DayRoutesProps) {
  const map = useMap()
  const geometry = useMapsLibrary('geometry')

  const legs = useMemo(
    () =>
      stops
        .slice(1)
        .map((b, i) => buildLeg(stops[i], b, transportByPair.get(legKeyOf(stops[i].id, b.id)), geometry)),
    [stops, transportByPair, geometry],
  )

  useEffect(() => {
    if (!map) return
    const lines = legs.flatMap((leg, i) => {
      const focused = leg.key === focusedLeg
      const tone: RouteTone = focused ? 'focus' : focusedLeg ? 'faded' : 'normal'
      return drawRouteLine({
        map,
        path: leg.path,
        kind: leg.kind,
        tone,
        unset: leg.unset,
        // 聚焦的那段蓋過其他段，去回走同一條路時才看得到
        zIndex: focused ? 1000 : i * 3,
        onClick: interactive ? (at) => onLegClick(leg.key, at) : undefined,
      })
    })
    return () => {
      for (const l of lines) {
        google.maps.event.clearInstanceListeners(l)
        l.setMap(null)
      }
    }
  }, [map, legs, focusedLeg, interactive, onLegClick])

  const spots = useMemo(() => {
    // 聚焦時只留那一段的標籤；平常未設定的段落不放標籤，虛線本身就代表還沒設定
    const shown = legs.filter((l) => (focusedLeg ? l.key === focusedLeg : !l.unset))
    return placeRouteLabels(
      shown.map((l) => ({
        key: l.key,
        path: l.path,
        width: labelWidth(l.text),
        force: l.key === focusedLeg,
      })),
      [
        ...stops.map((s) => ({ lat: s.lat, lng: s.lng, radius: STOP_RADIUS })),
        ...bookmarks.flatMap((b) =>
          b.lat != null && b.lng != null ? [{ lat: b.lat, lng: b.lng, radius: BOOKMARK_RADIUS }] : [],
        ),
      ],
      zoom,
    )
  }, [legs, focusedLeg, stops, bookmarks, zoom])

  return (
    <>
      {legs.map((leg) => {
        const focused = leg.key === focusedLeg
        const at = (focused && focusedAt) || spots.get(leg.key)
        if (!at) return null
        return (
          <AdvancedMarker
            key={leg.key}
            position={at}
            anchorPoint={AdvancedMarkerAnchorPoint.CENTER}
            // 平常墊在所有地點標記之下，不擋書籤；聚焦時移到最上面
            zIndex={focused ? 25 : 4}
            title={leg.title}
            clickable={interactive}
            onClick={interactive ? () => onLegClick(leg.key, at) : undefined}
          >
            <LegLabel icon={leg.icon} text={leg.text} focused={focused} />
          </AdvancedMarker>
        )
      })}
    </>
  )
}

function LegLabel({ icon, text, focused }: { icon: IconName; text: string; focused: boolean }) {
  return (
    <span
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 4,
        height: 24,
        boxSizing: 'border-box',
        padding: '0 8px',
        borderRadius: 8,
        background: focused ? 'var(--primary-deep)' : '#fff',
        color: focused ? '#fff' : 'var(--primary-deep)',
        boxShadow: 'var(--sh-1)',
        fontFamily: 'var(--ff)',
        fontWeight: 700,
        fontSize: 12,
        whiteSpace: 'nowrap',
      }}
    >
      <Icon name={icon} size={12} />
      <span style={{ maxWidth: 96, overflow: 'hidden', textOverflow: 'ellipsis' }}>{text}</span>
    </span>
  )
}
