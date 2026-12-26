import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
import { deepenForContrast, mixHex } from '../../lib/bookmarkLists'
import { badgeKeyOf, badgeOf } from '../../lib/placeCategory'
import Icon, { type IconName } from '../Icon'
import MapCircle from './MapCircle'
import DayRoutes, { legKeyOf, type RouteStop } from './DayRoutes'
import { revealShift } from '../../lib/mapReveal'
import { toWorldPx } from '../../lib/routeLabels'

interface TripMapProps {
  dayItems: Item[] // 當天 scheduled（point + area），已依 order_index 排序
  bookmarks: Item[] // status=bookmark（跨天都顯示）
  transportByPair: Map<string, Transport> // 相鄰段交通（畫真實路線用），key `${fromId}|${toId}`
  selectedItemId: string | null
  showRoute: boolean
  areaMode?: boolean // 圈區域模式時，點 POI 視為選區域中心而非開資訊卡
  // 功能 3：預設視野退路。當天無項目時用 fallbackCenter（旅程目的地）；再無則用 allCoords（整趟項目）。
  fallbackCenter?: google.maps.LatLngLiteral | null
  allCoords: google.maps.LatLngLiteral[]
  onSelectItem: (item: Item) => void
  onFocusLeg: () => void // 點了某段路線：外層收起地點小卡，畫面只突顯那一段
  onMapClick?: (latLng: google.maps.LatLngLiteral) => void
  // 功能 4：點到 Google 地標（POI）→ 抓詳情後回傳；失敗回傳訊息
  onPoiSelected: (poi: PoiDetails) => void
  onPoiError: (message: string) => void
  onBoundsChanged?: (bounds: google.maps.LatLngBoundsLiteral) => void
  myLocation?: { lat: number; lng: number; nonce: number } | null
  // 書籤篩選中（使用者 2026-12-17 選定「所有符合的書籤」）：已排入別天的符合點在標記下標出 Day 號，
  // 視野改為框住所有符合的點
  bookmarkLabels?: Map<string, string>
  fitOverride?: google.maps.LatLngLiteral[] | null
  panelOpen?: boolean // 手機行程面板展開：蓋住地圖下半，取景時要避開
  revealTarget?: { lat: number | null; lng: number | null } | null // 開著小卡的那個地點：不可被小卡或面板蓋住
}

// 無項目時的預設視野（日本中心、低縮放）；有項目則 fitBounds 覆蓋。
const DEFAULT_CENTER = { lat: 35.6812, lng: 139.7671 }
const DEFAULT_ZOOM = 9

