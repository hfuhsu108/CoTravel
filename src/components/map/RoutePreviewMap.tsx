import { useEffect } from 'react'
import {
  AdvancedMarker,
  AdvancedMarkerAnchorPoint,
  Map as GoogleMap,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps'
import { env } from '../../lib/env'
import type { TransportMode } from '../../lib/types'
import { drawRouteLine } from './routeLine'

interface RoutePreviewMapProps {
  path: string | null // encoded polyline（無則用起訖直線）
  from: google.maps.LatLngLiteral | null
  to: google.maps.LatLngLiteral | null
  mode: TransportMode // 步行畫圓點，與主地圖一致
}

// 交通詳情的真實路線預覽地圖（功能 4）：畫選定/預覽路線的 polyline + 起訖點。
export default function RoutePreviewMap({ path, from, to, mode }: RoutePreviewMapProps) {
  const center = from ?? to ?? { lat: 25.05, lng: 121.5 }
  return (
    <GoogleMap
      mapId={env.googleMapsMapId}
      defaultCenter={center}
      defaultZoom={12}
      // 小地圖在可捲動的內容裡：單指要能捲頁面，不能被地圖吃掉
      gestureHandling="cooperative"
      disableDefaultUI
      reuseMaps
      className="absolute inset-0"
    >
      <RouteLine path={path} from={from} to={to} mode={mode} />
      {from && (
        <AdvancedMarker position={from} anchorPoint={AdvancedMarkerAnchorPoint.CENTER}>
          <Dot color="var(--primary)" />
        </AdvancedMarker>
      )}
      {to && (
        <AdvancedMarker position={to} anchorPoint={AdvancedMarkerAnchorPoint.CENTER}>
          <Dot color="var(--primary-deep)" />
        </AdvancedMarker>
      )}
    </GoogleMap>
  )
}

function RouteLine({ path, from, to, mode }: RoutePreviewMapProps) {
  const map = useMap()
  const geometry = useMapsLibrary('geometry')
  const key = `${mode}|${path ?? ''}|${from?.lat},${from?.lng}|${to?.lat},${to?.lng}`

  useEffect(() => {
    if (!map) return
    let pts: google.maps.LatLngLiteral[] = []
    if (path && geometry) {
      pts = geometry.encoding.decodePath(path).map((p) => ({ lat: p.lat(), lng: p.lng() }))
    } else {
      if (from) pts.push(from)
      if (to) pts.push(to)
    }

    const lines =
      pts.length >= 2
        ? drawRouteLine({
            map,
            path: pts,
            kind: !path ? 'dashed' : mode === 'walk' ? 'dots' : 'solid',
          })
        : []

    const b = new google.maps.LatLngBounds()
    for (const p of pts) b.extend(p)
    if (from) b.extend(from)
    if (to) b.extend(to)
    if (!b.isEmpty()) map.fitBounds(b, 56)

    return () => lines.forEach((l) => l.setMap(null))
    // key 已涵蓋 mode/path/from/to 的變化，忽略物件參照層級的 deps 告警
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, geometry, key])

  return null
}

function Dot({ color }: { color: string }) {
  return (
    <div
      style={{
        width: 16,
        height: 16,
        borderRadius: '50%',
        background: color,
        border: '2.5px solid #fff',
        boxShadow: 'var(--sh-2)',
      }}
    />
  )
}
