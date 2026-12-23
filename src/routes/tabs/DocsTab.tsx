import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useAuth } from '../../lib/auth'
import { requireTrip, TripGoneError } from '../../lib/api'
import {
  listDocuments,
  listDocumentsByTransport,
  listDocumentsByLodging,
  listLinkCounts,
  removeDocument,
  updateDocument,
} from '../../lib/documents'
import { listFlights, removeTransport, type FlightView } from '../../lib/transports'
import { listLodgings, removeLodging } from '../../lib/lodgings'
import { logActivity } from '../../lib/activity'
import { useTripRealtime } from '../../lib/tripRealtime'
import { cacheDocument, openDocument } from '../../lib/documentView'
import { listCachedPaths, removeCached } from '../../lib/offline/docCache'
import { saveDocsSnapshot, getDocsSnapshot } from '../../lib/offline/docsMetaCache'
import { useOnline } from '../../lib/useOnline'
import { errMessage } from '../../lib/errMessage'
import type { Document, DocumentCategory, Lodging, TripMemberWithProfile } from '../../lib/types'
import Icon from '../../components/Icon'
import DocRow from '../../components/docs/DocRow'
import UploadSheet from '../../components/docs/UploadSheet'
import DocActionsSheet from '../../components/docs/DocActionsSheet'
import NoteViewer from '../../components/docs/NoteViewer'
import FlightCard from '../../components/docs/FlightCard'
import FlightFormSheet from '../../components/docs/FlightFormSheet'
import LodgingCard from '../../components/docs/LodgingCard'
import LodgingFormSheet from '../../components/docs/LodgingFormSheet'
import DocLinkSheet from '../../components/docs/DocLinkSheet'
import { formatDateParen, formatSyncTime, tripDayIndex } from '../../lib/date'
import { DOC_TABS, categoryLabel } from '../../components/docs/docMeta'
import TripHeader from '../../components/TripHeader'
import { recall, remember } from '../../lib/tabMemory'

// 畫面 4 文件匣：四分類上傳/瀏覽 + 離線快取（IndexedDB）。連結在行程/交通詳情頁管理（多對多）。
function LoadingBox({ what }: { what: string }) {
  return (
    <p className="rounded-lg border border-line bg-surface-2 px-3 py-4 text-center text-sm text-ink-3" role="status">
      正在讀取{what}…
    </p>
  )
}

function LoadFailed({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <div className="flex items-center justify-center gap-3 rounded-lg border border-line bg-surface-2 px-3 py-4 text-sm leading-[1.5] text-ink-2">
      {what}讀取失敗（原資料沒有被刪除）
      <button
        type="button"
        onClick={onRetry}
        className="rounded-md bg-primary px-3 py-[6px] text-sm font-bold text-white"
      >
        重試
      </button>
    </div>
  )
}

