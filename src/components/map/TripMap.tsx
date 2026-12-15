import { Fragment, useEffect, useMemo, useRef } from 'react'
import {
  AdvancedMarker,
  AdvancedMarkerAnchorPoint,
  Map as GoogleMap,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps'
import type { Item, Transport } from '../../lib/types'
import { displayName } from '../../lib/itinerary'
import { env } from '../../lib/env'
import { errMessage } from '../../lib/errMessage'
import { fetchPoiDetails, type PoiDetails } from '../../lib/places'
import {
  DEFAULT_LIST_COLOR,
  DEFAULT_LIST_ICON,
  mixHex,
  readableOn,
  safeListIcon,
} from '../../lib/bookmarkLists'
import Icon, { type IconName } from '../Icon'
import MapCircle from './MapCircle'
import DayRoutes, { type RouteStop } from './DayRoutes'

interface TripMapProps {
  dayItems: Item[] // 當天 scheduled（point + area），已依 order_index 排序
  bookmarks: Item[] // status=bookmark（跨天都顯示）
  listMetaByName: Map<string, { icon: string; color: string }> // 清單名 → icon/顏色（書籤 marker 用）
  transportByPair: Map<string, Transport> // 相鄰段交通（畫真實路線用），key `${fromId}|${toId}`
  selectedItemId: string | null
  showRoute: boolean
  areaMode?: boolean // 圈區域模式時，點 POI 視為選區域中心而非開資訊卡
  // 功能 3：預設視野退路。當天無項目時用 fallbackCenter（旅程目的地）；再無則用 allCoords（整趟項目）。
  fallbackCenter?: google.maps.LatLngLiteral | null
  allCoords: google.maps.LatLngLiteral[]
  onSelectItem: (item: Item) => void
  onMapClick?: (latLng: google.maps.LatLngLiteral) => void
  // 功能 4：點到 Google 地標（POI）→ 抓詳情後回傳；失敗回傳訊息
  onPoiSelected: (poi: PoiDetails) => void
  onPoiError: (message: string) => void
  onBoundsChanged?: (bounds: google.maps.LatLngBoundsLiteral) => void
  myLocation?: { lat: number; lng: number; nonce: number } | null
}

// 無項目時的預設視野（日本中心、低縮放）；有項目則 fitBounds 覆蓋。
const DEFAULT_CENTER = { lat: 35.6812, lng: 139.7671 }
const DEFAULT_ZOOM = 9

export default function TripMap({
  dayItems,
  bookmarks,
  listMetaByName,
  transportByPair,
  selectedItemId,
  showRoute,
  areaMode = false,
  fallbackCenter,
  allCoords,
  onSelectItem,
  onMapClick,
  onPoiSelected,
  onPoiError,
  onBoundsChanged,
  myLocation,
}: TripMapProps) {
  // 載入 places library（POI 點擊查詳情用）；同時確保 Place 建構子可用
  const placesLib = useMapsLibrary('places')
  const points = useMemo(() => dayItems.filter((i) => i.type === 'point'), [dayItems])
  const areas = useMemo(() => dayItems.filter((i) => i.type === 'area'), [dayItems])
  // 編號只算定點，依 order_index 順序給 1,2,3…（區域不給編號）
  const numberOf = useMemo(() => new Map(points.map((p, i) => [p.id, i + 1])), [points])
  // 路線停靠點：當天所有項目（含區域圓心）依序、且有座標者——交通段對應相鄰兩項目
  const stops = useMemo<RouteStop[]>(
    () =>
      dayItems
        .filter((i) => i.lat != null && i.lng != null)
        .map((i) => ({ id: i.id, lat: i.lat as number, lng: i.lng as number })),
    [dayItems],
  )

  // 功能 3：預設視野只看「當天」項目的座標（書籤不再影響）
  const dayCoords = useMemo(
    () =>
      dayItems
        .filter((i) => i.lat != null && i.lng != null)
        .map((i) => ({ lat: i.lat as number, lng: i.lng as number })),
    [dayItems],
  )
  // 退路鏈：當天項目 → 旅程目的地 → 整趟項目 → 預設中心
  const fit = useMemo<{ coords: google.maps.LatLngLiteral[]; singleZoom: number }>(() => {
    if (dayCoords.length > 0) return { coords: dayCoords, singleZoom: 14 }
    if (fallbackCenter) return { coords: [fallbackCenter], singleZoom: 11 }
    if (allCoords.length > 0) return { coords: allCoords, singleZoom: 14 }
    return { coords: [], singleZoom: DEFAULT_ZOOM }
  }, [dayCoords, fallbackCenter, allCoords])

  return (
    <GoogleMap
      mapId={env.googleMapsMapId}
      defaultCenter={DEFAULT_CENTER}
      defaultZoom={DEFAULT_ZOOM}
      gestureHandling="greedy"
      disableDefaultUI
      reuseMaps
      className="absolute inset-0"
      onClick={(e) => {
        const placeId = e.detail.placeId
        // 點到 Google POI：一律壓掉原生資訊窗。非圈區域模式時抓詳情開自家卡片；
        // 圈區域模式則讓 latLng 往下走（當作選區域中心）。
        if (placeId) e.stop()
        if (!areaMode && placeId) {
          // places library 尚未就緒：忽略這次 POI 點擊。若放行到 onMapClick 會清空目前選取，
          // 使用者看起來像「點了沒反應還把卡片關掉」。
          if (!placesLib) return
          fetchPoiDetails(placesLib, placeId)
            .then(onPoiSelected)
            .catch((err) => onPoiError(errMessage(err)))
          return
        }
        if (onMapClick && e.detail.latLng) onMapClick(e.detail.latLng)
      }}
    >
      {onBoundsChanged && <BoundsReporter onChange={onBoundsChanged} />}
      <FitBounds coords={fit.coords} singleZoom={fit.singleZoom} />
      <DayRoutes stops={stops} transportByPair={transportByPair} visible={showRoute} />

      {/* 區域：地理圓圈 + 中央標籤 */}
      {areas.map(
        (a) =>
          a.lat != null &&
          a.lng != null && (
            <Fragment key={a.id}>
              {/* 圈圈不可點（clickable:false）→ 不再攔截下方 marker/POI 的點擊；
                  區域選取改由中心的 AreaLabel pin 負責（見下方 AdvancedMarker onClick） */}
              <MapCircle
                center={{ lat: a.lat, lng: a.lng }}
                radius={a.radius_m ?? 300}
                selected={selectedItemId === a.id}
              />
              <AdvancedMarker
                position={{ lat: a.lat, lng: a.lng }}
                anchorPoint={AdvancedMarkerAnchorPoint.CENTER}
                zIndex={selectedItemId === a.id ? 20 : 5}
                onClick={() => onSelectItem(a)}
              >
                <AreaLabel name={displayName(a)} />
              </AdvancedMarker>
            </Fragment>
          ),
      )}

      {/* 書籤（未排入）：清單色調淡的圓圈＋清單圖示 */}
      {bookmarks.map((b) => {
        if (b.lat == null || b.lng == null) return null
        const { icon, color } = listStyleOf(b, listMetaByName)
        return (
          <AdvancedMarker
            key={b.id}
            position={{ lat: b.lat, lng: b.lng }}
            anchorPoint={AdvancedMarkerAnchorPoint.CENTER}
            zIndex={selectedItemId === b.id ? 21 : 6}
            onClick={() => onSelectItem(b)}
          >
            <CircleMarker
              icon={icon}
              color={color}
              scheduled={false}
              selected={selectedItemId === b.id}
              dim={!!selectedItemId && selectedItemId !== b.id}
            />
          </AdvancedMarker>
        )
      })}

      {/* 定點（已排入當天）：清單色調深的圓圈＋清單圖示，編號放右上 */}
      {points.map((p) => {
        if (p.lat == null || p.lng == null) return null
        const { icon, color } = listStyleOf(p, listMetaByName)
        return (
          <AdvancedMarker
            key={p.id}
            position={{ lat: p.lat, lng: p.lng }}
            anchorPoint={AdvancedMarkerAnchorPoint.CENTER}
            zIndex={selectedItemId === p.id ? 22 : 8}
            onClick={() => onSelectItem(p)}
          >
            <CircleMarker
              icon={icon}
              color={color}
              scheduled
              n={numberOf.get(p.id) ?? 0}
              selected={selectedItemId === p.id}
              dim={!!selectedItemId && selectedItemId !== p.id}
            />
          </AdvancedMarker>
        )
      })}
      {myLocation && (
        <AdvancedMarker
          position={{ lat: myLocation.lat, lng: myLocation.lng }}
          anchorPoint={AdvancedMarkerAnchorPoint.CENTER}
          zIndex={30}
        >
          <MyLocationDot />
        </AdvancedMarker>
      )}
      {myLocation && <PanToLocation lat={myLocation.lat} lng={myLocation.lng} nonce={myLocation.nonce} />}
    </GoogleMap>
  )
}

// 有座標就 fitBounds，單點則置中放大（縮放依來源：當天項目 14、目的地退路 11）；座標變動才重算
function FitBounds({
  coords,
  singleZoom,
}: {
  coords: google.maps.LatLngLiteral[]
  singleZoom: number
}) {
  const map = useMap()
  const key = coords.map((c) => `${c.lat.toFixed(5)},${c.lng.toFixed(5)}`).join('|')
  useEffect(() => {
    if (!map || coords.length === 0) return
    if (coords.length === 1) {
      map.setCenter(coords[0])
      map.setZoom(singleZoom)
      return
    }
    const b = new google.maps.LatLngBounds()
    coords.forEach((c) => b.extend(c))
    map.fitBounds(b, 64)
    // coords 以 key 字串代表，故 exhaustive-deps 對 coords 的告警可忽略
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, key, singleZoom])
  return null
}

function PanToLocation({ lat, lng, nonce }: { lat: number; lng: number; nonce: number }) {
  const map = useMap()
  useEffect(() => {
    if (!map || nonce === 0) return
    map.panTo({ lat, lng })
    if ((map.getZoom() ?? 0) < 15) map.setZoom(15)
  }, [map, nonce]) // eslint-disable-line react-hooks/exhaustive-deps
  return null
}

function MyLocationDot() {
  return (
    <div
      style={{
        width: 18,
        height: 18,
        borderRadius: '50%',
        background: '#4285F4',
        border: '3px solid #fff',
        boxShadow: '0 0 0 4px rgba(66,133,244,.25), 0 2px 6px rgba(0,0,0,.2)',
      }}
    />
  )
}

function BoundsReporter({ onChange }: { onChange: (b: google.maps.LatLngBoundsLiteral) => void }) {
  const map = useMap()
  const cbRef = useRef(onChange)
  cbRef.current = onChange
  useEffect(() => {
    if (!map) return
    const listener = map.addListener('idle', () => {
      const b = map.getBounds()?.toJSON()
      if (b) cbRef.current(b)
    })
    return () => listener.remove()
  }, [map])
  return null
}

// 取 tags 第一個有 metadata 的清單決定 icon/顏色，無則回退預設——書籤與已排入定點共用同一規則，
// 地點排入當天後仍看得出原本屬於哪個清單
function listStyleOf(
  item: Item,
  listMetaByName: Map<string, { icon: string; color: string }>,
): { icon: IconName; color: string } {
  for (const tag of item.tags) {
    const m = listMetaByName.get(tag)
    if (m) return { icon: safeListIcon(m.icon), color: m.color }
  }
  return { icon: DEFAULT_LIST_ICON, color: DEFAULT_LIST_COLOR }
}

// Google 地圖式圓圈 marker：已排入用清單色加深、未排入（書籤）調淡，以深淺區分而不另換色系。
// 圖示一律實心：Icon 預設對 heart/star 走空心線稿，縮在小圓裡只剩一圈細線。
function CircleMarker({
  icon,
  color,
  scheduled,
  n,
  selected,
  dim,
}: {
  icon: IconName
  color: string
  scheduled: boolean
  n?: number
  selected: boolean
  dim: boolean
}) {
  const base = scheduled ? 34 : 28
  const size = selected ? base + 6 : base
  // 在 JS 算出實際底色，才能依對比選白色或深墨圖示；顏色不是 #rrggbb 時退回 CSS 混色＋白圖示
  const mixed = scheduled ? mixHex(color, '#000000', 0.85) : mixHex(color, '#ffffff', 0.72)
  const bg =
    mixed ??
    (scheduled ? `color-mix(in srgb, ${color} 85%, #000)` : `color-mix(in srgb, ${color} 72%, #fff)`)
  const fg = mixed ? readableOn(mixed) : '#fff'
  return (
    <div
      style={{
        position: 'relative',
        width: size,
        height: size,
        opacity: dim ? 0.45 : 1,
        transition: 'opacity .2s',
      }}
    >
      <div
        style={{
          width: '100%',
          height: '100%',
          boxSizing: 'border-box',
          borderRadius: '50%',
          background: bg,
          border: '2.5px solid #fff',
          boxShadow: selected
            ? `0 0 0 3px color-mix(in srgb, ${color} 45%, transparent), var(--sh-2)`
            : 'var(--sh-2)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: fg,
        }}
      >
        <Icon name={icon} size={Math.round(size * 0.44)} fill />
      </div>
      {n != null && n > 0 && (
        <span
          style={{
            position: 'absolute',
            top: -5,
            left: size - 9,
            minWidth: 18,
            height: 18,
            padding: '0 4px',
            boxSizing: 'border-box',
            borderRadius: 9,
            background: '#fff',
            color: `color-mix(in srgb, ${color} 60%, #000)`,
            border: `1.5px solid color-mix(in srgb, ${color} 85%, #000)`,
            boxShadow: 'var(--sh-1)',
            fontFamily: 'var(--ff-round)',
            fontWeight: 800,
            fontSize: 11,
            lineHeight: '15px',
            textAlign: 'center',
          }}
        >
          {n}
        </span>
      )}
    </div>
  )
}

function AreaLabel({ name }: { name: string }) {
  return (
    <span
      style={{
        fontSize: 11,
        fontWeight: 800,
        color: 'var(--primary-deep)',
        background: '#fff',
        padding: '3px 8px',
        borderRadius: 99,
        boxShadow: 'var(--sh-1)',
        whiteSpace: 'nowrap',
        fontFamily: 'var(--ff)',
      }}
    >
      {name}
    </span>
  )
}
