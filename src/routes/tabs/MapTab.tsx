import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { APIProvider } from '@vis.gl/react-google-maps'
import {
  DndContext,
  MouseSensor,
  TouchSensor,
  closestCenter,
  pointerWithin,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import { arrayMove } from '@dnd-kit/sortable'
import { useAuth } from '../../lib/auth'
import { getTripWithMembers } from '../../lib/api'
import {
  addCandidate,
  addItem,
  displayName,
  duplicateItem,
  ensureDays,
  findSamePlace,
  listCandidatesByItems,
  listItems,
  moveItemToDay,
  removeCandidate,
  removeFromBookmarks,
  restoreItems,
  unscheduleToBookmark,
  removeItem,
  reorderItems,
  setCandidateChosen,
  updateItem,
  type ItemPatch,
} from '../../lib/itinerary'
import {
  danglingTransportIds,
  listTransports,
  removeTransport,
  removeTransports,
  upsertTransport,
} from '../../lib/transports'
import { ensureListsExist, listBookmarkLists, tagLabel } from '../../lib/bookmarkLists'
import { logActivity } from '../../lib/activity'
import { tzForCoords, instantFromDayMinutes } from '../../lib/time'
import { computeDaySchedule } from '../../lib/schedule'
import { computeDayWarnings } from '../../lib/scheduleWarnings'
import { useTripRealtime } from '../../lib/tripRealtime'
import { errMessage } from '../../lib/errMessage'
import { env } from '../../lib/env'
import { useIsWide } from '../../lib/useIsWide'
import { useOnline } from '../../lib/useOnline'
import { getSnapshot, saveSnapshot } from '../../lib/offline/itineraryCache'
import type { AreaCandidate, BookmarkList, Day, Item, Transport, TripWithMembers } from '../../lib/types'
import Icon from '../../components/Icon'
import Sheet, { SheetCloseButton } from '../../components/ui/Sheet'
import TripMap from '../../components/map/TripMap'
import MapTopBar from '../../components/map/MapTopBar'
import DayTabs from '../../components/map/DayTabs'
import DaySidebar from '../../components/map/DaySidebar'
import HoursSync from '../../components/map/HoursSync'
import CategorySync from '../../components/map/CategorySync'
import MarkerPopup from '../../components/map/MarkerPopup'
import BookmarkListSheet from '../../components/map/BookmarkListSheet'
import BookmarkDetailSheet from '../../components/map/BookmarkDetailSheet'
import ListPickerSheet from '../../components/map/ListPickerSheet'
import PoiPopup from '../../components/map/PoiPopup'
import type { PoiDetails } from '../../lib/places'
import DetailSheet from '../../components/map/detail/DetailSheet'
import TransitDetail, { type TransitSavePayload } from '../../components/map/detail/TransitDetail'
import PlaceSearch, { type PickKind, type PickedPlace } from '../../components/map/PlaceSearch'
import AddAreaSheet from '../../components/map/AddAreaSheet'
import OfflineItinerary from '../../components/map/OfflineItinerary'
import { initialDayId, rememberDayId } from '../../lib/selectedDay'
import {
  EMPTY_FILTER,
  filterActive,
  filterSummary,
  groupBookmarks,
  groupDayText,
  groupMatches,
  placeStatusOf,
  type BookmarkFilter,
  type PlaceGroup,
} from '../../lib/bookmarkPlaces'

// 拖拉碰撞：指標所在的放置區優先（精準命中 Day 分頁 / 卡片），否則退回最近中心
const collisionDetection: CollisionDetection = (args) => {
  const hits = pointerWithin(args)
  return hits.length > 0 ? hits : closestCenter(args)
}

type SearchState = { mode: 'add' | 'candidate'; targetItemId?: string } | null

// 尚未排時間的路段，查大眾運輸班次的預設出發時刻（當地 09:00）：班次密集、貼近實際出遊
const DEFAULT_TRANSIT_DEPART_MIN = 9 * 60

// 畫面 2 地圖分頁：真實 Google Maps + 按天側欄。階段 2 核心畫面。
export default function MapTab() {
  const { tripId = '' } = useParams()
  const { user } = useAuth()
  const meId = user?.id ?? ''
  const { ticks, members: liveMembers } = useTripRealtime()
  const isWide = useIsWide() // 寬螢幕：地圖左側常駐 + 當日行程右欄（決策 1）
  const online = useOnline() // 階段 7：離線時改顯唯讀快取行程（地圖需網路）

  const [trip, setTrip] = useState<TripWithMembers | null>(null)
  const [days, setDays] = useState<Day[]>([])
  const [items, setItems] = useState<Item[]>([])
  const [candidates, setCandidates] = useState<AreaCandidate[]>([])
  const [transports, setTransports] = useState<Transport[]>([])
  const [listMetas, setListMetas] = useState<BookmarkList[]>([])
  const [currentDayId, setCurrentDayId] = useState<string | null>(null)
  useEffect(() => {
    rememberDayId(tripId, currentDayId)
  }, [tripId, currentDayId])
  const [collapsed, setCollapsed] = useState(false)
  const [showRoute, setShowRoute] = useState(true)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // 互動狀態
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null)
  const [popupItemId, setPopupItemId] = useState<string | null>(null)
  const [detailItemId, setDetailItemId] = useState<string | null>(null)
  const [addMenuOpen, setAddMenuOpen] = useState(false)
  const [search, setSearch] = useState<SearchState>(null)
  const [areaMode, setAreaMode] = useState(false)
  const [pendingAreaCenter, setPendingAreaCenter] = useState<google.maps.LatLngLiteral | null>(null)
  const [activeDragId, setActiveDragId] = useState<string | null>(null)
  // 開啟中的交通編輯（相鄰 from→to 兩項目 id）
  const [transitEdit, setTransitEdit] = useState<{ fromId: string; toId: string } | null>(null)
  // 功能 4：點 Google POI 浮出的資訊卡（資料來自 Places 即時查詢）
  const [poi, setPoi] = useState<PoiDetails | null>(null)
  // 功能 2：書籤（收藏）列表
  const [bookmarkOpen, setBookmarkOpen] = useState(false)
  // 只存 id、每次從 items 取最新：存物件會在排入/改期後仍拿著舊日期，讓詳情誤判可刪（Codex 2026-12-16）
  const [bookmarkDetailId, setBookmarkDetailId] = useState<string | null>(null)
  // 功能 2：加入書籤前的暫存地點（先選清單再 addItem，像 Google 地圖）
  const [pendingBookmark, setPendingBookmark] = useState<PickedPlace | null>(null)
  // 搜尋偏好範圍：開搜尋時 snapshot 當下地圖邊界，整個搜尋 session 固定（避免輸入到一半範圍跳動）
  const mapBoundsRef = useRef<google.maps.LatLngBoundsLiteral | null>(null)
  const [searchBias, setSearchBias] = useState<google.maps.LatLngLiteral | google.maps.LatLngBoundsLiteral | undefined>(undefined)
  // 當前定位
  const [myLocation, setMyLocation] = useState<{ lat: number; lng: number; nonce: number } | null>(null)
  const [locating, setLocating] = useState(false)

  // 滑鼠：小位移即拖；觸控：須長按 0.2 秒（期間位移 <8px）才進入拖曳，避免手機輕滑列表誤觸發排序
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
  )

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      setError(null)
      try {
        const t = await getTripWithMembers(tripId)
        if (!t) throw new Error('找不到這趟旅程，或你不是成員')
        const d = await ensureDays(t)
        const its = await listItems(tripId)
        const areaIds = its.filter((i) => i.type === 'area').map((i) => i.id)
        const cands = await listCandidatesByItems(areaIds)
        const trs = await listTransports(tripId)
        const lists = await listBookmarkLists(tripId)
        if (!active) return
        setTrip(t)
        setDays(d)
        setItems(its)
        setCandidates(cands)
        setTransports(trs)
        setListMetas(lists)
        setCurrentDayId(initialDayId(tripId, d))
      } catch (e) {
        // navigator 判定離線 → 用本機快取進唯讀模式（不顯示錯誤，交給 !online 分支渲染 OfflineItinerary）
        if (!navigator.onLine) {
          try {
            const snap = await getSnapshot(tripId)
            if (active && snap) {
              setTrip(snap.trip)
              setDays(snap.days)
              setItems(snap.items)
              setCandidates(snap.candidates)
              setTransports(snap.transports)
              setListMetas(snap.listMetas)
              setCurrentDayId(initialDayId(tripId, snap.days))
            }
          } catch (cacheErr) {
            console.warn('[map] 讀取離線快取失敗', cacheErr)
          }
        } else if (active) {
          setError(errMessage(e))
        }
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [tripId])

  // mutation 錯誤浮層 4 秒自動消失（trip 未載入的全頁錯誤分支不受影響）
  useEffect(() => {
    if (!error || !trip) return
    const t = window.setTimeout(() => setError(null), 4000)
    return () => window.clearTimeout(t)
  }, [error, trip])

  // 階段 7：連線且資料就緒時，把整包行程寫入離線快取（初載與 realtime 刷新後皆更新）。
  useEffect(() => {
    if (!online || loading || !trip) return
    void saveSnapshot(tripId, {
      trip,
      days,
      items,
      candidates,
      transports,
      listMetas,
      cachedAt: new Date().toISOString(),
    }).catch((e) => console.warn('[map] 寫入離線快取失敗', e))
  }, [online, loading, trip, days, items, candidates, transports, listMetas, tripId])

  // ---- Realtime（階段 6）：tick 變更 → 靜默 refetch（不閃 loading、不重設目前天）----
  // 鏡像 items 給 reloadCandidates 用（避免 callback 依賴 items 造成每次重建）
  const itemsRef = useRef<Item[]>([])
  useEffect(() => {
    itemsRef.current = items
  }, [items])

  const reloadItinerary = useCallback(async () => {
    try {
      const its = await listItems(tripId)
      const areaIds = its.filter((i) => i.type === 'area').map((i) => i.id)
      const cands = await listCandidatesByItems(areaIds)
      setItems(its)
      setCandidates(cands)
    } catch (e) {
      console.warn('[map] 行程即時刷新失敗', e)
    }
  }, [tripId])

  const reloadCandidates = useCallback(async () => {
    try {
      const areaIds = itemsRef.current.filter((i) => i.type === 'area').map((i) => i.id)
      setCandidates(await listCandidatesByItems(areaIds))
    } catch (e) {
      console.warn('[map] 候選即時刷新失敗', e)
    }
  }, [])

  const reloadTransports = useCallback(async () => {
    try {
      setTransports(await listTransports(tripId))
    } catch (e) {
      console.warn('[map] 交通即時刷新失敗', e)
    }
  }, [tripId])

  const reloadLists = useCallback(async () => {
    try {
      setListMetas(await listBookmarkLists(tripId))
    } catch (e) {
      console.warn('[map] 清單即時刷新失敗', e)
    }
  }, [tripId])

  // 拖拉中不能 refetch（setItems 會重排 SortableContext、打斷拖拉），先記 pending、放手後補。
  // 300ms debounce：合併一次重排造成的多筆 UPDATE 事件（自己的寫入也會觸發事件，多刷一次無害）。
  type ReloadKind = 'itinerary' | 'candidates' | 'transports'
  const activeDragRef = useRef(false)
  const pendingReloadRef = useRef<Set<ReloadKind>>(new Set())
  const reloadTimerRef = useRef<number | null>(null)

  const flushReloads = useCallback(() => {
    reloadTimerRef.current = null
    if (activeDragRef.current) return
    const kinds = pendingReloadRef.current
    pendingReloadRef.current = new Set()
    // itinerary 的 reload 已含候選，不重複查
    if (kinds.has('itinerary')) void reloadItinerary()
    else if (kinds.has('candidates')) void reloadCandidates()
    if (kinds.has('transports')) void reloadTransports()
  }, [reloadItinerary, reloadCandidates, reloadTransports])

  const queueReload = useCallback(
    (kind: ReloadKind) => {
      pendingReloadRef.current.add(kind)
      if (activeDragRef.current) return
      if (reloadTimerRef.current != null) window.clearTimeout(reloadTimerRef.current)
      reloadTimerRef.current = window.setTimeout(flushReloads, 300)
    },
    [flushReloads],
  )

  // 卸載時清掉未觸發的 debounce timer
  useEffect(
    () => () => {
      if (reloadTimerRef.current != null) window.clearTimeout(reloadTimerRef.current)
    },
    [],
  )

  // 各表 tick：首渲染（含初載）跳過，之後每次變更排入 refetch
  const itemsTick = ticks.items
  const firstItemsTickRef = useRef(true)
  useEffect(() => {
    if (firstItemsTickRef.current) {
      firstItemsTickRef.current = false
      return
    }
    queueReload('itinerary')
  }, [itemsTick, queueReload])

  const candidatesTick = ticks.area_candidates
  const firstCandidatesTickRef = useRef(true)
  useEffect(() => {
    if (firstCandidatesTickRef.current) {
      firstCandidatesTickRef.current = false
      return
    }
    queueReload('candidates')
  }, [candidatesTick, queueReload])

  const transportsTick = ticks.transports
  const firstTransportsTickRef = useRef(true)
  useEffect(() => {
    if (firstTransportsTickRef.current) {
      firstTransportsTickRef.current = false
      return
    }
    queueReload('transports')
  }, [transportsTick, queueReload])

  // 清單 metadata（icon/顏色）他處變更 → 刷新（不走拖拉 debounce，直接重載）
  const listsTick = ticks.bookmark_lists
  const firstListsTickRef = useRef(true)
  useEffect(() => {
    if (firstListsTickRef.current) {
      firstListsTickRef.current = false
      return
    }
    void reloadLists()
  }, [listsTick, reloadLists])

  const candidatesByItem = useMemo(() => {
    const m = new Map<string, AreaCandidate[]>()
    for (const c of candidates) {
      const arr = m.get(c.item_id) ?? []
      arr.push(c)
      m.set(c.item_id, arr)
    }
    return m
  }, [candidates])

  // 交通以相鄰對 (from→to) 查表：重排後不再相鄰者查不到、顯示為「加交通」（不破壞 DB 資料）
  const transportByPair = useMemo(() => {
    const m = new Map<string, Transport>()
    for (const t of transports) m.set(`${t.from_item_id}|${t.to_item_id}`, t)
    return m
  }, [transports])

  const currentDay = days.find((d) => d.id === currentDayId) ?? null
  const dayItems = useMemo(
    () =>
      items
        .filter((i) => i.status === 'scheduled' && i.day_id === currentDayId)
        .sort((a, b) => a.order_index - b.order_index),
    [items, currentDayId],
  )
  // 功能 5：旅程主時區（目的地座標推得；無座標項目的時差退路、詳情頁判斷異區用）
  const tripTz = useMemo(
    () => tzForCoords(trip?.dest_lat ?? null, trip?.dest_lng ?? null),
    [trip?.dest_lat, trip?.dest_lng],
  )
  // 功能 4/8：當天三時間推算（抵達/停留/離開、跨站串接）與時間防呆警告
  const daySchedule = useMemo(
    () => computeDaySchedule(dayItems, transportByPair, currentDay?.date ?? null, tripTz),
    [dayItems, transportByPair, currentDay?.date, tripTz],
  )
  const flightArrivalItemIds = useMemo(
    () => new Set(transports.filter((t) => t.mode === 'flight').map((t) => t.to_item_id)),
    [transports],
  )
  const dayWarnings = useMemo(
    () =>
      computeDayWarnings(
        dayItems,
        transportByPair,
        daySchedule,
        flightArrivalItemIds,
        currentDay?.date ?? null,
        tripTz,
      ),
    [dayItems, transportByPair, daySchedule, flightArrivalItemIds, currentDay?.date, tripTz],
  )
  const dayWarningCount = useMemo(() => {
    let n = 0
    for (const it of dayItems) n += dayWarnings.get(it.id)?.length ?? 0
    return n
  }, [dayItems, dayWarnings])

  // 地圖愛心：純書籤（未排入）；書籤列表：所有已收藏（含排入某天者，故與地圖愛心分開）
  const bookmarks = useMemo(() => items.filter((i) => i.status === 'bookmark'), [items])
  const bookmarkList = useMemo(() => items.filter((i) => i.is_bookmarked), [items])
  // 書籤以景點為單位：同一景點排在多天（或同天兩次）只算一個（使用者 2026-12-17 選定「合成一張卡」）
  const bookmarkGroups = useMemo(() => groupBookmarks(bookmarkList), [bookmarkList])
  // 書籤篩選由這層持有：關掉書籤面板後仍套在地圖標記上（選定「篩選留在地圖上」）
  const [bmFilter, setBmFilter] = useState<BookmarkFilter>(EMPTY_FILTER)
  const filterOn = filterActive(bmFilter)
  const matchedGroups = useMemo(
    () => (filterOn ? bookmarkGroups.filter((g) => groupMatches(g, bmFilter)) : []),
    [filterOn, bookmarkGroups, bmFilter],
  )
  // 篩選中地圖只畫符合的景點（選定「所有符合的書籤」）：每個景點一顆，優先用未排入那筆；
  // 已排入別天的標 Day 號。當天編號點與路線先收起，清除篩選後恢復
  const filterMarkers = useMemo(() => matchedGroups.map((g) => g.unscheduled[0] ?? g.scheduled[0]), [matchedGroups])
  const filterLabels = useMemo(() => {
    const m = new Map<string, string>()
    for (const g of matchedGroups) {
      const t = groupDayText(g, days)
      if (t) m.set((g.unscheduled[0] ?? g.scheduled[0]).id, t)
    }
    return m
  }, [matchedGroups, days])
  const filterCoords = useMemo(
    () =>
      filterOn
        ? filterMarkers
            .filter((i) => i.lat != null && i.lng != null)
            .map((i) => ({ lat: i.lat as number, lng: i.lng as number }))
        : null,
    [filterOn, filterMarkers],
  )
  // 全趟用過的標籤（書籤列表貼標籤時供快速選用，達成「分類可重用」）
  const knownTags = useMemo(() => {
    const s = new Set<string>()
    for (const i of items) for (const t of i.tags) s.add(t)
    return [...s].sort((a, b) => a.localeCompare(b))
  }, [items])

  // 功能 3：地圖預設視野退路。當天無項目 → 旅程目的地座標；再無 → 整趟所有項目座標。
  const fallbackCenter = useMemo<google.maps.LatLngLiteral | null>(
    () =>
      trip?.dest_lat != null && trip?.dest_lng != null
        ? { lat: trip.dest_lat, lng: trip.dest_lng }
        : null,
    [trip?.dest_lat, trip?.dest_lng],
  )
  const allCoords = useMemo(
    () =>
      items
        .filter((i) => i.lat != null && i.lng != null)
        .map((i) => ({ lat: i.lat as number, lng: i.lng as number })),
    [items],
  )
  const detailItem = items.find((i) => i.id === detailItemId) ?? null
  const bookmarkDetailItem = items.find((i) => i.id === bookmarkDetailId) ?? null
  const popupItem = items.find((i) => i.id === popupItemId) ?? null

  // 交通編輯：兩端項目 + 既有設定（由相鄰對推導）
  const transitFrom = transitEdit ? (items.find((i) => i.id === transitEdit.fromId) ?? null) : null
  const transitTo = transitEdit ? (items.find((i) => i.id === transitEdit.toId) ?? null) : null
  // 大眾運輸的班次查詢基準：該天日期 + 上一站的離開時刻（三時間推算），未排時間則用當地 09:00。
  // 不帶時間 Google 會以「現在」查班表，在台灣半夜規劃日本行程等於問凌晨的班次，查無會退成全程步行。
  const transitDepart = useMemo(() => {
    if (!transitFrom || !currentDay?.date) return null
    const tz = transitFrom.timezone ?? tripTz
    if (!tz) return null
    const at = instantFromDayMinutes(
      currentDay.date,
      daySchedule.get(transitFrom.id)?.departure ?? DEFAULT_TRANSIT_DEPART_MIN,
      tz,
    )
    // Google 不接受過去時刻；已過的日期退回不帶時間（等同以現在查）
    return at && at.getTime() > Date.now() ? { at, tz } : null
  }, [transitFrom, currentDay?.date, tripTz, daySchedule])

  const editingTransport = transitEdit
    ? (transportByPair.get(`${transitEdit.fromId}|${transitEdit.toId}`) ?? null)
    : null

  // 以當天/書籤第一個座標當搜尋偏好（提升在地相關性）
  const mapBias = useMemo<google.maps.LatLngLiteral | undefined>(() => {
    const withCoord = [...dayItems, ...bookmarks].find((i) => i.lat != null && i.lng != null)
    return withCoord ? { lat: withCoord.lat as number, lng: withCoord.lng as number } : undefined
  }, [dayItems, bookmarks])

  function openSearch(state: NonNullable<SearchState>) {
    setSearchBias(mapBoundsRef.current ?? mapBias)
    setSearch(state)
  }

  function handleLocateMe() {
    if (!navigator.geolocation) {
      setError('此裝置不支援定位功能')
      return
    }
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setMyLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude, nonce: Date.now() })
        setLocating(false)
      },
      (err) => {
        const msgs: Record<number, string> = {
          1: '定位權限被拒絕，請在瀏覽器設定中允許',
          2: '無法取得位置資訊',
          3: '定位逾時，請重試',
        }
        setError(msgs[err.code] ?? '定位失敗')
        setLocating(false)
      },
      { enableHighAccuracy: true, timeout: 10000 },
    )
  }

  function stationLabelFor(item: Item): string | null {
    if (item.status !== 'scheduled' || !item.day_id) return null
    const day = days.find((d) => d.id === item.day_id)
    if (!day) return null
    if (item.type === 'area') return `Day ${day.day_index}・區域`
    const dayPoints = items
      .filter((i) => i.status === 'scheduled' && i.day_id === item.day_id && i.type === 'point')
      .sort((a, b) => a.order_index - b.order_index)
    const idx = dayPoints.findIndex((p) => p.id === item.id)
    return idx >= 0 ? `Day ${day.day_index}・第 ${idx + 1} 站` : `Day ${day.day_index}`
  }

  function selectDay(dayId: string) {
    setCurrentDayId(dayId)
    setSelectedItemId(null)
    setPopupItemId(null)
  }

  // activity_log 摘要用的「Day N」字樣
  function dayLabelOf(dayId: string | null): string {
    const d = days.find((x) => x.id === dayId)
    return d ? `Day ${d.day_index}` : '行程'
  }

  // ---- 加入地點 / 候選（PlaceSearch 的 onPick；失敗則 throw 讓搜尋頁內顯示） ----
  async function handlePick(place: PickedPlace, kind: PickKind) {
    // 書籤改兩段式：先關搜尋、再跳清單選擇（見 handleConfirmBookmark），不在此直接 addItem
    if (kind === 'bookmark') {
      setPendingBookmark(place)
      setSearch(null)
      return
    }
    if (kind === 'candidate' && search?.targetItemId) {
      const areaName = items.find((i) => i.id === search.targetItemId)?.name ?? '區域'
      const cand = await addCandidate({
        item_id: search.targetItemId,
        name: place.name,
        lat: place.lat,
        lng: place.lng,
        google_place_id: place.google_place_id,
      })
      setCandidates((cs) => [...cs, cand])
      logActivity(tripId, meId, 'candidate_add', `在「${areaName}」加了候選「${place.name}」`)
    } else {
      const newItem = await addItem({
        trip_id: tripId,
        type: 'point',
        status: 'scheduled',
        day_id: currentDayId,
        name: place.name,
        lat: place.lat,
        lng: place.lng,
        google_place_id: place.google_place_id,
        photo_url: place.photo_url,
        place_category: place.place_category,
      })
      setItems((its) => [...its, newItem])
      logActivity(tripId, meId, 'item_add', `把「${place.name}」加到 ${dayLabelOf(currentDayId)}`)
    }
    setSearch(null)
  }

  // 功能 2：選好清單後才真正建立書籤（tags 即清單；至少一個）。失敗 throw 給 ListPickerSheet 顯示。
  // upsert：本趟若已有同一地點（不論已排入或已是書籤），只標收藏旗標＋併入清單、不新增重複，
  // 否則會產生「同地點兩筆、且新書籤筆 day_id=null 顯示未排入」的錯亂。
  async function handleConfirmBookmark(lists: string[]) {
    if (!pendingBookmark) return
    const place = pendingBookmark
    const existing = findSamePlace(items, place)
    if (existing) {
      const mergedTags = [...new Set([...existing.tags, ...lists])]
      const patch: ItemPatch = { is_bookmarked: true, tags: mergedTags }
      // 既有點原本沒照片、而這次帶了照片 → 順手補上，書籤卡才有縮圖
      if (!existing.photo_url && place.photo_url) patch.photo_url = place.photo_url
      if (!existing.place_category && place.place_category) patch.place_category = place.place_category
      const updated = await updateItem(existing.id, patch)
      setItems((its) => its.map((i) => (i.id === existing.id ? updated : i)))
      const where = updated.day_id ? `（已在 ${dayLabelOf(updated.day_id)}，仍保留行程）` : ''
      logActivity(tripId, meId, 'item_add', `把「${updated.name}」加進書籤${where}`)
    } else {
      const newItem = await addItem({
        trip_id: tripId,
        type: 'point',
        status: 'bookmark',
        day_id: null,
        name: place.name,
        lat: place.lat,
        lng: place.lng,
        google_place_id: place.google_place_id,
        photo_url: place.photo_url,
        place_category: place.place_category,
        is_bookmarked: true,
        tags: lists,
      })
      setItems((its) => [...its, newItem])
      // 標籤可為空：沒選就不附括號，免得通知出現「（）」
      const tagText = lists.length > 0 ? `（${lists.map(tagLabel).join(' ')}）` : ''
      logActivity(tripId, meId, 'item_add', `把「${place.name}」加進書籤${tagText}`)
    }
    // 新清單名補建 metadata 列（best-effort：失敗不影響書籤本身）
    try {
      await ensureListsExist(tripId, lists)
    } catch (e) {
      console.warn('[map] 補建清單 metadata 失敗', e)
    }
    setPendingBookmark(null)
  }

  // 功能 4：把 POI 卡片的地點加入行程（當天）或書籤；沿用 addItem。
  // 失敗時 throw 給 PoiPopup 顯示 inline 錯誤（成功才 setPoi(null) 關卡）。
  async function handleAddPoi(kind: 'point' | 'bookmark') {
    if (!poi) return
    // 書籤改兩段式：把 POI 帶進 pendingBookmark、關卡 → 跳清單選擇
    if (kind === 'bookmark') {
      setPendingBookmark({
        name: poi.name,
        lat: poi.lat,
        lng: poi.lng,
        google_place_id: poi.google_place_id,
        photo_url: poi.photo_url,
        place_category: poi.place_category,
      })
      setPoi(null)
      return
    }
    const newItem = await addItem({
      trip_id: tripId,
      type: 'point',
      status: 'scheduled',
      day_id: currentDayId,
      name: poi.name,
      lat: poi.lat,
      lng: poi.lng,
      google_place_id: poi.google_place_id,
      photo_url: poi.photo_url,
      place_category: poi.place_category,
    })
    setItems((its) => [...its, newItem])
    logActivity(tripId, meId, 'item_add', `把「${poi.name}」加到 ${dayLabelOf(currentDayId)}`)
    setPoi(null)
  }

  async function handleUpdateItem(id: string, patch: ItemPatch) {
    try {
      const updated = await updateItem(id, patch)
      setItems((its) => its.map((i) => (i.id === id ? updated : i)))
    } catch (e) {
      setError(errMessage(e))
      // rethrow 讓詳情頁不把失敗當成功（樂觀合併、關閉頁面等都要 gate 在真的成功上）
      throw e
    }
  }

  async function handleRemoveItem(id: string) {
    try {
      // 名稱要在刪除前抓，否則 state 已濾掉查不到
      const name = items.find((i) => i.id === id)?.name ?? '一個項目'
      await removeItem(id)
      setItems((its) => its.filter((i) => i.id !== id))
      setCandidates((cs) => cs.filter((c) => c.item_id !== id))
      // DB 端 transports FK on delete cascade 會清掉；本地同步移除避免殘留查表
      setTransports((ts) => ts.filter((t) => t.from_item_id !== id && t.to_item_id !== id))
      setDetailItemId(null)
      setPopupItemId(null)
      setSelectedItemId(null)
      logActivity(tripId, meId, 'item_remove', `移除了「${name}」`)
    } catch (e) {
      setError(errMessage(e))
      throw e
    }
  }

  // 從書籤刪除：只允許未排入者（整筆刪）；已排入者 UI 先擋，removeFromBookmarks 也會 throw
  async function handleRemoveBookmark(item: Item) {
    try {
      await removeFromBookmarks(item)
      setItems((its) => its.filter((i) => i.id !== item.id))
      setCandidates((cs) => cs.filter((c) => c.item_id !== item.id))
      setTransports((ts) => ts.filter((t) => t.from_item_id !== item.id && t.to_item_id !== item.id))
      logActivity(tripId, meId, 'item_remove', `移除了書籤「${item.name}」`)
    } catch (e) {
      setError(errMessage(e))
      // 沒刪成多半是對方剛把它排進行程：重抓一次，畫面上的舊垃圾桶就會換成「查看當天」
      listItems(tripId)
        .then(setItems)
        .catch((re) => console.warn('[MapTab] 刪除失敗後重抓項目失敗', re))
      throw e
    }
  }

  // 搜尋結果與地圖地標卡上的「已在書籤／已排入 Day N」與它的「查看」
  function savedFor(target: { google_place_id?: string | null; lat?: number | null; lng?: number | null }) {
    const st = placeStatusOf(items, days, target)
    if (!st) return null
    return {
      text: st.text,
      onView: () => {
        setSearch(null)
        setPoi(null)
        if (st.scheduled?.day_id) {
          setBmFilter(EMPTY_FILTER)
          setCurrentDayId(st.scheduled.day_id)
          setSelectedItemId(st.scheduled.id)
          setPopupItemId(st.scheduled.id)
          return
        }
        if (st.bookmark) setBookmarkDetailId(st.bookmark.id)
      },
    }
  }

  // 書籤卡排入某天（使用者 2026-12-17 選定「再加一次」）：還有未排入的那筆就把它排進去；
  // 都已排在別天時另加一筆到那天，原本那天保留——同一景點本來就可以排在多天或同天兩次
  async function handleScheduleGroup(g: PlaceGroup, dayId: string) {
    const free = g.unscheduled[0]
    if (free) {
      await handleMoveDay(free.id, dayId)
      return
    }
    const src = g.rep
    try {
      const newItem = await addItem({
        trip_id: tripId,
        type: src.type,
        status: 'scheduled',
        day_id: dayId,
        name: src.name,
        alias: src.alias,
        lat: src.lat,
        lng: src.lng,
        google_place_id: src.google_place_id,
        photo_url: src.photo_url,
        place_category: src.place_category,
        radius_m: src.radius_m,
        timezone: src.timezone,
        is_bookmarked: true,
        tags: g.tags,
      })
      setItems((its) => [...its, newItem])
      setCurrentDayId(dayId)
      logActivity(tripId, meId, 'item_add', `把「${displayName(src)}」也排進 ${dayLabelOf(dayId)}`)
    } catch (e) {
      setError(errMessage(e))
      throw e
    }
  }

  // 刪除景點（只在沒有任何一天排著時可用）：刪掉它未排入的書籤筆，回傳復原函式（6 秒內可按）
  async function handleRemoveGroup(g: PlaceGroup): Promise<() => Promise<void>> {
    const removed: Item[] = []
    const removedCands: AreaCandidate[] = []
    for (const it of g.unscheduled) {
      const cands = candidates.filter((c) => c.item_id === it.id)
      await handleRemoveBookmark(it)
      removed.push(it)
      removedCands.push(...cands)
    }
    return async () => {
      try {
        await restoreItems(removed, removedCands)
        setItems((its) => [...its.filter((i) => !removed.some((r) => r.id === i.id)), ...removed])
        setCandidates((cs) => [...cs.filter((c) => !removedCands.some((r) => r.id === c.id)), ...removedCands])
        logActivity(tripId, meId, 'item_add', `復原了書籤「${displayName(g.rep)}」`)
      } catch (e) {
        setError(errMessage(e))
        throw e
      }
    }
  }

  // 合併卡改標籤：寫回這個景點的每一筆，任一筆的標籤都和卡片一致
  async function handleUpdateGroupTags(g: PlaceGroup, tags: string[]) {
    await Promise.all(g.items.map((i) => handleUpdateItem(i.id, { tags })))
  }

  // 功能 3：複製景點（插在原項目之後）。其後項目 order_index 在 DB 已順移，故整批重抓。
  async function handleDuplicate(item: Item) {
    try {
      await duplicateItem(item)
      setItems(await listItems(tripId))
      setDetailItemId(null)
      logActivity(tripId, meId, 'item_add', `複製了「${displayName(item)}」`)
    } catch (e) {
      setError(errMessage(e))
      throw e
    }
  }

  // 重排/移動天後清掉不再相鄰的自動交通段（flight/custom 保留，見 danglingTransportIds）
  async function cleanupDanglingTransports(nextItems: Item[]) {
    const ids = danglingTransportIds(nextItems, transports)
    if (ids.length === 0) return
    try {
      await removeTransports(ids)
      setTransports((ts) => ts.filter((t) => !ids.includes(t.id)))
    } catch (e) {
      // 清理失敗不致命：殘留段在下次重排時會再嘗試
      console.warn('[map] 清理失效交通失敗', e)
    }
  }

  async function handleMoveDay(id: string, dayId: string) {
    try {
      const name = items.find((i) => i.id === id)?.name ?? '一個項目'
      const updated = await moveItemToDay(id, dayId)
      const nextItems = items.map((i) => (i.id === id ? updated : i))
      setItems(nextItems)
      setCurrentDayId(dayId)
      setDetailItemId(null)
      setPopupItemId(null)
      setSelectedItemId(null)
      logActivity(tripId, meId, 'item_move', `把「${name}」移到 ${dayLabelOf(dayId)}`)
      void cleanupDanglingTransports(nextItems)
    } catch (e) {
      setError(errMessage(e))
      throw e
    }
  }

  // 從行程移出但保留書籤（只給已收藏的地點用）：資料、備註、標籤都留著，可再排到別天
  async function handleUnschedule(id: string) {
    try {
      const name = items.find((i) => i.id === id)?.name ?? '一個項目'
      const fromDay = items.find((i) => i.id === id)?.day_id
      const updated = await unscheduleToBookmark(id)
      const nextItems = items.map((i) => (i.id === id ? updated : i))
      setItems(nextItems)
      setDetailItemId(null)
      setPopupItemId(null)
      setSelectedItemId(null)
      logActivity(
        tripId,
        meId,
        'item_move',
        `把「${name}」移出${fromDay ? ` ${dayLabelOf(fromDay)}` : '行程'}，保留在書籤`,
      )
      void cleanupDanglingTransports(nextItems)
    } catch (e) {
      setError(errMessage(e))
      throw e
    }
  }

  async function handleToggleCandidate(candidate: AreaCandidate) {
    const next = !candidate.chosen
    setCandidates((cs) => cs.map((c) => (c.id === candidate.id ? { ...c, chosen: next } : c)))
    try {
      await setCandidateChosen(candidate.id, next)
    } catch (e) {
      setCandidates((cs) => cs.map((c) => (c.id === candidate.id ? { ...c, chosen: !next } : c)))
      setError(errMessage(e))
    }
  }

  async function handleRemoveCandidate(id: string) {
    const prev = candidates
    setCandidates((cs) => cs.filter((c) => c.id !== id))
    try {
      await removeCandidate(id)
    } catch (e) {
      setCandidates(prev)
      setError(errMessage(e))
    }
  }

  // 交通：以相鄰對 upsert（一段一列），回寫本地 state（依 id 取代/新增）。
  // 失敗時 throw 給 TransitDetail 顯示 inline 錯誤（不在此吞掉）。
  async function handleSaveTransport(fromId: string, toId: string, payload: TransitSavePayload) {
    const saved = await upsertTransport({
      trip_id: tripId,
      from_item_id: fromId,
      to_item_id: toId,
      ...payload,
    })
    setTransports((ts) => [...ts.filter((t) => t.id !== saved.id), saved])
    const fromName = items.find((i) => i.id === fromId)?.name ?? '起點'
    const toName = items.find((i) => i.id === toId)?.name ?? '終點'
    logActivity(tripId, meId, 'transport_set', `設定了「${fromName} → ${toName}」的交通`)
  }

  async function handleRemoveTransport(id: string) {
    try {
      // from/to 名稱要在刪除前反查
      const tr = transports.find((t) => t.id === id)
      const fromName = tr ? items.find((i) => i.id === tr.from_item_id)?.name : null
      const toName = tr ? items.find((i) => i.id === tr.to_item_id)?.name : null
      await removeTransport(id)
      setTransports((ts) => ts.filter((t) => t.id !== id))
      setTransitEdit(null)
      logActivity(
        tripId,
        meId,
        'transport_remove',
        fromName && toName ? `移除了「${fromName} → ${toName}」的交通` : '移除了一段交通',
      )
    } catch (e) {
      setError(errMessage(e))
    }
  }

  async function handleConfirmArea(data: {
    name: string
    time_slot: string | null
    radius_m: number
  }) {
    if (!pendingAreaCenter) return
    const newItem = await addItem({
      trip_id: tripId,
      type: 'area',
      status: 'scheduled',
      day_id: currentDayId,
      name: data.name,
      lat: pendingAreaCenter.lat,
      lng: pendingAreaCenter.lng,
      radius_m: data.radius_m,
      time_slot: data.time_slot,
    })
    setItems((its) => [...its, newItem])
    setPendingAreaCenter(null)
    setCollapsed(false) // 圈區域時收合了側欄，建好展開回來讓新卡片看得到
    logActivity(tripId, meId, 'item_add', `把區域「${data.name}」加到 ${dayLabelOf(currentDayId)}`)
  }

  function handleMapClick(latLng: google.maps.LatLngLiteral) {
    if (areaMode) {
      setPendingAreaCenter(latLng)
      setAreaMode(false)
    } else {
      setSelectedItemId(null)
      setPopupItemId(null)
      setPoi(null)
    }
  }

  function onDragStart(e: DragStartEvent) {
    setActiveDragId(String(e.active.id))
    activeDragRef.current = true
  }

  // 拖拉結束/取消：解除 refetch 封鎖，把拖拉期間累積的 pending 補上
  function endDragGuard() {
    activeDragRef.current = false
    if (pendingReloadRef.current.size > 0) {
      if (reloadTimerRef.current != null) window.clearTimeout(reloadTimerRef.current)
      reloadTimerRef.current = window.setTimeout(flushReloads, 300)
    }
  }

  function onDragEnd(e: DragEndEvent) {
    setActiveDragId(null)
    endDragGuard()
    const { active, over } = e
    if (!over) return
    const activeId = String(active.id)
    const overId = String(over.id)

    if (overId.startsWith('day:')) {
      const dayId = overId.slice(4)
      const item = items.find((i) => i.id === activeId)
      if (item && item.day_id !== dayId) void handleMoveDay(activeId, dayId)
      return
    }

    if (activeId !== overId) {
      const ids = dayItems.map((i) => i.id)
      const oldIndex = ids.indexOf(activeId)
      const newIndex = ids.indexOf(overId)
      if (oldIndex < 0 || newIndex < 0) return
      const newOrder = arrayMove(ids, oldIndex, newIndex)
      // 樂觀更新本地 order_index，再持久化
      const nextItems = items.map((i) => {
        const pos = newOrder.indexOf(i.id)
        return pos >= 0 ? { ...i, order_index: pos } : i
      })
      setItems(nextItems)
      void reorderItems(newOrder)
        .then(() => cleanupDanglingTransports(nextItems))
        .catch((err) => {
          setError(errMessage(err))
          // 逐列更新可能只寫入一半：以 DB 為準重抓，不讓本地留著假順序
          void reloadItinerary()
        })
    }
  }

  if (loading) {
    return <div className="flex h-full items-center justify-center text-ink-3">載入中…</div>
  }
  // 離線：地圖/搜尋/即時路線需網路，改顯唯讀快取行程（無快取時元件自顯「先連線一次」提示）
  if (!online) {
    return (
      <OfflineItinerary
        trip={trip}
        days={days}
        items={items}
        candidates={candidates}
        transports={transports}
        currentDayId={currentDayId}
        onSelectDay={selectDay}
      />
    )
  }
  if (error && !trip) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 px-8 text-center">
        <p className="text-sm text-danger-ink">{error}</p>
      </div>
    )
  }
  if (!env.googleMapsApiKey) {
    return (
      <div className="flex h-full items-center justify-center px-8 text-center text-sm text-danger-ink">
        缺少 Google Maps 金鑰，請在 .env 設定 VITE_GOOGLE_MAPS_API_KEY。
      </div>
    )
  }

  return (
    <div className="absolute inset-0 flex bg-map-bg">
      {/* mutation 失敗浮層：trip 載入後的 setError 在此顯示（載入失敗另有全頁分支）。點擊或 4 秒後消失。 */}
      {error && (
        <div
          role="alert"
          onClick={() => setError(null)}
          className="absolute inset-x-[14px] z-[90] flex cursor-pointer items-center gap-[10px] rounded-2xl bg-[#2b2440] px-[14px] py-3 text-white shadow-3 animate-dropin"
          style={{ top: 'calc(env(safe-area-inset-top) + 62px)' }}
        >
          <span className="flex-1 text-[13px] font-semibold leading-[1.4]">{error}</span>
          <span className="flex opacity-70" aria-hidden="true">
            <Icon name="x" size={16} />
          </span>
        </div>
      )}
      <APIProvider apiKey={env.googleMapsApiKey} language="zh-TW" region="TW">
        {/* 背景補抓當天項目的營業時間快照（功能 8）；需在 APIProvider 內 */}
        <HoursSync
          items={dayItems}
          onUpdated={(u) => setItems((its) => its.map((i) => (i.id === u.id ? u : i)))}
        />
        <CategorySync
          items={items}
          onUpdated={(u) => setItems((its) => its.map((i) => (i.id === u.id ? u : i)))}
        />
        {/* DnD 同時包住 DayTabs（放置目標）與 DaySidebar（拖拉來源），故置於雙欄之上 */}
        <DndContext
          sensors={sensors}
          collisionDetection={collisionDetection}
          onDragStart={onDragStart}
          onDragEnd={onDragEnd}
          onDragCancel={() => {
            setActiveDragId(null)
            endDragGuard()
          }}
        >
          {/* 左：地圖區（窄=全幅；寬=flex-1）。浮層都放這層、相對地圖區定位，
              寬螢幕時自動只佔左半、不會被右側行程欄蓋到。 */}
          <div className="relative min-w-0 flex-1">
            <TripMap
              dayItems={filterOn ? [] : dayItems}
              bookmarks={filterOn ? filterMarkers : bookmarks}
              bookmarkLabels={filterOn ? filterLabels : undefined}
              fitOverride={filterCoords}
              transportByPair={transportByPair}
              selectedItemId={selectedItemId}
              showRoute={showRoute}
              areaMode={areaMode}
              fallbackCenter={fallbackCenter}
              allCoords={allCoords}
              onSelectItem={(it) => {
                setSelectedItemId(it.id)
                setPopupItemId(it.id)
                setPoi(null)
              }}
              onMapClick={handleMapClick}
              onPoiSelected={(p) => {
                setPoi(p)
                setPopupItemId(null)
                setSelectedItemId(null)
              }}
              onPoiError={(m) => setError(m)}
              onBoundsChanged={(b) => { mapBoundsRef.current = b }}
              myLocation={myLocation}
            />

            {trip && <MapTopBar />}

            {/* 右側留 56px 給定位鍵，兩者同列不重疊 */}
            <div
              className="pointer-events-none absolute inset-x-0 z-30 pl-3 pr-[64px]"
              // 頂列旅程名鈕高 44px（12＋44），留 6px 間距
              style={{ top: 'calc(env(safe-area-inset-top) + 62px)' }}
            >
              <div className="pointer-events-auto">
                {filterOn ? (
                  // 篩選中：日期列換成篩選條（當天行程此時已收起）；點條身重開書籤、✕ 清除恢復原樣
                  <div className="flex h-10 items-center gap-1 rounded-[13px] border border-line bg-surface pl-1 shadow-1">
                    <button
                      type="button"
                      onClick={() => setBookmarkOpen(true)}
                      className="flex min-h-[40px] min-w-0 flex-1 items-center gap-2 rounded-[12px] px-2 text-left active:bg-surface-2"
                    >
                      <Icon name="bookmark" size={14} className="flex-none text-pink-deep" />
                      <span className="min-w-0 flex-1 truncate text-[13px] font-bold">
                        篩選中：{filterSummary(bmFilter)}
                      </span>
                      <span className="num flex-none text-[12.5px] font-bold text-ink-3">
                        {matchedGroups.length} 個
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setBmFilter(EMPTY_FILTER)}
                      aria-label="清除書籤篩選"
                      className="flex h-10 w-10 flex-none items-center justify-center text-ink-2"
                    >
                      <Icon name="x" size={16} />
                    </button>
                  </div>
                ) : (
                  <DayTabs
                    days={days}
                    currentDayId={currentDayId}
                    dragging={activeDragId !== null}
                    onSelect={selectDay}
                  />
                )}
              </div>
            </div>

            {/* 定位按鈕 */}
            <button
              type="button"
              onClick={handleLocateMe}
              disabled={locating}
              aria-label="定位目前位置"
              className="absolute right-4 z-30 flex h-11 w-11 items-center justify-center rounded-full bg-surface shadow-3 active:scale-95 disabled:opacity-60"
              style={{ top: 'calc(env(safe-area-inset-top) + 74px)' }}
            >
              {locating ? (
                <span className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
              ) : (
                <Icon name="locate" size={20} className={myLocation ? 'text-primary' : 'text-ink-2'} />
              )}
            </button>

            {/* 圈區域模式：頂部提示 */}
            {areaMode && (
              <div
                className="absolute inset-x-4 z-[55] flex items-center gap-2 rounded-2xl bg-[#2b2440] px-4 py-3 text-white shadow-3"
                style={{ top: 'calc(env(safe-area-inset-top) + 120px)' }}
              >
                <Icon name="area" size={18} />
                <span className="flex-1 text-[13px] font-semibold">點地圖選擇區域中心</span>
                <button
                  type="button"
                  onClick={() => {
                    setAreaMode(false)
                    setCollapsed(false) // 取消圈區域也把側欄展開回來
                  }}
                  aria-label="取消"
                >
                  <Icon name="x" size={16} />
                </button>
              </div>
            )}

            {/* marker 小卡（圈區域模式時不顯示，避免遮擋） */}
            {popupItem && !areaMode && (
              <MarkerPopup
                item={popupItem}
                days={days}
                viewingDayId={currentDayId}
                onClose={() => {
                  setPopupItemId(null)
                  setSelectedItemId(null)
                }}
                onOpenDetail={() => {
                  setDetailItemId(popupItem.id)
                  setPopupItemId(null)
                }}
                onScheduleToDay={(dayId) => handleMoveDay(popupItem.id, dayId)}
              />
            )}

            {/* POI 資訊卡（點 Google 地標；圈區域模式時不顯示） */}
            {poi && !areaMode && (
              <PoiPopup
                poi={poi}
                dayLabel={dayLabelOf(currentDayId)}
                onClose={() => setPoi(null)}
                onAdd={handleAddPoi}
                saved={savedFor(poi)}
              />
            )}
          </div>

          {/* 右：當日行程面板。窄螢幕＝可收合的底部抽屜；寬螢幕＝右側固定欄、恆顯示 */}
          {!isWide && collapsed ? (
            <div className="absolute inset-x-4 bottom-6 z-20 flex gap-[9px]">
              <button
                type="button"
                onClick={() => openSearch({ mode: 'add' })}
                className="flex flex-1 items-center gap-[9px] rounded-lg bg-surface px-[14px] py-[12px] text-left shadow-3"
              >
                <Icon name="search" size={19} className="text-ink-3" />
                <span className="text-[14.5px] font-semibold text-ink-3">搜尋景點…</span>
              </button>
              {/* 收合看地圖找路時最常要翻書籤：入口不隨行程面板一起消失（Codex 2026-12-16） */}
              <button
                type="button"
                onClick={() => setBookmarkOpen(true)}
                aria-label={bookmarkGroups.length > 0 ? `書籤，共 ${bookmarkGroups.length} 個地點` : '書籤'}
                className="relative flex w-[50px] items-center justify-center rounded-lg bg-surface text-pink-deep shadow-3 active:scale-95"
              >
                {/* 與展開時的書籤鈕同款：一律實心＋數量（0 筆不顯示）；空心／實心只留給「這個地點已收藏」
                    （使用者 2026-12-16 選定） */}
                <Icon name="bookmark" size={19} fill />
                {bookmarkGroups.length > 0 && (
                  <span
                    aria-hidden="true"
                    className="num absolute -right-[5px] -top-[5px] flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-pink px-1 text-[10px] font-extrabold text-ink"
                  >
                    {bookmarkGroups.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setCollapsed(false)}
                aria-label="展開行程清單"
                className="flex w-[50px] items-center justify-center rounded-lg bg-surface text-primary-deep shadow-3 active:scale-95"
              >
                <Icon name="list" size={21} />
              </button>
            </div>
          ) : (
            <DaySidebar
              wide={isWide}
              day={currentDay}
              items={dayItems}
              candidatesByItem={candidatesByItem}
              transportByPair={transportByPair}
              selectedItemId={selectedItemId}
              showRoute={showRoute}
              onToggleRoute={() => setShowRoute((r) => !r)}
              onCollapse={() => setCollapsed(true)}
              onSelectItem={(it) => {
                setSelectedItemId(it.id)
                setDetailItemId(it.id)
                setPopupItemId(null)
              }}
              onSelectTransport={(from, to) => {
                setTransitEdit({ fromId: from.id, toId: to.id })
                setPopupItemId(null)
                setSelectedItemId(null)
              }}
              onToggleCandidate={handleToggleCandidate}
              onAddItem={() => setAddMenuOpen(true)}
              onOpenBookmarks={() => setBookmarkOpen(true)}
              // 以景點計，與書籤列表標題「書籤 N」一致（同一景點排多天只算一個）
              bookmarkCount={bookmarkGroups.length}
              schedule={daySchedule}
              warningsByItem={dayWarnings}
              warningCount={dayWarningCount}
            />
          )}
        </DndContext>

        {/* 詳情頁（畫面 3） */}
        {detailItem && trip && (
          <DetailSheet
            wide={isWide}
            item={detailItem}
            candidates={candidatesByItem.get(detailItem.id) ?? []}
            days={days}
            members={liveMembers.length > 0 ? liveMembers : trip.members}
            meId={meId}
            stationLabel={stationLabelFor(detailItem)}
            tripTz={tripTz}
            effTime={daySchedule.get(detailItem.id) ?? null}
            warnings={dayWarnings.get(detailItem.id) ?? []}
            onClose={() => setDetailItemId(null)}
            onUpdate={(patch) => handleUpdateItem(detailItem.id, patch)}
            onRemove={() => handleRemoveItem(detailItem.id)}
            onUnschedule={() => handleUnschedule(detailItem.id)}
            onDuplicate={() => handleDuplicate(detailItem)}
            onMoveDay={(dayId) => handleMoveDay(detailItem.id, dayId)}
            onToggleCandidate={handleToggleCandidate}
            onRemoveCandidate={handleRemoveCandidate}
            onAddCandidate={() => openSearch({ mode: 'candidate', targetItemId: detailItem.id })}
          />
        )}

        {/* 交通詳情（畫面 3 TransitDetail）：相鄰 from→to 兩項目間的交通 */}
        {transitEdit && transitFrom && transitTo && (
          <TransitDetail
            fromItem={transitFrom}
            toItem={transitTo}
            transport={editingTransport}
            meId={meId}
            departAt={transitDepart?.at ?? null}
            departTz={transitDepart?.tz ?? null}
            onClose={() => setTransitEdit(null)}
            onSave={(payload) => handleSaveTransport(transitEdit.fromId, transitEdit.toId, payload)}
            onRemove={() =>
              editingTransport ? handleRemoveTransport(editingTransport.id) : Promise.resolve()
            }
          />
        )}

        {/* 搜尋（加定點/書籤 或 加候選）——置於詳情之後，候選模式時疊在詳情之上 */}
        {search && (
          <PlaceSearch
            title={search.mode === 'candidate' ? '新增候選店家' : '搜尋景點'}
            mode={search.mode}
            bias={searchBias}
            onClose={() => setSearch(null)}
            onPick={handlePick}
            dayLabel={dayLabelOf(currentDayId)}
            savedOf={(placeId) => savedFor({ google_place_id: placeId })}
          />
        )}

        {/* 圈區域設定 sheet */}
        {pendingAreaCenter && (
          <AddAreaSheet
            onClose={() => {
              setPendingAreaCenter(null)
              setCollapsed(false) // 放棄建立也把側欄展開回來
            }}
            onConfirm={handleConfirmArea}
          />
        )}

        {/* 書籤（收藏）列表 */}
        {bookmarkOpen && (
          <BookmarkListSheet
            groups={bookmarkGroups}
            filter={bmFilter}
            onFilterChange={setBmFilter}
            onShowOnMap={() => {
              setBookmarkOpen(false)
              setCollapsed(true) // 收起行程抽屜，地圖露出來看符合的點
            }}
            days={days}
            viewingDayId={currentDayId}
            knownTags={knownTags}
            suspended={!!bookmarkDetailItem}
            onClose={() => setBookmarkOpen(false)}
            onAddBookmark={() => {
              setBookmarkOpen(false)
              openSearch({ mode: 'add' })
            }}
            candidateCountOf={(id) => candidates.filter((c) => c.item_id === id).length}
            onOpenDetail={(item) => setBookmarkDetailId(item.id)}
            onViewDay={(item) => {
              if (!item.day_id) return
              // 要看的是那天的行程：篩選中當天點與路線是收起的，先清掉
              setBmFilter(EMPTY_FILTER)
              setBookmarkOpen(false)
              setCurrentDayId(item.day_id)
              setSelectedItemId(item.id)
              setCollapsed(false)
            }}
            onScheduleToDay={handleScheduleGroup}
            onRemove={handleRemoveGroup}
            onUpdateTags={handleUpdateGroupTags}
          />
        )}

        {/* 書籤詳情（全頁浮層）：點書籤列表裡的景點名開啟 */}
        {bookmarkDetailItem && trip && (
          <BookmarkDetailSheet
            item={bookmarkDetailItem}
            days={days}
            viewingDayId={currentDayId}
            members={liveMembers.length > 0 ? liveMembers : trip.members}
            meId={meId}
            candidateNames={candidates.filter((c) => c.item_id === bookmarkDetailItem.id).map((c) => c.name)}
            onClose={() => setBookmarkDetailId(null)}
            onUpdate={(patch) => handleUpdateItem(bookmarkDetailItem.id, patch)}
            // 和書籤卡同一套「再加一次」：已排在別天的不會被搬走
            onScheduleToDay={(dayId) => {
              const g = bookmarkGroups.find((x) => x.items.some((i) => i.id === bookmarkDetailItem.id))
              return g ? handleScheduleGroup(g, dayId) : handleMoveDay(bookmarkDetailItem.id, dayId)
            }}
            onRemove={async () => {
              await handleRemoveBookmark(bookmarkDetailItem)
              setBookmarkDetailId(null)
            }}
          />
        )}

        {/* 加入書籤前的清單選擇（像 Google 地圖「儲存到清單」） */}
        {pendingBookmark && (
          <ListPickerSheet
            placeName={pendingBookmark.name}
            knownLists={knownTags}
            onClose={() => setPendingBookmark(null)}
            onConfirm={handleConfirmBookmark}
          />
        )}

        {/* 「＋ 加項目」動作選單 */}
        {addMenuOpen && (
          <Sheet onClose={() => setAddMenuOpen(false)}>
            <div className="min-h-0 overflow-y-auto px-[22px] pb-[34px] pt-2">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-xl font-bold">加什麼？</h2>
                <SheetCloseButton onClick={() => setAddMenuOpen(false)} />
              </div>
              <div className="flex flex-col gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setAddMenuOpen(false)
                    openSearch({ mode: 'add' })
                  }}
                  className="flex items-center gap-3 rounded-lg border border-line bg-surface p-4 text-left shadow-1 active:scale-[0.99]"
                >
                  <span className="flex h-11 w-11 flex-none items-center justify-center rounded-[13px] bg-primary-soft text-primary-deep">
                    <Icon name="pin" size={22} />
                  </span>
                  <div>
                    <div className="text-[15px] font-bold">搜尋景點加定點</div>
                    <div className="text-[12.5px] text-ink-3">餐廳、景點、地址都可</div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddMenuOpen(false)
                    setCollapsed(true)
                    setAreaMode(true)
                  }}
                  className="flex items-center gap-3 rounded-lg border border-line bg-surface p-4 text-left shadow-1 active:scale-[0.99]"
                >
                  <span className="flex h-11 w-11 flex-none items-center justify-center rounded-[13px] bg-primary-soft text-primary-deep">
                    <Icon name="area" size={22} />
                  </span>
                  <div>
                    <div className="text-[15px] font-bold">圈一個區域</div>
                    <div className="text-[12.5px] text-ink-3">放多個不排序的候選店家</div>
                  </div>
                </button>
              </div>
            </div>
          </Sheet>
        )}
      </APIProvider>
    </div>
  )
}
