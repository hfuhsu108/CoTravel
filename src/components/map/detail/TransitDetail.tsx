import { useRef, useState, type ReactNode } from 'react'
import { useParams } from 'react-router-dom'
import { useMapsLibrary } from '@vis.gl/react-google-maps'
import type { Item, TransitStep, Transport, TransportMode } from '../../../lib/types'
import { displayName } from '../../../lib/itinerary'
import { fetchDirectionsRoutes, type DirectionsMode, type RouteOption } from '../../../lib/directions'
import { fetchJapanTransit, isWithinJapan, JAPAN_TRANSIT_SITE } from '../../../lib/japanTransit'
import { uberRideUrl, grabUrl, openExternal } from '../../../lib/deeplinks'
import { errMessage } from '../../../lib/errMessage'
import { env } from '../../../lib/env'
import { useOnline } from '../../../lib/useOnline'
import { formatDurationZh, formatInstantZh } from '../../../lib/time'
import { formatMin, parseHHMM } from '../../../lib/schedule'
import Icon, { type IconName } from '../../Icon'
import Field, { inputClassName } from '../../ui/Field'
import Button from '../../ui/Button'
import { DurationPanel, PickerTrigger } from '../../ui/DateTimePickers'
import { TimelineGrid, TimelineLeg, TimelineStop } from '../../ui/Timeline'
import LinkedDocs from '../../docs/LinkedDocs'
import DocLinkSheet from '../../docs/DocLinkSheet'
import { boardingOf, missesBoarding, modeIcon, modeWord, stepIcon, transportLabel, transportMinutes } from '../transitMeta'
import RoutePreviewMap from '../RoutePreviewMap'
import { TransitShell, useTransportDocs } from './TransitShell'

// TransitDetail 儲存時往上拋的內容（trip_id/from/to 由 MapTab 補齊）
export interface TransitSavePayload {
  mode: TransportMode
  duration_min?: number | null
  distance_m?: number | null
  custom_label?: string | null
  cost_text?: string | null
  route_polyline?: string | null
  steps?: TransitStep[] | null
  notes?: string | null
}

interface TransitDetailProps {
  // 大眾運輸的班次查詢基準（絕對時刻 + 當地時區）。null＝無法判定或已是過去，退回以「現在」查。
  departAt?: Date | null
  departTz?: string | null
  // 時間軸兩端的時刻（當天分鐘數，跨日可能超過 1440）；行程還沒排時間就是 null
  departMin?: number | null
  arriveMin?: number | null
  fromItem: Item
  toItem: Item
  transport: Transport | null // 既有設定（null = 新建）
  onClose: () => void
  onSave: (payload: TransitSavePayload) => Promise<void>
  onRemove: () => Promise<void>
}

// UI 只提供這四種（enum 的 bike 本階段不放）
const MODES: { k: DirectionsMode | 'custom'; t: string }[] = [
  { k: 'walk', t: '步行' },
  { k: 'transit', t: '大眾運輸' },
  { k: 'drive', t: '開車' },
  { k: 'custom', t: '自訂' },
]

const TRANSIT_PRESETS = [10, 15, 20, 30, 45, 60]

// Embed API 的起訖點：優先 place_id（大型場所才不會被導到形心，同 Directions 的處理），退路為座標
function embedEndpoint(item: Item): string | null {
  if (item.google_place_id) return `place_id:${item.google_place_id}`
  if (item.lat != null && item.lng != null) return `${item.lat},${item.lng}`
  return null
}

// 內嵌 Google 地圖的大眾運輸路線（消費版資料）。用於 Directions API 在該地區
// 不提供 transit（如日本一律 ZERO_RESULTS）時，讓使用者不必離開 App 就看得到轉乘。
function embedTransitUrl(from: Item, to: Item): string | null {
  const origin = embedEndpoint(from)
  const destination = embedEndpoint(to)
  if (!origin || !destination || !env.googleMapsApiKey) return null
  const p = new URLSearchParams({
    key: env.googleMapsApiKey,
    origin,
    destination,
    mode: 'transit',
    language: 'zh-TW',
  })
  return `https://www.google.com/maps/embed/v1/directions?${p.toString()}`
}