export default function TripMap({
  dayItems,
  bookmarks,
  transportByPair,
  selectedItemId,
  showRoute,
  areaMode = false,
  fallbackCenter,
  allCoords,
  onSelectItem,
  onFocusLeg,
  onMapClick,
  onPoiSelected,
  onPoiError,
  onBoundsChanged,
  myLocation,
  bookmarkLabels,
  fitOverride,
  panelOpen = false,
  revealTarget = null,
}: TripMapProps) {
  // 載入 places library（POI 點擊查詳情用）；同時確保 Place 建構子可用
  const placesLib = useMapsLibrary('places')
  const points = useMemo(() => dayItems.filter((i) => i.type === 'point'), [dayItems])
  const areas = useMemo(() => dayItems.filter((i) => i.type === 'area'), [dayItems])
  // 編號只算定點，依 order_index 順序給 1,2,3…（區域不給編號）
  const numberOf = useMemo(() => new Map(points.map((p, i) => [p.id, i + 1])), [points])
  // 標記在畫面上疊在一起時，編號也會疊成一團：同一天重複排同一地點（住宿早出晚歸），
  // 或兩家店只隔幾十公尺、縮小地圖後擠成一點。依「目前縮放下的畫面距離」分組，
  // 組內各點的編號沿圓周錯開（使用者 2026-12-16）。只比座標相同會漏掉後者，實測就是漏在這裡
  const [zoom, setZoom] = useState(DEFAULT_ZOOM)
  const stackSlotOf = useMemo(() => {
    // 標記直徑 34px：圓心距離小於這個值就算疊住
    const NEAR_PX = 34
    const groups: { x: number; y: number; ids: string[] }[] = []
    for (const p of points) {
      if (p.lat == null || p.lng == null) continue
      const { x, y } = toWorldPx(p.lat, p.lng, zoom)
      const g = groups.find((gr) => Math.hypot(gr.x - x, gr.y - y) < NEAR_PX)
      if (g) g.ids.push(p.id)
      else groups.push({ x, y, ids: [p.id] })
    }
    const slots = new Map<string, { index: number; count: number }>()
    for (const { ids } of groups) ids.forEach((id, index) => slots.set(id, { index, count: ids.length }))
    return slots
  }, [points, zoom])
  // 路線停靠點：當天所有項目（含區域圓心）依序、且有座標者——交通段對應相鄰兩項目
  const stops = useMemo<RouteStop[]>(
    () =>
      dayItems
        .filter((i) => i.lat != null && i.lng != null)
        .map((i) => ({ id: i.id, lat: i.lat as number, lng: i.lng as number })),
    [dayItems],
  )

  // 聚焦中的那段路線（點線或交通標籤）：再點一次、點地圖空白處、選了地點或換天就恢復
  const [focusedLeg, setFocusedLeg] = useState<string | null>(null)
  const [focusedAt, setFocusedAt] = useState<google.maps.LatLngLiteral | null>(null)
  const legStops = useMemo(() => {
    if (!focusedLeg || !showRoute) return null
    const i = stops.findIndex((s, n) => n > 0 && legKeyOf(stops[n - 1].id, s.id) === focusedLeg)
    return i > 0 ? new Set([stops[i - 1].id, stops[i].id]) : null
  }, [focusedLeg, showRoute, stops])
  useEffect(() => {
    if (focusedLeg && (selectedItemId || !legStops)) setFocusedLeg(null)
  }, [focusedLeg, selectedItemId, legStops])
  const onFocusLegRef = useRef(onFocusLeg)
  onFocusLegRef.current = onFocusLeg
  const handleLegClick = useCallback((key: string, at: google.maps.LatLngLiteral | null) => {
    setFocusedLeg((cur) => (cur === key ? null : key))
    setFocusedAt(at)
    onFocusLegRef.current()
  }, [])
  const isDim = (id: string) => (legStops ? !legStops.has(id) : !!selectedItemId && selectedItemId !== id)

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
    if (fitOverride && fitOverride.length > 0) return { coords: fitOverride, singleZoom: 14 }
    if (dayCoords.length > 0) return { coords: dayCoords, singleZoom: 14 }
    if (fallbackCenter) return { coords: [fallbackCenter], singleZoom: 11 }
    if (allCoords.length > 0) return { coords: allCoords, singleZoom: 14 }
    return { coords: [], singleZoom: DEFAULT_ZOOM }
  }, [fitOverride, dayCoords, fallbackCenter, allCoords])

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
        setFocusedLeg(null)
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
      <ZoomReporter onChange={setZoom} />
      <FitBounds coords={fit.coords} singleZoom={fit.singleZoom} panelOpen={panelOpen} />
      {revealTarget?.lat != null && revealTarget.lng != null && (
        <RevealTarget lat={revealTarget.lat} lng={revealTarget.lng} />
      )}
      {showRoute && (
        <DayRoutes
          stops={stops}
          bookmarks={bookmarks}
          transportByPair={transportByPair}
          zoom={zoom}
          focusedLeg={legStops ? focusedLeg : null}
          focusedAt={focusedAt}
          interactive={!areaMode}
          onLegClick={handleLegClick}
        />
      )}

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
        const { icon, color } = markerStyleOf(b)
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
              dim={isDim(b.id)}
              label={bookmarkLabels?.get(b.id)}
            />
          </AdvancedMarker>
        )
      })}

      {/* 定點（已排入當天）：清單色調深的圓圈＋清單圖示，編號放右上 */}
      {points.map((p) => {
        if (p.lat == null || p.lng == null) return null
        const { icon, color } = markerStyleOf(p)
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
              slot={stackSlotOf.get(p.id)}
              selected={selectedItemId === p.id}
              dim={isDim(p.id)}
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

// 小卡固定在上方，剛點的標記常被自己的小卡蓋住：移動地圖讓它露出來（使用者 2026-12-23）
function RevealTarget({ lat, lng }: { lat: number; lng: number }) {
  const map = useMap()
  useEffect(() => {
    if (!map) return
    const card = document.querySelector('[data-map-card]')
    if (!card) return
    function reveal() {
      const proj = map?.getProjection()
      const center = map?.getCenter()
      const at = proj?.fromLatLngToPoint(new google.maps.LatLng(lat, lng))
      const mid = center && proj?.fromLatLngToPoint(center)
      if (!map || !card || !at || !mid) return
      const box = map.getDiv().getBoundingClientRect()
      const cardBox = card.getBoundingClientRect()
      const panel = document.querySelector('[data-day-drawer]')?.getBoundingClientRect()
      const scale = 2 ** (map.getZoom() ?? DEFAULT_ZOOM)
      const shift = revealShift({
        x: (at.x - mid.x) * scale + box.width / 2,
        y: (at.y - mid.y) * scale + box.height / 2,
        width: box.width,
        cardTop: cardBox.top - box.top,
        cardBottom: cardBox.bottom - box.top,
        panelTop: panel ? panel.top - box.top : box.height,
      })
      if (shift) map.panBy(shift.dx, shift.dy)
    }
    // 評分、營業時間晚一點才到，小卡會變高：高度變了就再看一次。首次觀察也會觸發
    const ro = new ResizeObserver(reveal)
    ro.observe(card)
    // 從搜尋按「查看」會同時換天重新取景，等它停下來再判斷；過了這段時間就不再動使用者的畫面
    const idle = map.addListener('idle', reveal)
    const stop = window.setTimeout(() => idle.remove(), 1500)
    return () => {
      ro.disconnect()
      idle.remove()
      window.clearTimeout(stop)
    }
  }, [map, lat, lng])
  return null
}

// 視野至少涵蓋的範圍（從中心往外的緯度）。同一間飯店早出晚歸、或幾家店擠在一起時，
// 直接 fitBounds 會放大到只剩一塊建地，看不出在城市的哪裡
const MIN_HALF_SPAN = { cluster: 0.003, single: 0.007, city: 0.055 }

// 有座標就 fitBounds（單點的範圍依來源：當天項目看街區、目的地退路看城市）；座標變動才重算
function FitBounds({
  coords,
  singleZoom,
  panelOpen,
}: {
  coords: google.maps.LatLngLiteral[]
  singleZoom: number
  panelOpen: boolean
}) {
  const map = useMap()
  const key = coords.map((c) => `${c.lat.toFixed(5)},${c.lng.toFixed(5)}`).join('|')
  // 開關面板不重新取景（使用者可能正在看別處），只在換天等重算時採用當下狀態
  const panelOpenRef = useRef(panelOpen)
  panelOpenRef.current = panelOpen
  useEffect(() => {
    if (!map || coords.length === 0) return
    const b = new google.maps.LatLngBounds()
    coords.forEach((c) => b.extend(c))
    const lats = coords.map((c) => c.lat)
    const lngs = coords.map((c) => c.lng)
    const lat = (Math.min(...lats) + Math.max(...lats)) / 2
    const lng = (Math.min(...lngs) + Math.max(...lngs)) / 2
    const half =
      new Set(key.split('|')).size > 1
        ? MIN_HALF_SPAN.cluster
        : singleZoom < 14
          ? MIN_HALF_SPAN.city
          : MIN_HALF_SPAN.single
    b.extend({ lat: lat - half, lng })
    b.extend({ lat: lat + half, lng })
    // 上方讓出頂列與日期列；面板展開時從地圖一半的高度開始（見 DaySidebar 的 top-1/2）
    const height = map.getDiv().clientHeight
    map.fitBounds(b, {
      top: 140,
      bottom: panelOpenRef.current ? height / 2 + 28 : 40,
      left: 40,
      right: 40,
    })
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

// reuseMaps 會沿用舊地圖實例：重開時縮放沒變就不會觸發 zoom_changed，所以掛上時先讀一次現值
function ZoomReporter({ onChange }: { onChange: (zoom: number) => void }) {
  const map = useMap()
  useEffect(() => {
    if (!map) return
    const report = () => {
      const z = map.getZoom()
      if (z != null) onChange(z)
    }
    report()
    const listener = map.addListener('zoom_changed', report)
    return () => listener.remove()
  }, [map, onChange])
  return null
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

// 標記圖示與顏色依地點類型（2026-12-16 定案，比照 Google 地圖）；書籤分組只在列表使用
function markerStyleOf(item: Item): { icon: IconName; color: string } {
  const { icon, color } = badgeOf(badgeKeyOf(item))
  return { icon, color }
}

// Google 地圖式圓圈 marker：已排入＝類型色實心＋白圖示；未排入（書籤）＝淡底＋同色系深色圖示。
// 圖示一律實心：Icon 預設對 heart/star 走空心線稿，縮在小圓裡只剩一圈細線。
function CircleMarker({
  icon,
  color,
  scheduled,
  n,
  slot,
  selected,
  dim,
  label,
}: {
  icon: IconName
  color: string
  scheduled: boolean
  n?: number
  slot?: { index: number; count: number }
  selected: boolean
  dim: boolean
  label?: string // 標記下方的小字（書籤篩選中標已排的天）
}) {
  const base = scheduled ? 34 : 28
  const size = selected ? base + 6 : base
  // 編號位置：單獨一點維持原本的右上角。疊在同座標的多點改沿圓周排：從右上（順時針 45°）起每顆再轉 55°，
  // 距圓心＝半徑＋9，讓編號整顆落在圓外——否則疊在上層的那個圓會把下層的編號蓋掉半邊。
  // 55° 時相鄰兩顆圓心相距 24px（標記 34px）／26.7px（選取放大 40px），大於編號寬（18px，兩位數約 22px）
  const badgePos: React.CSSProperties =
    slot && slot.count > 1
      ? (() => {
          const deg = 45 + slot.index * 55
          const rad = (deg * Math.PI) / 180
          const d = size / 2 + 9
          return {
            left: size / 2 + d * Math.sin(rad),
            top: size / 2 - d * Math.cos(rad),
            transform: 'translate(-50%, -50%)',
          }
        })()
      : { top: -5, left: size - 9 }
  // 不再改用黑色圖示（使用者覺得醜）：已排入固定白圖示，底色加深到對比 ≥3∶1；
  // 未排入淡底，圖示取類型色加深到對淡底 ≥3∶1。兩者都保留類型色相。
  const light = mixHex(color, '#ffffff', 0.28) ?? '#ffffff'
  const bg = scheduled ? deepenForContrast(color, '#ffffff') : light
  const fg = scheduled ? '#ffffff' : deepenForContrast(color, light)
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
            ...badgePos,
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
            fontSize: 12,
            lineHeight: '15px',
            textAlign: 'center',
          }}
        >
          {n}
        </span>
      )}
      {label && (
        <span
          style={{
            position: 'absolute',
            top: size + 2,
            left: '50%',
            transform: 'translateX(-50%)',
            whiteSpace: 'nowrap',
            padding: '0 6px',
            borderRadius: 8,
            background: '#fff',
            color: 'var(--primary-deep)',
            boxShadow: 'var(--sh-1)',
            fontFamily: 'var(--ff-round)',
            fontWeight: 800,
            fontSize: 12,
            lineHeight: '16px',
          }}
        >
          {label}
        </span>
      )}
    </div>
  )
}

function AreaLabel({ name }: { name: string }) {
  return (
    <span
      style={{
        fontSize: 12,
        fontWeight: 800,
        color: 'var(--primary-deep)',
        background: '#fff',
        padding: '3px 8px',
        borderRadius: 8,
        boxShadow: 'var(--sh-1)',
        whiteSpace: 'nowrap',
        fontFamily: 'var(--ff)',
      }}
    >
      {name}
    </span>
  )
}