export default function DocsTab() {
  const { tripId = '' } = useParams()
  const { user } = useAuth()
  const meId = user?.id ?? ''
  // 成員以 provider 的為準（旅伴改名即時更新）；離線時退回本頁讀到的快照
  const { ticks, trip: liveTrip, members: liveMembers, people, bumpLocal } = useTripRealtime()
  // 航班與住宿會建立／改動行程項目（機場、住宿日）與交通段：存好就叫背景的地圖頁重讀，不等即時事件
  const notifyItinerary = useCallback(() => bumpLocal(['items', 'transports']), [bumpLocal])

  const [documents, setDocuments] = useState<Document[]>([])
  const [linkCounts, setLinkCounts] = useState<Map<string, number>>(new Map())
  const [members, setMembers] = useState<TripMemberWithProfile[]>([])
  const shownMembers = liveMembers.length > 0 ? liveMembers : members
  const [tripStart, setTripStart] = useState<string | null>(null) // 旅程起訖（航班/住宿日期防呆）
  const [tripEnd, setTripEnd] = useState<string | null>(null)
  const [cachedPaths, setCachedPaths] = useState<Set<string>>(new Set())
  const [tab, setTab] = useState<DocumentCategory>(() => {
    const saved = recall('docsTab', tripId)
    return DOC_TABS.find((t) => t.k === saved)?.k ?? 'flight'
  })
  useEffect(() => remember('docsTab', tripId, tab), [tripId, tab])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const online = useOnline()
  const [offlinePreview, setOfflinePreview] = useState(false)
  // 網路看似可用但查詢失敗、改用快照顯示：同樣是唯讀，頁首不可再寫「線上」
  const [snapshotAt, setSnapshotAt] = useState<string | null>(null)
  const effectiveOffline = !online || offlinePreview || snapshotAt !== null
  const [reloadKey, setReloadKey] = useState(0)
  // 非阻斷提示（例：已上傳但這台裝置離線下載失敗）；與整頁 error 分開
  const [notice, setNotice] = useState<string | null>(null)
  const [loadedOnline, setLoadedOnline] = useState(false)
  const [snapshotFailed, setSnapshotFailed] = useState(false)
  const [snapshotRetry, setSnapshotRetry] = useState(0)
  // 航班/住宿各自讀取：失敗要能和「成功但零筆」分開，不可誤報「尚無」
  const [flightsError, setFlightsError] = useState(false)
  const [lodgingsError, setLodgingsError] = useState(false)
  // 第一次查詢回來前不可說「尚無」：慢網路下會誘使使用者重複新增
  const [flightsLoaded, setFlightsLoaded] = useState(false)
  const [lodgingsLoaded, setLodgingsLoaded] = useState(false)
  const reloadFlightsRef = useRef<() => Promise<void>>(async () => {})
  const reloadLodgingsRef = useRef<() => Promise<void>>(async () => {})

  // false＝關閉；'file'/'note'＝開上傳表單並預選該模式
  const [uploadOpen, setUploadOpen] = useState<false | 'file' | 'note'>(false)
  const [addMenuOpen, setAddMenuOpen] = useState(false)
  const [actionDoc, setActionDoc] = useState<Document | null>(null)
  const [viewerDoc, setViewerDoc] = useState<Document | null>(null) // 開啟中的備忘錄（功能 6）

  // 功能 5：航班（機票分頁）
  const [flights, setFlights] = useState<FlightView[]>([])
  const [flightTickets, setFlightTickets] = useState<Map<string, Document | null>>(new Map())
  const [flightFormOpen, setFlightFormOpen] = useState(false)
  const [editingFlight, setEditingFlight] = useState<FlightView | null>(null)

  // 住宿（住宿分頁）
  const [lodgings, setLodgings] = useState<Lodging[]>([])
  const [lodgingDocs, setLodgingDocs] = useState<Map<string, Document[]>>(new Map())
  const [lodgingFormOpen, setLodgingFormOpen] = useState(false)
  const [editingLodging, setEditingLodging] = useState<Lodging | null>(null)
  const [linkingLodging, setLinkingLodging] = useState<Lodging | null>(null) // 卡片「＋訂房單」

  // 訂位代號點了就複製：畫面上方短暫提示「已複製 XXX」
  const [copied, setCopied] = useState<string | null>(null)
  const copiedTimerRef = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(copiedTimerRef.current), [])
  async function handleCopy(code: string) {
    let msg: string
    try {
      await navigator.clipboard.writeText(code)
      msg = `已複製 ${code}`
    } catch {
      // 剪貼簿被瀏覽器拒絕（非 https、權限）：代號字可長按選取
      msg = '無法自動複製，請長按代號選取'
    }
    setCopied(msg)
    window.clearTimeout(copiedTimerRef.current)
    copiedTimerRef.current = window.setTimeout(() => setCopied(null), 1800)
  }

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      setError(null)
      try {
        const [trip, docs, cached] = await Promise.all([
          requireTrip(tripId),
          listDocuments(tripId),
          listCachedPaths(),
        ])
        const counts = await listLinkCounts(docs.map((d) => d.id))
        if (!active) return
        setMembers(trip.members)
        setTripStart(trip.start_date)
        setTripEnd(trip.end_date)
        setDocuments(docs)
        setLinkCounts(counts)
        setCachedPaths(new Set(cached))
        setSnapshotAt(null)
        setLoadedOnline(true)
      } catch (e) {
        // 網路失敗：用快照唯讀還原清單；已快取路徑是本機狀態，另行讀取
        // （上面 Promise.all 整包 reject，cached 沒拿到）
        // 已不是成員就不退回快照（requireTrip 已把這台裝置上的副本清掉）
        const snap =
          e instanceof TripGoneError
            ? null
            : await getDocsSnapshot(tripId).catch((cacheErr) => {
                console.warn('[docs] 讀取離線清單失敗', cacheErr)
                return null
              })
        if (active && snap) {
          setMembers(snap.members)
          setTripStart(snap.tripStart)
          setTripEnd(snap.tripEnd)
          setDocuments(snap.documents)
          setLinkCounts(new Map(snap.linkCounts))
          setSnapshotAt(snap.cachedAt)
          try {
            setCachedPaths(new Set(await listCachedPaths()))
          } catch {
            // 讀本機快取清單失敗不致命，未快取檔案照樣灰階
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
  }, [tripId, reloadKey])

  // 旅程改期：航班、住宿的「第幾天」與日期提醒要跟著新日期
  useEffect(() => {
    if (!liveTrip) return
    setTripStart(liveTrip.start_date)
    setTripEnd(liveTrip.end_date)
  }, [liveTrip])

  // 離線清單快照跟著線上清單走：上傳、附檔、改名、刪除、即時同步後都覆寫，
  // 否則剛上傳的檔案雖已下載到本機，斷線重進時清單裡卻沒有那一列。
  // 只在資料來自線上時寫（snapshotAt !== null 代表畫面本身就是舊快照）。
  useEffect(() => {
    if (!loadedOnline || snapshotAt !== null) return
    saveDocsSnapshot(tripId, {
      members,
      tripStart,
      tripEnd,
      documents,
      linkCounts: [...linkCounts.entries()],
      cachedAt: new Date().toISOString(),
    })
      .then(() => setSnapshotFailed(false))
      .catch((e) => {
        console.warn('[docs] 離線清單寫入失敗', e)
        setSnapshotFailed(true)
      })
  }, [loadedOnline, snapshotAt, tripId, members, tripStart, tripEnd, documents, linkCounts, snapshotRetry])

  // 連線恢復（離線轉線上的那一刻）：文件、航班、住宿一起重抓，
  // 否則斷線時沒載到的航班/住宿會在恢復後誤報為「尚無」
  const wasOnlineRef = useRef(online)
  useEffect(() => {
    const cameBack = online && !wasOnlineRef.current
    wasOnlineRef.current = online
    if (!cameBack) return
    if (snapshotAt !== null) setReloadKey((k) => k + 1)
    void reloadFlightsRef.current()
    void reloadLodgingsRef.current()
  }, [online, snapshotAt])

  // Realtime：documents 變更（多半是對方上傳/刪除）→ 靜默 refetch，不閃 loading。
  // cachedPaths 是本機 IndexedDB 狀態，但文件新增多半伴隨本機的「上傳後順手下載」（任何上傳入口都可能），
  // 一併重讀才不會列表與預覽各說各話；讀本機清單很便宜。
  const docsTick = ticks.documents
  const firstDocsTickRef = useRef(true)
  useEffect(() => {
    if (firstDocsTickRef.current) {
      firstDocsTickRef.current = false
      return
    }
    let active = true
    async function reload() {
      try {
        const docs = await listDocuments(tripId)
        const counts = await listLinkCounts(docs.map((d) => d.id))
        if (!active) return
        setDocuments(docs)
        setLinkCounts(counts)
      } catch (e) {
        console.warn('[docs] 即時刷新失敗', e)
      }
      try {
        const cached = await listCachedPaths()
        if (active) setCachedPaths(new Set(cached))
      } catch (e) {
        console.warn('[docs] 讀取本機快取清單失敗', e)
      }
    }
    void reload()
    return () => {
      active = false
    }
  }, [docsTick, tripId])

  // 功能 5：載入航班 + 各段連結的機票檔（取第一個檔案型文件當代表）
  const reloadFlights = useCallback(async () => {
    try {
      const fl = await listFlights(tripId)
      setFlights(fl)
      const entries = await Promise.all(
        fl.map(async (f) => {
          try {
            const docs = await listDocumentsByTransport(f.transport.id)
            const ticket = docs.find((d) => d.kind === 'file') ?? docs[0] ?? null
            return [f.transport.id, ticket] as const
          } catch {
            return [f.transport.id, null] as const
          }
        }),
      )
      setFlightTickets(new Map(entries))
      setFlightsError(false)
    } catch (e) {
      console.warn('[docs] 航班載入失敗', e)
      setFlightsError(true)
    } finally {
      setFlightsLoaded(true)
    }
  }, [tripId])
  reloadFlightsRef.current = reloadFlights

  useEffect(() => {
    void reloadFlights()
  }, [reloadFlights])

  // Realtime：交通變更（對方新增/改/刪航班）→ 重載航班
  const transportsTick = ticks.transports
  const firstTransportsTickRef = useRef(true)
  useEffect(() => {
    if (firstTransportsTickRef.current) {
      firstTransportsTickRef.current = false
      return
    }
    void reloadFlights()
  }, [transportsTick, reloadFlights])

  // 刪除航班：只移除 flight 交通段（起訖機場 point 保留）。throw 交給航班表單底部的刪除鈕顯示。
  async function handleDeleteFlight(flight: FlightView) {
    await removeTransport(flight.transport.id)
    notifyItinerary()
    setFlights((prev) => prev.filter((f) => f.transport.id !== flight.transport.id))
    logActivity(
      tripId,
      meId,
      'transport_remove',
      `刪除了航班 ${flight.transport.flight_no ?? ''}`.trim(),
    )
  }

  // 機票／訂房單卡片的「查看」：與下方檔案列同一套（Codex 2026-12-16 晚間複審 #3）——
  // 離線或預覽時未下載的不去取遠端網址（必失敗又沒回饋），改顯示「尚未下載」提示；開檔失敗也要說
  function handleViewTicket(ticket: Document) {
    if (ticket.kind === 'note') {
      setViewerDoc(ticket)
      return
    }
    const path = ticket.storage_path
    if (!path) return
    if (effectiveOffline && !cachedPaths.has(path)) {
      setUnavailableDoc(ticket)
      return
    }
    void openDocument(path).catch((e) => setNotice(errMessage(e)))
  }

  // 表單附檔已嘗試下載到本機：重讀本機快取清單，失敗則告知
  async function afterAttachmentSaved(cacheFailed?: boolean) {
    try {
      setCachedPaths(new Set(await listCachedPaths()))
    } catch (e) {
      console.warn('[docs] 讀取本機快取清單失敗', e)
    }
    if (cacheFailed) setNotice('附檔已上傳，但這台裝置離線下載失敗。可在下方文件點開後按「下載供離線使用」重試。')
  }

  async function handleFlightSaved(cacheFailed?: boolean) {
    notifyItinerary()
    await afterAttachmentSaved(cacheFailed)
    await reloadFlights()
    // 機票檔上傳會新增文件，刷新文件清單與連結數
    try {
      const docs = await listDocuments(tripId)
      setDocuments(docs)
      setLinkCounts(await listLinkCounts(docs.map((d) => d.id)))
    } catch (e) {
      console.warn('[docs] 航班存檔後刷新文件失敗', e)
    }
  }

  // 住宿載入 + 即時刷新（訂房單刪除會把 lodgings.doc_id set null → 觸發 lodgings 事件）
  const reloadLodgings = useCallback(async () => {
    try {
      const ls = await listLodgings(tripId)
      setLodgings(ls)
      setLodgingsError(false)
      // 各住宿連結的訂房單（卡片只留一顆「查看訂房單」）；單筆失敗當作沒有，不擋整頁
      const entries = await Promise.all(
        ls.map(async (l) => {
          try {
            return [l.id, await listDocumentsByLodging(l.id)] as const
          } catch (e) {
            console.warn('[docs] 住宿連結文件載入失敗', e)
            return [l.id, [] as Document[]] as const
          }
        }),
      )
      setLodgingDocs(new Map(entries))
    } catch (e) {
      console.warn('[docs] 住宿載入失敗', e)
      setLodgingsError(true)
    } finally {
      setLodgingsLoaded(true)
    }
  }, [tripId])
  reloadLodgingsRef.current = reloadLodgings

  useEffect(() => {
    void reloadLodgings()
  }, [reloadLodgings])

  const lodgingsTick = ticks.lodgings
  const firstLodgingsTickRef = useRef(true)
  useEffect(() => {
    if (firstLodgingsTickRef.current) {
      firstLodgingsTickRef.current = false
      return
    }
    void reloadLodgings()
  }, [lodgingsTick, reloadLodgings])

  // 刪除住宿：住宿項目經 items.lodging_id cascade 自動清。throw 交給住宿表單底部的刪除鈕顯示。
  async function handleDeleteLodging(lodging: Lodging) {
    await removeLodging(lodging.id)
    notifyItinerary()
    setLodgings((prev) => prev.filter((l) => l.id !== lodging.id))
    logActivity(tripId, meId, 'item_remove', `刪除了住宿「${lodging.name}」`)
  }

  async function handleLodgingSaved(cacheFailed?: boolean) {
    notifyItinerary()
    await afterAttachmentSaved(cacheFailed)
    await reloadLodgings()
    try {
      const docs = await listDocuments(tripId)
      setDocuments(docs)
      setLinkCounts(await listLinkCounts(docs.map((d) => d.id)))
    } catch (e) {
      console.warn('[docs] 住宿存檔後刷新文件失敗', e)
    }
  }

  // 從住宿卡管理連結後，刷新文件清單的「已連結 N 處」（連結數含 lodging）
  const refreshLinkCounts = useCallback(async () => {
    try {
      setLinkCounts(await listLinkCounts(documents.map((d) => d.id)))
    } catch (e) {
      console.warn('[docs] 連結數刷新失敗', e)
    }
  }, [documents])

  // 住宿的連結文件變了（卡片「＋訂房單」或編輯表單「管理」）：卡片的訂房單鈕與文件連結數一起刷新
  const handleLodgingLinksChanged = useCallback(() => {
    void reloadLodgings()
    void refreshLinkCounts()
    // 「上傳並連結」會順手下載到這台：不重讀，列表會停在「這台未下載」而預覽顯示已下載（Codex 2026-12-17）
    listCachedPaths()
      .then((p) => setCachedPaths(new Set(p)))
      .catch((e) => console.warn('[docs] 讀取本機快取清單失敗', e))
  }, [reloadLodgings, refreshLinkCounts])

  // 機票分頁依出發日分段：「1/25(一) · Day 1」
  const flightGroups = useMemo(() => {
    const groups: { date: string; flights: FlightView[] }[] = []
    for (const f of flights) {
      const date = f.transport.depart_local?.slice(0, 10) ?? ''
      const last = groups[groups.length - 1]
      if (last && last.date === date) last.flights.push(f)
      else groups.push({ date, flights: [f] })
    }
    return groups
  }, [flights])

  // 離線預覽要預告「斷網時真的看得到什麼」：讀本機持久保存的那份清單，而不是記憶體裡的線上清單
  // （清單寫入失敗時兩者會不同）
  const previewing = offlinePreview && online && snapshotAt === null
  const [previewSnap, setPreviewSnap] = useState<{ documents: Document[] } | null>(null)
  useEffect(() => {
    if (!previewing) return
    let active = true
    getDocsSnapshot(tripId)
      .then((s) => {
        if (active) setPreviewSnap({ documents: s?.documents ?? [] })
      })
      .catch((e) => {
        console.warn('[docs] 讀取離線清單失敗', e)
        if (active) setPreviewSnap({ documents: [] })
      })
    listCachedPaths()
      .then((p) => {
        if (active) setCachedPaths(new Set(p))
      })
      .catch((e) => console.warn('[docs] 讀取本機快取清單失敗', e))
    return () => {
      active = false
    }
  }, [previewing, tripId, snapshotRetry])
  const shownDocs = previewing ? (previewSnap?.documents ?? []) : documents
  // 已下載到這台、但離線清單沒有它：斷網時沒有入口
  const orphanCached = previewing
    ? documents.filter(
        (d) =>
          d.kind === 'file' &&
          cachedPaths.has(d.storage_path ?? '') &&
          !shownDocs.some((s) => s.id === d.id),
      )
    : []

  const byTab = useMemo(() => shownDocs.filter((d) => d.category === tab), [shownDocs, tab])
  const byTabFiles = byTab.filter((d) => d.kind === 'file')
  const cachedInTab = byTabFiles.filter((d) => cachedPaths.has(d.storage_path ?? '')).length
  // 離線：已快取的檔案與所有備忘錄（內文隨列載入）在前、未快取檔案灰階在後；線上：全部正常顯示
  const isViewable = (d: Document) => d.kind === 'note' || cachedPaths.has(d.storage_path ?? '')
  const visible = effectiveOffline ? byTab.filter(isViewable) : byTab
  const grayed = effectiveOffline ? byTab.filter((d) => !isViewable(d)) : []

  // 離線/預覽時改名、分類、下載、刪除都不會成功：已下載的直接開，未下載的只說明原因
  function openDoc(d: Document) {
    if (d.kind === 'note') setViewerDoc(d)
    else if (!effectiveOffline) setActionDoc(d)
    else if (d.storage_path && cachedPaths.has(d.storage_path))
      void openDocument(d.storage_path).catch((e) => setNotice(errMessage(e)))
    else setUnavailableDoc(d)
  }

  // 「尚未下載」提示只屬於點它的那個情境（某分類＋離線或預覽中）：換分類、結束預覽、恢復連線就清掉，
  // 不再出現「已結束預覽卻還叫人結束預覽」（Codex 2026-12-16）。真正待重試的錯誤仍走 notice
  const [unavailableDoc, setUnavailableDoc] = useState<Document | null>(null)
  useEffect(() => {
    setUnavailableDoc(null)
  }, [tab, offlinePreview, online])

  function handleUploaded(doc: Document, cached: boolean, cacheFailed?: boolean) {
    setDocuments((prev) => [doc, ...prev])
    if (cached && doc.storage_path) {
      const path = doc.storage_path
      setCachedPaths((prev) => new Set(prev).add(path))
    }
    if (cacheFailed) setNotice('文件已上傳，但這台裝置離線下載失敗。可點開文件按「下載供離線使用」重試。')
    setTab(doc.category)
    setUploadOpen(false)
    logActivity(
      tripId,
      meId,
      'doc_add',
      doc.kind === 'note' ? `新增了備忘錄「${doc.file_name}」` : `上傳了文件「${doc.file_name}」`,
    )
  }

  // 備忘錄編輯存檔後更新清單與檢視器
  function handleNoteSaved(updated: Document) {
    setDocuments((prev) => prev.map((d) => (d.id === updated.id ? updated : d)))
    setViewerDoc(updated)
  }

  async function handleToggleCache(doc: Document, next: boolean) {
    // 只有檔案有 storage_path 可快取；備忘錄不會走到這裡
    const path = doc.storage_path
    if (!path) return
    if (next) {
      await cacheDocument(path)
      setCachedPaths((prev) => new Set(prev).add(path))
    } else {
      await removeCached(path)
      setCachedPaths((prev) => {
        const copy = new Set(prev)
        copy.delete(path)
        return copy
      })
    }
  }

  // 改名/改分類：只動 DB 中繼資料；改分類後自動切到對應分頁，並讓開著的操作頁同步新值。
  async function handleSaveMeta(
    doc: Document,
    patch: { file_name?: string; category?: DocumentCategory },
  ) {
    const updated = await updateDocument(doc.id, patch)
    setDocuments((prev) => prev.map((d) => (d.id === updated.id ? updated : d)))
    setActionDoc(updated)
    if (patch.category) setTab(updated.category)
  }

  async function handleDelete(doc: Document) {
    await removeDocument(doc)
    if (doc.storage_path) {
      const path = doc.storage_path
      await removeCached(path).catch(() => {})
      setCachedPaths((prev) => {
        const copy = new Set(prev)
        copy.delete(path)
        return copy
      })
    }
    setDocuments((prev) => prev.filter((d) => d.id !== doc.id))
    setActionDoc(null)
    setViewerDoc(null)
    logActivity(
      tripId,
      meId,
      'doc_remove',
      doc.kind === 'note' ? `刪除了備忘錄「${doc.file_name}」` : `刪除了文件「${doc.file_name}」`,
    )
  }

  if (loading) {
    return <div className="flex h-full items-center justify-center text-ink-3">載入中…</div>
  }
  if (error) {
    return (
      <div className="flex h-full items-center justify-center px-8 text-center text-sm text-danger-ink">
        {error}
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col lg:relative lg:mx-auto lg:w-full lg:max-w-[720px]">
      <div className="flex-none px-4 pt-2">
        <TripHeader variant="page" />
      </div>
      {/* appbar：標題 + 離線狀態鈕（線上可手動切預覽；真離線時鎖定） */}
      <div className="flex flex-none items-center justify-between px-4 pb-2">
        <h1 className="text-2xl font-bold tracking-[-0.02em]">文件匣</h1>
        <button
          type="button"
          disabled={!online || snapshotAt !== null}
          onClick={() => setOfflinePreview((v) => !v)}
          title={offlinePreview ? '結束離線預覽' : '預覽這台裝置離線時能看到的內容'}
          className="inline-flex items-center gap-[7px] rounded-md border px-3 py-2 text-sm font-bold disabled:opacity-90"
          style={
            effectiveOffline
              ? { color: 'var(--warn-ink)', background: 'var(--warn-soft)', borderColor: '#f3dcc0' }
              : { color: 'var(--ink-2)', background: 'var(--surface)', borderColor: 'var(--line)' }
          }
        >
          {/* 真的斷網才用斜線雲；線上的「預覽／結束預覽」是看一眼的動作，用眼睛 */}
          <Icon name={effectiveOffline && !previewing ? 'cloudoff' : 'eye'} size={18} />
          <span className="whitespace-nowrap">
            {/* 原本線上時只寫「線上」，看不出能按（Codex 2026-12-16）：改寫成按下去會做的事 */}
            {previewing ? '結束預覽' : effectiveOffline ? '離線中' : '預覽離線內容'}
          </span>
        </button>
      </div>

      {/* 四分類頁籤（含計數）：等寬四欄，窄螢幕第四類才不會被擠出畫面；<390px 省略圖示 */}
      <div className="grid flex-none grid-cols-4 gap-[7px] px-4 pb-3">
        {DOC_TABS.map((t) => {
          const on = tab === t.k
          // 機票、住宿頁的主體是航班／住宿卡：只算檔案會出現「機票 0」卻明明有兩班
          const n =
            shownDocs.filter((d) => d.category === t.k).length +
            (effectiveOffline ? 0 : t.k === 'flight' ? flights.length : t.k === 'lodging' ? lodgings.length : 0)
          return (
            <button
              key={t.k}
              type="button"
              onClick={() => setTab(t.k)}
              aria-pressed={on}
              className={`inline-flex min-w-0 items-center justify-center gap-[5px] rounded-md px-[6px] py-[9px] text-sm font-bold shadow-1 transition ${
                on ? 'bg-primary-soft text-primary-deep ring-1 ring-inset ring-primary-deep' : 'bg-surface text-ink-2'
              }`}
            >
              <span className="max-[389px]:hidden">
                <Icon name={t.ico} size={16} />
              </span>
              <span className="whitespace-nowrap">{t.label}</span>
              <span
                className={`num rounded-sm px-[6px] py-px text-xs ${
                  on ? 'bg-white' : 'bg-line'
                }`}
              >
                {n}
              </span>
            </button>
          )
        })}
      </div>

      {copied && (
        <div
          role="status"
          className="pointer-events-none fixed inset-x-0 top-[max(16px,env(safe-area-inset-top))] z-[60] flex justify-center px-4"
        >
          <span className="inline-flex items-center gap-[6px] rounded-md bg-ink px-4 py-[9px] text-sm font-bold text-white shadow-3">
            <Icon name="check" size={14} /> {copied}
          </span>
        </div>
      )}

      {notice && (
        <div className="flex-none px-4 pb-[10px]">
          <div className="flex items-start gap-2 rounded-md bg-warn-soft px-3 py-2 text-sm leading-[1.5] text-warn-ink">
            <Icon name="warn" size={14} className="mt-[3px] flex-none" />
            <span className="flex-1">{notice}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="關閉提示"
              className="-m-2 flex-none p-2"
            >
              <Icon name="x" size={14} />
            </button>
          </div>
        </div>
      )}

      {unavailableDoc && (
        <div className="flex-none px-4 pb-[10px]">
          <div
            role="status"
            className="flex items-start gap-2 rounded-md bg-warn-soft px-3 py-2 text-sm leading-[1.5] text-warn-ink"
          >
            <Icon name="cloud" size={14} className="mt-[3px] flex-none" />
            <span className="flex-1">
              「{unavailableDoc.file_name}」尚未下載到這台裝置
              {previewing ? '。' : '，連上網路後才能開啟或下載。'}
              {previewing && (
                <button
                  type="button"
                  onClick={() => {
                    const d = unavailableDoc
                    setOfflinePreview(false)
                    setActionDoc(d)
                  }}
                  className="ml-1 font-bold text-primary-deep underline underline-offset-2"
                >
                  {/* 只是結束預覽並打開這份的操作選單，下載還要再按一次（Codex 晚間複審 #3：原文案像會直接下載） */}
                  前往下載選項
                </button>
              )}
            </span>
            <button
              type="button"
              onClick={() => setUnavailableDoc(null)}
              aria-label="關閉提示"
              className="-m-2 flex-none p-2"
            >
              <Icon name="x" size={14} />
            </button>
          </div>
        </div>
      )}

      {/* 離線準備的問題只在這裡講一次、一顆重試：整趟旅程的數字，不跟目前分類的可用數混在同一句 */}
      {((snapshotFailed && (!effectiveOffline || previewing)) || orphanCached.length > 0) && (
        <div className="flex-none px-4 pb-[10px]">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md bg-warn-soft px-3 py-2 text-sm leading-[1.5] text-warn-ink">
            <Icon name="warn" size={14} className="flex-none" />
            <span className="min-w-0 flex-1">
              {orphanCached.length > 0
                ? `這趟旅程有 ${orphanCached.length} 份檔案還不能離線開啟（${[
                    ...new Set(orphanCached.map((d) => categoryLabel(d.category))),
                  ].join('、')}）。`
                : '離線用的文件清單沒有更新成功，斷網時可能看不到最新的檔案。'}
            </span>
            <button
              type="button"
              onClick={() => setSnapshotRetry((n) => n + 1)}
              className="flex-none whitespace-nowrap font-bold underline underline-offset-2"
            >
              重試更新清單
            </button>
          </div>
        </div>
      )}

      {effectiveOffline && (
        <div className="flex-none px-4 pb-[10px]">
          <div className="rounded-md bg-warn-soft px-3 py-2 text-sm font-bold leading-[1.6] text-warn-ink">
            <div className="flex items-center gap-[6px]">
              <Icon name={previewing ? 'eye' : 'cloudoff'} size={13} />
              {offlinePreview && online && snapshotAt === null
                ? '離線預覽：以下是這台裝置沒網路時能開的內容'
                : '離線唯讀：只能開啟已下載到這台裝置的檔案'}
            </div>
            {byTab.length > 0 && (
              <div className="font-semibold">
                {/* 只回答「斷網能開幾份」；檔案與備忘錄分開數，分頁上的總數含備忘錄 */}
                {categoryLabel(tab)}可離線開啟 {cachedInTab} 份檔案
                {byTab.length > byTabFiles.length ? `、${byTab.length - byTabFiles.length} 則備忘錄` : ''}
                ；旅伴要在自己的手機另外下載
              </div>
            )}
            {snapshotAt && (
              <div className="flex items-center gap-2 font-semibold">
                文件清單同步於 {formatSyncTime(snapshotAt)}
                {online && (
                  <button
                    type="button"
                    onClick={() => setReloadKey((k) => k + 1)}
                    className="underline underline-offset-2"
                  >
                    重新連線
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 清單 */}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-[110px]">
        {tab === 'flight' && (
          <div className="mb-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-base font-bold">航班</h3>
              {!effectiveOffline && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingFlight(null)
                    setFlightFormOpen(true)
                  }}
                  className="tap inline-flex items-center gap-1 rounded-md bg-primary px-[14px] py-2 text-sm font-bold text-white active:scale-95"
                >
                  <Icon name="plus" size={15} /> 新增航班
                </button>
              )}
            </div>
            {/* 航班不在離線快照內：預覽時照實呈現「沒網路看不到」，真斷線也不可說成「尚無航班」 */}
            {(effectiveOffline && (offlinePreview || flights.length === 0)) ? (
              <p className="rounded-lg border border-line bg-surface-2 px-3 py-4 text-center text-sm leading-[1.5] text-ink-3">
                離線時無法載入航班資訊。
                {cachedInTab > 0 ? '下方可查看已下載的機票檔案。' : '這台裝置沒有可離線開啟的機票檔案。'}
              </p>
            ) : flightsError ? (
              <LoadFailed what="航班" onRetry={() => void reloadFlights()} />
            ) : !flightsLoaded ? (
              <LoadingBox what="航班" />
            ) : flights.length === 0 ? (
              <p className="rounded-lg border border-line bg-surface-2 px-3 py-4 text-center text-sm leading-[1.5] text-ink-3">
                尚無航班。點「新增航班」輸入起訖機場與時間，系統會自動建立機場地點、換算時區與飛行時數。
              </p>
            ) : (
              <div className="flex flex-col gap-[14px]">
                {flightGroups.map((g) => {
                  const dayN = g.date ? tripDayIndex(g.date, tripStart, tripEnd) : null
                  return (
                    <section key={g.date || 'nodate'} className="flex flex-col gap-[10px]">
                      <h4 className="num px-1 text-sm font-bold text-ink-2">
                        {g.date ? formatDateParen(g.date) : '未填日期'}
                        {dayN && <span className="text-ink-3"> · Day {dayN}</span>}
                      </h4>
                      {g.flights.map((f) => (
                        <FlightCard
                          key={f.transport.id}
                          flight={f}
                          ticket={flightTickets.get(f.transport.id) ?? null}
                          tripStart={tripStart}
                          tripEnd={tripEnd}
                          members={shownMembers}
                          people={people}
                          meId={meId}
                          readOnly={effectiveOffline}
                          onEdit={() => {
                            setEditingFlight(f)
                            setFlightFormOpen(true)
                          }}
                          onCopy={(code) => void handleCopy(code)}
                          onViewTicket={() => {
                            const tk = flightTickets.get(f.transport.id)
                            if (tk) handleViewTicket(tk)
                          }}
                        />
                      ))}
                    </section>
                  )
                })}
              </div>
            )}
            {/* 「新增航班」與「上傳機票」是兩件事：機票檔案標題旁給文字入口，不必猜右下角圖示（Codex 2026-12-16）。
                緊貼標題靠左：靠右時捲到下方會落在右下加號底下，約三成按鈕面積被攔截（Codex 晚間複審 #4） */}
            {(byTab.length > 0 || !effectiveOffline) && (
              <div className="mb-2 mt-5 flex items-center gap-3">
                <h3 className="text-base font-bold">機票檔案</h3>
                {!effectiveOffline && (
                  <button
                    type="button"
                    onClick={() => setUploadOpen('file')}
                    className="tap inline-flex items-center gap-1 rounded-md bg-primary-soft px-[14px] py-2 text-sm font-bold text-primary-deep active:scale-95"
                  >
                    <Icon name="upload" size={15} /> 上傳機票
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {tab === 'lodging' && (
          <div className="mb-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-base font-bold">住宿</h3>
              {!effectiveOffline && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingLodging(null)
                    setLodgingFormOpen(true)
                  }}
                  className="tap inline-flex items-center gap-1 rounded-md bg-primary px-[14px] py-2 text-sm font-bold text-white active:scale-95"
                >
                  <Icon name="plus" size={15} /> 新增住宿
                </button>
              )}
            </div>
            {(effectiveOffline && (offlinePreview || lodgings.length === 0)) ? (
              <p className="rounded-lg border border-line bg-surface-2 px-3 py-4 text-center text-sm leading-[1.5] text-ink-3">
                離線時無法載入住宿資訊。
                {cachedInTab > 0 ? '下方可查看已下載的訂房單。' : '這台裝置沒有可離線開啟的訂房單。'}
              </p>
            ) : lodgingsError ? (
              <LoadFailed what="住宿" onRetry={() => void reloadLodgings()} />
            ) : !lodgingsLoaded ? (
              <LoadingBox what="住宿" />
            ) : lodgings.length === 0 ? (
              <p className="rounded-lg border border-line bg-surface-2 px-3 py-4 text-center text-sm leading-[1.5] text-ink-3">
                尚無住宿。點「新增住宿」輸入飯店與入住/退房日期，系統會自動在對應日期的頭尾放入飯店。
              </p>
            ) : (
              <div className="flex flex-col gap-[11px]">
                {lodgings.map((l) => (
                  <LodgingCard
                    key={l.id}
                    lodging={l}
                    docs={lodgingDocs.get(l.id) ?? []}
                    tripStart={tripStart}
                    tripEnd={tripEnd}
                    readOnly={effectiveOffline}
                    onEdit={() => {
                      setEditingLodging(l)
                      setLodgingFormOpen(true)
                    }}
                    onViewDoc={handleViewTicket}
                    onAddDoc={() => setLinkingLodging(l)}
                  />
                ))}
              </div>
            )}
            {byTab.length > 0 && (
              <h3 className="mb-2 mt-5 text-base font-bold">訂房單與其他文件</h3>
            )}
          </div>
        )}

        {byTab.length === 0 ? (
          tab === 'flight' || tab === 'lodging' ? null : (
          <div className="flex flex-col items-center gap-2 px-5 py-10 text-center">
            {/* 原本是設計稿的斜紋佔位框，直接露出「空狀態」字樣（Codex 2026-12-16）：改用該分類圖示 */}
            <div className="flex h-20 w-20 items-center justify-center rounded-full bg-primary-soft text-primary-deep">
              <Icon name={DOC_TABS.find((t) => t.k === tab)?.ico ?? 'doc'} size={34} />
            </div>
            <h3 className="mt-2 text-lg font-bold">這個分類還沒有文件</h3>
            <p className="text-base leading-[1.5] text-ink-3">
              上傳機票、訂房單或證件影本，
              <br />
              出國時一鍵就能找到。
            </p>
            {!effectiveOffline && (
              <button
                type="button"
                onClick={() => setUploadOpen('file')}
                className="mt-2 inline-flex items-center gap-2 rounded-md bg-primary-soft px-5 py-[13px] font-bold text-primary-deep active:scale-[0.98]"
              >
                <Icon name="upload" size={17} /> 上傳文件
              </button>
            )}
          </div>
          )
        ) : (
          <div className="flex flex-col gap-[11px]">
            {visible.map((d) => (
              <DocRow
                key={d.id}
                doc={d}
                uploader={shownMembers.find((m) => m.user_id === d.uploaded_by)}
                meId={meId}
                cached={cachedPaths.has(d.storage_path ?? '')}
                linkedCount={linkCounts.get(d.id) ?? 0}
                onClick={() => openDoc(d)}
              />
            ))}
            {grayed.map((d) => (
              <DocRow
                key={d.id}
                doc={d}
                uploader={shownMembers.find((m) => m.user_id === d.uploaded_by)}
                meId={meId}
                cached={false}
                linkedCount={linkCounts.get(d.id) ?? 0}
                disabled
                onClick={() => openDoc(d)}
              />
            ))}
          </div>
        )}
      </div>

      {/* 右下「新增」：上傳圖示看不出能寫備忘錄（Codex 2026-12-16），改成加號＋兩個並列選項。離線唯讀模式隱藏 */}
      {!effectiveOffline && (
        <>
          {addMenuOpen && (
            <>
              <div className="absolute inset-0 z-20" onClick={() => setAddMenuOpen(false)} aria-hidden="true" />
              <div
                className="absolute bottom-[92px] right-5 z-30 w-[180px] overflow-hidden rounded-md bg-surface shadow-3"
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setAddMenuOpen(false)
                }}
              >
                {(
                  [
                    { mode: 'file', icon: 'upload', label: '上傳檔案' },
                    { mode: 'note', icon: 'note', label: '寫備忘錄' },
                  ] as const
                ).map((o, i) => (
                  <button
                    key={o.mode}
                    type="button"
                    autoFocus={i === 0}
                    onClick={() => {
                      setAddMenuOpen(false)
                      setUploadOpen(o.mode)
                    }}
                    className={`flex w-full items-center gap-[10px] px-[14px] py-[13px] text-left text-base font-bold text-ink-2 active:bg-surface-2 ${
                      i === 0 ? 'border-b border-line' : ''
                    }`}
                  >
                    <Icon name={o.icon} size={16} /> {o.label}
                  </button>
                ))}
              </div>
            </>
          )}
          <button
            type="button"
            onClick={() => setAddMenuOpen((v) => !v)}
            aria-label="新增文件"
            aria-expanded={addMenuOpen}
            className="absolute bottom-6 right-5 z-30 flex h-14 w-14 items-center justify-center rounded-full bg-primary text-white shadow-3 active:scale-95"
          >
            <Icon name={addMenuOpen ? 'x' : 'plus'} size={24} />
          </button>
        </>
      )}

      {uploadOpen && (
        <UploadSheet
          tripId={tripId}
          defaultMode={uploadOpen}
          defaultCategory={tab}
          onUploaded={handleUploaded}
          onClose={() => setUploadOpen(false)}
        />
      )}

      {flightFormOpen && (
        <FlightFormSheet
          tripId={tripId}
          meId={meId}
          flight={editingFlight}
          tripStart={tripStart}
          tripEnd={tripEnd}
          members={shownMembers}
          people={people}
          allFlights={flights}
          onDelete={editingFlight ? () => handleDeleteFlight(editingFlight) : undefined}
          onClose={() => {
            setFlightFormOpen(false)
            setEditingFlight(null)
          }}
          onSaved={handleFlightSaved}
        />
      )}

      {lodgingFormOpen && (
        <LodgingFormSheet
          tripId={tripId}
          meId={meId}
          lodging={editingLodging}
          tripStart={tripStart}
          tripEnd={tripEnd}
          linkedCount={editingLodging ? (lodgingDocs.get(editingLodging.id)?.length ?? 0) : 0}
          onDelete={editingLodging ? () => handleDeleteLodging(editingLodging) : undefined}
          onLinksChanged={handleLodgingLinksChanged}
          onClose={() => {
            setLodgingFormOpen(false)
            setEditingLodging(null)
          }}
          onSaved={handleLodgingSaved}
        />
      )}

      {linkingLodging && (
        <DocLinkSheet
          tripId={tripId}
          targetKind="lodging"
          targetId={linkingLodging.id}
          targetName={linkingLodging.name}
          onChanged={handleLodgingLinksChanged}
          onClose={() => setLinkingLodging(null)}
        />
      )}

      {actionDoc && (
        <DocActionsSheet
          doc={actionDoc}
          cached={cachedPaths.has(actionDoc.storage_path ?? '')}
          canView={online || cachedPaths.has(actionDoc.storage_path ?? '')}
          canWrite={!effectiveOffline}
          linkedCount={linkCounts.get(actionDoc.id) ?? 0}
          onToggleCache={(next) => handleToggleCache(actionDoc, next)}
          onSaveMeta={(patch) => handleSaveMeta(actionDoc, patch)}
          onDelete={() => handleDelete(actionDoc)}
          onClose={() => setActionDoc(null)}
        />
      )}

      {viewerDoc && (
        <NoteViewer
          doc={viewerDoc}
          onClose={() => setViewerDoc(null)}
          // 離線時省略編輯/刪除回呼＝純檢視（寫入不會成功）
          onSaved={effectiveOffline ? undefined : handleNoteSaved}
          onDelete={effectiveOffline ? undefined : () => handleDelete(viewerDoc)}
          canWrite={!effectiveOffline}
        />
      )}
    </div>
  )
}