// 行程上點開一段交通（航班另由 FlightDetail 呈現）。先給結果：時間軸卡寫幾點出發、怎麼去、幾點到，
// 換方式收在下面一列。原本四個方式鈕一直擺在最上面，誤點就重新查路線、原本的內容也跟著消失（使用者 2026-12-26）
export default function TransitDetail({
  fromItem,
  toItem,
  transport,
  departAt = null,
  departTz = null,
  departMin = null,
  arriveMin = null,
  onClose,
  onSave,
  onRemove,
}: TransitDetailProps) {
  const routesLib = useMapsLibrary('routes')
  const geometryLib = useMapsLibrary('geometry')
  const { tripId = '' } = useParams()
  const online = useOnline()
  // 改看內嵌消費版地圖的原因（null＝不顯示）：查無／日本班次服務連不上／使用者自己要對照
  const [transitEmbed, setTransitEmbed] = useState<EmbedReason | null>(null)

  // 還沒設定的段落一打開就是選方式；已設定的先看結果
  const [editing, setEditing] = useState(!transport)
  // 選方式時正在看的那一種；存檔前不影響原本的設定
  const [mode, setMode] = useState<TransportMode | null>(transport?.mode ?? null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // 功能 2：多路線候選
  const [routeOptions, setRouteOptions] = useState<RouteOption[]>([])
  const [previewIdx, setPreviewIdx] = useState(0) // 預覽中的路線（挑選前）
  // 連點不同方式時只收最後一次的結果，免得標「開車」卻列出步行路線
  const fetchSeq = useRef(0)

  // 自定義表單（mode=custom 時用；既有為 custom 則帶入）
  const isCustomTransport = transport?.mode === 'custom'
  const [customLabel, setCustomLabel] = useState(isCustomTransport ? (transport?.custom_label ?? '') : '')
  const [durationText, setDurationText] = useState(
    isCustomTransport && transport?.duration_min != null ? String(transport.duration_min) : '',
  )
  const [durationOpen, setDurationOpen] = useState(false)
  const [costText, setCostText] = useState(isCustomTransport ? (transport?.cost_text ?? '') : '')
  const [notes, setNotes] = useState(isCustomTransport ? (transport?.notes ?? '') : '')

  // 連結文件（所有交通段皆可連，多對多）：需 transport 已存在（有 id）才能連結
  const { docs: linkedDocs, refresh: refreshLinked } = useTransportDocs(transport?.id ?? null)
  const [manageOpen, setManageOpen] = useState(false)

  const fromCoord =
    fromItem.lat != null && fromItem.lng != null
      ? { lat: fromItem.lat, lng: fromItem.lng }
      : null
  const toCoord =
    toItem.lat != null && toItem.lng != null ? { lat: toItem.lat, lng: toItem.lng } : null
  const inJapan = !!fromCoord && !!toCoord && isWithinJapan(fromCoord, toCoord)

  // 選 Directions 模式：列出多條替代路線（功能 2），不自動存，待使用者挑選
  async function fetchRoutes(m: DirectionsMode) {
    const seq = ++fetchSeq.current
    setMode(m)
    setError(null)
    setLoading(false)
    setRouteOptions([])
    setTransitEmbed(null)
    if (!fromCoord || !toCoord) {
      setError('起點或終點缺少座標，無法計算路線')
      return
    }
    if (!routesLib || !geometryLib) {
      setError('地圖服務尚未就緒，請稍候再試')
      return
    }
    setLoading(true)
    if (m === 'transit' && inJapan) {
      try {
        const opts = await fetchJapanTransit(geometryLib, fromCoord, toCoord, departAt, !!departAt && departMin != null)
        if (seq !== fetchSeq.current) return
        setRouteOptions(opts)
        // 有排出發時間時，車程都從同一刻起算，最短的就是最早到的那班
        const totals = opts.map((o) => o.duration_min)
        setPreviewIdx(Math.max(0, totals.indexOf(Math.min(...totals))))
        if (opts.length === 0) setTransitEmbed('none')
      } catch (e) {
        if (seq !== fetchSeq.current) return
        console.error('[japanTransit]', e)
        setTransitEmbed('failed')
      } finally {
        if (seq === fetchSeq.current) setLoading(false)
      }
      return
    }
    try {
      // 有 place_id 用 placeId（Google 對到正式出入口，修正大型場所形心被導到錯站）
      const origin = fromItem.google_place_id ? { placeId: fromItem.google_place_id } : fromCoord
      const destination = toItem.google_place_id ? { placeId: toItem.google_place_id } : toCoord
      const opts = await fetchDirectionsRoutes(
        routesLib, geometryLib, origin, destination, m, departAt, !!departAt && departMin != null,
      )
      if (seq !== fetchSeq.current) return
      if (opts.length === 0) {
        // 大眾運輸查無：多半不是真的沒路線，而是該地區 Google 不開放 transit 給第三方 App
        if (m === 'transit') setTransitEmbed('none')
        else setError('找不到這段路線')
        return
      }
      setRouteOptions(opts)
      setPreviewIdx(0)
    } catch (e) {
      if (seq === fetchSeq.current) setError(errMessage(e))
    } finally {
      if (seq === fetchSeq.current) setLoading(false)
    }
  }

  function openEditor() {
    setMode(transport?.mode ?? null)
    setError(null)
    setEditing(true)
  }

  function closeEditor() {
    fetchSeq.current++
    setLoading(false)
    setError(null)
    setRouteOptions([])
    setTransitEmbed(null)
    setEditing(false)
  }

  // 挑一條路線：存起來（含步驟）並回到時間軸
  async function pickRoute(opt: RouteOption) {
    if (!mode) return
    setBusy(true)
    setError(null)
    try {
      await onSave({
        mode,
        duration_min: opt.duration_min,
        distance_m: opt.distance_m,
        cost_text: opt.cost_text,
        route_polyline: opt.encodedPath,
        steps: opt.steps,
      })
      closeEditor()
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setBusy(false)
    }
  }

  function selectMode(m: DirectionsMode | 'custom') {
    if (m === 'custom') {
      fetchSeq.current++
      setLoading(false)
      setTransitEmbed(null)
      setMode('custom')
      setError(null)
      setRouteOptions([])
    } else {
      void fetchRoutes(m)
    }
  }

  async function saveCustom() {
    setBusy(true)
    setError(null)
    try {
      const minutes = durationText.trim() ? Number.parseInt(durationText, 10) : null
      const manualMin = Number.isFinite(minutes) ? minutes : null
      await onSave({
        mode: 'custom',
        custom_label: customLabel.trim() || null,
        duration_min: manualMin,
        cost_text: costText.trim() || null,
        notes: notes.trim() || null,
        // 自定義無 Directions 路線 → 清掉舊 polyline（地圖改畫虛線直線）
        distance_m: null,
        route_polyline: null,
        steps: null,
      })
      closeEditor()
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setBusy(false)
    }
  }

  async function handleRemove() {
    setBusy(true)
    try {
      await onRemove()
    } finally {
      setBusy(false)
    }
  }

  // 開啟 Google Maps 路線導航（custom 不帶 travelmode）
  function openNavigation() {
    if (!fromCoord || !toCoord) return
    const tm =
      shownMode === 'walk' ? 'walking' : shownMode === 'transit' ? 'transit' : shownMode === 'drive' ? 'driving' : null
    const params = new URLSearchParams({
      api: '1',
      origin: `${fromCoord.lat},${fromCoord.lng}`,
      destination: `${toCoord.lat},${toCoord.lng}`,
    })
    if (tm) params.set('travelmode', tm)
    window.open(`https://www.google.com/maps/dir/?${params.toString()}`, '_blank', 'noopener,noreferrer')
  }

  const shownMode = editing ? mode : (transport?.mode ?? null)
  const departBasis = departAt && departTz ? formatInstantZh(departAt, departTz) : null
  // 返回一次只退一層：選方式中先回時間軸，不直接關掉整頁
  const back = editing && transport ? closeEditor : onClose
  const canRoute = !!fromCoord && !!toCoord

  return (
    <TransitShell
      label="交通詳情"
      title={!transport ? '加交通' : editing ? '換交通方式或路線' : modeTitle(transport)}
      onBack={back}
      overlay={
        manageOpen && transport ? (
          <DocLinkSheet
            tripId={tripId}
            targetKind="transport"
            targetId={transport.id}
            onChanged={refreshLinked}
            onClose={() => setManageOpen(false)}
          />
        ) : null
      }
    >
      {transport && !editing && (
        <div className="rounded-lg bg-surface p-4 shadow-1">
          <TransitTimeline
            transport={transport}
            fromName={displayName(fromItem)}
            toName={displayName(toItem)}
            departMin={departMin}
            arriveMin={arriveMin}
          />
          {canRoute && (
            <button
              type="button"
              onClick={openNavigation}
              className="mt-3 inline-flex min-h-[40px] items-center gap-[6px] rounded-md bg-primary-soft px-3 text-sm font-bold text-primary-deep active:scale-[0.98]"
            >
              <Icon name="directions" size={15} /> 開啟路線
            </button>
          )}
        </div>
      )}

      {editing && (
        <p className="mb-3 text-sm font-semibold leading-[1.5] text-ink-2">
          {displayName(fromItem)} → {displayName(toItem)}
        </p>
      )}

      {/* 挑路線時釘在上方：往下看候選卡片，也看得到地圖上的預覽 */}
      {canRoute && (
        <div
          className={`h-[170px] overflow-hidden rounded-lg shadow-1 land:h-[120px] ${
            editing ? 'sticky top-0 z-10' : 'relative mt-3'
          }`}
        >
          <RoutePreviewMap
            path={
              editing && routeOptions.length > 0
                ? (routeOptions[previewIdx]?.encodedPath ?? null)
                : editing && mode !== transport?.mode
                  ? null
                  : (transport?.route_polyline ?? null)
            }
            from={fromCoord}
            to={toCoord}
            mode={shownMode ?? 'custom'}
          />
        </div>
      )}

      {editing ? (
        <div className="mt-3">
          {/* 模式分段切換 */}
          <div className="mb-4 flex gap-1 rounded-md bg-surface-2 p-1">
            {MODES.map((m) => {
              const on = mode === m.k
              return (
                <button
                  key={m.k}
                  type="button"
                  onClick={() => selectMode(m.k)}
                  aria-pressed={on}
                  className={`min-h-[40px] flex-1 rounded-md text-sm font-bold transition ${
                    on ? 'bg-white text-primary-deep shadow-1' : 'text-ink-3'
                  }`}
                >
                  {m.t}
                </button>
              )
            })}
          </div>

          {error && <div className="mb-3 rounded-md bg-warn-soft px-3 py-2 text-sm text-warn-ink">{error}</div>}

          {mode === 'custom' ? (
            <div className="animate-fadeup">
              <Field label="交通方式">
                <input
                  value={customLabel}
                  onChange={(e) => setCustomLabel(e.target.value)}
                  placeholder="例如：新幹線、包車、渡輪、租機車"
                  className={inputClassName}
                />
              </Field>
              <div className="flex gap-3">
                <div className="flex-1">
                  <Field label="預估時間">
                    <PickerTrigger
                      icon="clock"
                      text={durationText ? formatDurationZh(Number(durationText)) : ''}
                      placeholder="選時間"
                      open={durationOpen}
                      onClick={() => setDurationOpen((o) => !o)}
                      ariaLabel={`預估時間，${durationText ? formatDurationZh(Number(durationText)) : '未填'}`}
                    />
                  </Field>
                </div>
                <div className="flex-1">
                  <Field label="費用">
                    <input
                      value={costText}
                      onChange={(e) => setCostText(e.target.value)}
                      placeholder="¥240"
                      className={`${inputClassName} num`}
                    />
                  </Field>
                </div>
              </div>
              {durationOpen && (
                <div className="-mt-[15px] mb-[15px]">
                  <DurationPanel
                    value={durationText ? Number(durationText) : null}
                    onChange={(n) => setDurationText(String(n))}
                    onDone={() => setDurationOpen(false)}
                    onClear={
                      durationText
                        ? () => {
                            setDurationText('')
                            setDurationOpen(false)
                          }
                        : undefined
                    }
                    presets={TRANSIT_PRESETS}
                  />
                </div>
              )}
              <Field label="備註">
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="例如：搭御堂筋線，記得用 ICOCA"
                  className={inputClassName}
                />
              </Field>
              <Button variant="primary" block disabled={busy || !customLabel.trim()} onClick={saveCustom}>
                <Icon name="check" size={17} /> 儲存
              </Button>
            </div>
          ) : loading ? (
            <div className="mb-4 rounded-lg bg-surface-2 py-[26px] text-center text-sm text-ink-3 shadow-1">
              計算路線中…
            </div>
          ) : transitEmbed ? (
            <TransitEmbedFallback
              reason={transitEmbed}
              url={embedTransitUrl(fromItem, toItem)}
              online={online}
              onUseCustom={() => selectMode('custom')}
              onBack={routeOptions.length > 0 ? () => setTransitEmbed(null) : undefined}
              onRetry={transitEmbed === 'failed' ? () => void fetchRoutes('transit') : undefined}
            />
          ) : routeOptions.length > 0 ? (
            // 多路線候選（功能 2）：挑一條
            <div className="mb-4 flex flex-col gap-2">
              <div className="text-sm font-bold text-ink-3">
                點卡片在上方地圖預覽，再按「選這條路線」（共 {routeOptions.length} 條）
              </div>
              {/* 班次隨時段差很多，標明基準才知道這個時間是算哪一班 */}
              {mode === 'transit' && departBasis && (
                <div className="text-xs text-ink-3">依 {departBasis} 出發查詢班次</div>
              )}
              {mode === 'transit' && inJapan && (
                <div className="text-xs leading-[1.6] text-ink-3">
                  {departBasis ? '' : '出發時間已過或沒有日期，改以現在的時間查詢。'}
                  班次來自
                  <a href={JAPAN_TRANSIT_SITE} target="_blank" rel="noreferrer" className="underline">
                    Transit API
                  </a>
                  ，非官方資料，搭車前請再確認。
                </div>
              )}
              {routeOptions.map((opt, i) => (
                <RouteOptionCard
                  key={i}
                  opt={opt}
                  selected={i === previewIdx}
                  busy={busy}
                  onPreview={() => setPreviewIdx(i)}
                  onPick={() => void pickRoute(opt)}
                />
              ))}
              {mode === 'transit' && inJapan && (
                <button
                  type="button"
                  onClick={() => setTransitEmbed('compare')}
                  className="min-h-[40px] w-full rounded-md border border-line text-sm font-bold text-ink-2 active:scale-[0.99]"
                >
                  沒有合適的？看 Google 地圖的路線
                </button>
              )}
            </div>
          ) : (
            !error && (
              <div className="mb-4 rounded-lg bg-surface-2 px-3 py-[26px] text-center text-sm text-ink-3 shadow-1">
                點上面的方式，列出可選的路線
              </div>
            )
          )}
          {!transport && canRoute && (
            <Button variant="soft" block onClick={openNavigation}>
              <Icon name="directions" size={17} /> 在 Google 地圖看路線
            </Button>
          )}
        </div>
      ) : (
        <div className="mt-3">
          <button
            type="button"
            onClick={openEditor}
            className="flex min-h-[50px] w-full items-center gap-3 border-b border-line text-left active:bg-surface-2"
          >
            <span className="flex w-[19px] flex-none justify-center text-ink-3">
              <Icon name="route" size={17} />
            </span>
            <span className="min-w-0 flex-1 text-base">換交通方式或路線</span>
            <Icon name="chevR" size={14} className="mr-1 flex-none text-ink-3" />
          </button>
          <LinkedDocs row docs={linkedDocs ?? []} onManage={() => setManageOpen(true)} />
        </div>
      )}

      {/* 叫車 deep link（功能 13）：帶目的地座標跳轉外部平台（無下單 API）。只有開車那段用得到 */}
      {toCoord && shownMode === 'drive' && (
        <div className="mt-5">
          <div className="mb-2 text-sm font-bold text-ink-3">叫車</div>
          <div className="flex gap-2">
            <RideButton label="Uber" onClick={() => openExternal(uberRideUrl(toCoord.lat, toCoord.lng, toItem.name))} />
            <RideButton label="Grab" onClick={() => openExternal(grabUrl())} />
          </div>
        </div>
      )}

      {transport && !editing && (
        <button
          type="button"
          disabled={busy}
          onClick={handleRemove}
          className="mt-6 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md bg-pink-soft text-base font-bold text-danger-ink active:scale-[0.98] disabled:opacity-50"
        >
          <Icon name="trash" size={16} /> 移除這段交通
        </button>
      )}
    </TransitShell>
  )
}

function modeTitle(t: Transport): string {
  return t.mode === 'custom' ? transportLabel(t) : modeWord(t.mode)
}

function RideButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-md bg-primary-soft text-base font-bold text-primary-deep active:scale-[0.98]"
    >
      <Icon name="car" size={16} /> {label}
    </button>
  )
}

// 時間軸：大眾運輸逐段列出（步行、哪條線、哪站到哪站）；步行與開車的步驟只是一個個轉彎，合成一段
// 離線行程也用這一份，兩邊看到的班次才會一致
export function TransitTimeline({
  transport: t,
  fromName,
  toName,
  departMin,
  arriveMin,
  offline = false,
}: {
  offline?: boolean // 離線沒有「換交通方式」可按，改提示連線後再查
  transport: Transport
  fromName: string
  toName: string
  departMin: number | null
  arriveMin: number | null
}) {
  const minutes = transportMinutes(t)
  const steps = t.mode === 'transit' && t.steps && t.steps.length > 0 ? t.steps : null
  const dayShift =
    departMin != null && arriveMin != null ? Math.floor(arriveMin / 1440) - Math.floor(departMin / 1440) : 0
  // 班次是照當時的出發時間查的；之後改了行程時間，晚走會錯過車，早走則還搭得上、但推算的抵達時間不準
  const ride = boardingOf(t)
  const missed = ride != null && missesBoarding(departMin, ride)
  const lastArrive = steps ? parseHHMM(steps[steps.length - 1].arrive) : null
  const drift = lastArrive != null && arriveMin != null ? (((arriveMin - lastArrive) % 1440) + 1440) % 1440 : 0
  const shifted = !missed && Math.min(drift, 1440 - drift) > 2
  const recheck = offline ? '連線後請重查' : '請按「換交通方式或路線」重查'
  const summary = [
    ride ? `最晚 ${formatMin(ride.leave)} 出發` : null,
    // 只有一段時上面已經寫了時間，不重複
    steps && minutes != null ? `共 ${formatDurationZh(minutes)}` : null,
    t.distance_m ? `${(t.distance_m / 1000).toFixed(1)} 公里` : null,
    t.cost_text,
  ].filter(Boolean)

  return (
    <>
      <TimelineGrid>
        <TimelineStop time={formatMin(departMin) || '—'} name={fromName} />
        <TimelineLeg>
          <div className="flex min-w-0 flex-col gap-2 py-2">
            {steps ? (
              steps.map((s, i) => (
                <Leg
                  key={i}
                  icon={stepIcon(s)}
                  label={s.mode === 'transit' ? `${s.vehicle ?? ''} ${s.line ?? ''}`.trim() || '搭乘' : modeWord(s.mode)}
                  minutes={s.duration_min}
                >
                  {s.mode === 'transit' && s.from && s.to && (
                    <div className="mt-[2px] text-sm leading-[1.45] text-ink-2">
                      {s.from} → {s.to}
                      {s.num_stops != null && <span className="text-ink-3">（{s.num_stops} 站）</span>}
                    </div>
                  )}
                  {s.mode === 'transit' && (s.depart || s.headsign) && (
                    <div className="mt-[2px] text-sm leading-[1.45] text-ink-3">
                      {s.depart && (
                        <span className="num">
                          {s.depart} 開、{s.arrive} 到
                        </span>
                      )}
                      {s.headsign && `${s.depart ? '，' : ''}往 ${s.headsign}`}
                    </div>
                  )}
                </Leg>
              ))
            ) : (
              <Leg icon={modeIcon(t.mode)} label={transportLabel(t)} minutes={minutes} />
            )}
          </div>
        </TimelineLeg>
        <TimelineStop time={formatMin(arriveMin) || '—'} dayShift={dayShift} name={toName} />
      </TimelineGrid>
      {summary.length > 0 && (
        <div className="num mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm font-bold text-ink-2">
          {summary.map((x) => (
            <span key={x}>{x}</span>
          ))}
        </div>
      )}
      {ride && missed && (
        <div className="mt-3 rounded-md bg-warn-soft px-3 py-2 text-sm leading-[1.5] text-warn-ink">
          {formatMin(departMin)} 才離開，趕不上 {formatMin(ride.board)} 的車，{recheck}
        </div>
      )}
      {ride && shifted && (
        <div className="mt-3 rounded-md bg-surface-2 px-3 py-2 text-sm leading-[1.5] text-ink-2">
          行程時間改過。{formatMin(ride.board)} 的車還趕得上，搭這班是 {formatMin(lastArrive)} 到；想找更早的車，{recheck}
        </div>
      )}
      {t.mode === 'transit' && !ride && (
        <div className="mt-3 rounded-md bg-surface-2 px-3 py-2 text-sm leading-[1.5] text-ink-2">
          這段沒有存下發車時刻，時間是用車程估的，搭車前請再查班次
        </div>
      )}
      {t.notes && (
        <div className="mt-3 rounded-md bg-surface-2 px-3 py-2 text-sm leading-[1.5] text-ink-2">{t.notes}</div>
      )}
    </>
  )
}

function Leg({
  icon,
  label,
  minutes,
  children,
}: {
  icon: IconName
  label: string
  minutes: number | null
  children?: ReactNode
}) {
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-bold text-ink-2">
        <span className="inline-flex min-w-0 items-center gap-[5px] rounded-sm bg-primary-soft px-[10px] py-[2px] text-primary-deep">
          <Icon name={icon} size={13} className="flex-none" />
          <span className="min-w-0 break-words">{label}</span>
        </span>
        {minutes != null && <span className="num">{formatDurationZh(minutes)}</span>}
      </div>
      {children}
    </div>
  )
}

type EmbedReason = 'none' | 'failed' | 'compare'

const EMBED_REASON: Record<EmbedReason, string> = {
  none: '這段查不到大眾運輸班次。',
  failed: '日本班次服務現在連不上。',
  compare: '',
}

// 查不到班次時的替代顯示：內嵌消費版 Google 地圖（有日本等地的轉乘資料）＋轉去自訂填寫。
// 內嵌地圖拿不到數字，故時間/車資仍需使用者看著地圖填進「自訂」。
function TransitEmbedFallback({
  reason,
  url,
  online,
  onUseCustom,
  onBack,
  onRetry,
}: {
  reason: EmbedReason
  url: string | null
  online: boolean
  onUseCustom: () => void
  onBack?: () => void
  onRetry?: () => void
}) {
  const hint = online && url ? '以下是 Google 地圖的路線，時間與車資可填進「自訂」保存。' : ''
  return (
    <div className="mb-4">
      {(onBack || onRetry) && (
        <button
          type="button"
          onClick={onBack ?? onRetry}
          className="mb-2 inline-flex min-h-[40px] items-center gap-[6px] rounded-md bg-primary-soft px-3 text-sm font-bold text-primary-deep active:scale-[0.98]"
        >
          {onBack ? '回到班次列表' : '重新查詢班次'}
        </button>
      )}
      {(EMBED_REASON[reason] || hint) && (
        <div
          className={`mb-2 rounded-md px-3 py-2 text-sm leading-[1.6] ${
            reason === 'compare' ? 'bg-surface-2 text-ink-2' : 'bg-warn-soft text-warn-ink'
          }`}
        >
          {EMBED_REASON[reason]}
          {hint}
        </div>
      )}
      {online && url ? (
        <iframe
          title="大眾運輸路線"
          src={url}
          loading="lazy"
          referrerPolicy="no-referrer-when-downgrade"
          className="h-[380px] w-full rounded-lg border-0 shadow-1"
        />
      ) : (
        <div className="rounded-lg bg-surface-2 py-[26px] text-center text-sm text-ink-3 shadow-1">
          {online ? '此段缺少地點資訊，無法顯示轉乘地圖' : '離線中，連線後可顯示轉乘地圖'}
        </div>
      )}
      <button
        type="button"
        onClick={onUseCustom}
        className="mt-2 w-full rounded-md border border-line py-[10px] text-sm font-bold text-ink-2 active:scale-[0.99]"
      >
        改用自訂交通填入時間
      </button>
    </div>
  )
}

// 單一步驟文字：步行→「步行 N 分」；開車→「開車 N 分」；搭乘→「公車 87」等
function stepLabel(s: TransitStep): string {
  if (s.mode === 'walk') return `步行 ${formatDurationZh(s.duration_min)}`
  if (s.mode === 'drive') return `開車 ${formatDurationZh(s.duration_min)}`
  const v = s.vehicle ?? '搭乘'
  const line = s.line ? ` ${s.line}` : ''
  const stops = s.num_stops != null ? `（${s.num_stops} 站）` : ''
  return `${v}${line}${stops}`
}

function clockSpan({ depart, arrive }: { depart: string; arrive: string }): number {
  return ((parseHHMM(arrive) ?? 0) - (parseHHMM(depart) ?? 0) + 1440) % 1440
}

// 走這麼久，多半是當地巴士沒收錄在班次資料裡（如京都市巴士）
const LONG_WALK_MIN = 25

function RouteOptionCard({
  opt,
  selected,
  busy,
  onPreview,
  onPick,
}: {
  opt: RouteOption
  selected: boolean
  busy: boolean
  onPreview: () => void
  onPick: () => void
}) {
  const km = (opt.distance_m / 1000).toFixed(1)
  return (
    <div
      className={`rounded-lg border bg-surface p-3 shadow-1 ${selected ? 'border-primary' : 'border-line'}`}
    >
      <button type="button" onClick={onPreview} className="w-full text-left">
        <div className="flex flex-wrap items-center justify-between gap-x-3">
          <span className="num text-lg font-extrabold text-primary-deep">
            {opt.clock ? `${opt.clock.depart}–${opt.clock.arrive}` : formatDurationZh(opt.duration_min)}
          </span>
          <span className="num text-sm font-bold text-ink-3">
            {opt.clock ? formatDurationZh(clockSpan(opt.clock)) : `${km} 公里`}
            {opt.cost_text ? ` · ${opt.cost_text}` : ''}
            {opt.transfers > 0 ? ` · 轉乘 ${opt.transfers} 次` : ''}
          </span>
        </div>
        {/* 步行、開車的步驟只是一個個轉彎，列出來沒有資訊 */}
        {opt.steps.some((s) => s.mode === 'transit') && (
          <div className={`mt-[6px] text-sm leading-[1.5] text-ink-2 ${selected ? '' : 'truncate'}`}>
            {opt.steps.map(stepLabel).join(' → ')}
          </div>
        )}
        {(opt.walk_min ?? 0) >= LONG_WALK_MIN && (
          <div className="mt-[6px] rounded-md bg-warn-soft px-3 py-2 text-sm leading-[1.5] text-warn-ink">
            要走 {formatDurationZh(opt.walk_min)}，可能有巴士沒收錄，建議對照 Google 地圖
          </div>
        )}
      </button>
      {selected && (
        <button
          type="button"
          disabled={busy}
          onClick={onPick}
          className="mt-2 flex w-full items-center justify-center gap-1 rounded-md bg-primary py-[9px] text-sm font-bold text-white active:scale-95 disabled:bg-off disabled:text-off-ink disabled:shadow-none"
        >
          <Icon name="check" size={15} /> 選這條路線
        </button>
      )}
    </div>
  )
}
