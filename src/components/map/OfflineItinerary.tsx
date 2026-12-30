import { Fragment, useLayoutEffect, useMemo, useRef, useState } from 'react'
import DayTabs from './DayTabs'
import TripHeader from '../TripHeader'
import type { AreaCandidate, Day, Item, Transport, TripWithMembers } from '../../lib/types'
import { displayName } from '../../lib/itinerary'
import { computeDaySchedule, transitEnds } from '../../lib/schedule'
import { tzForCoords } from '../../lib/time'
import Icon from '../Icon'
import { formatSyncTime } from '../../lib/date'
import PlaceCard from './cards/PlaceCard'
import AreaCard from './cards/AreaCard'
import TransitRow from './TransitRow'
import { flightDepartMin } from './transitMeta'
import { TransitTimeline } from './detail/TransitDetail'

interface OfflineItineraryProps {
  trip: TripWithMembers | null
  days: Day[]
  items: Item[]
  candidates: AreaCandidate[]
  transports: Transport[]
  // 選取日由 MapTab 持有，線上/離線共用同一份，切換連線狀態不重選
  currentDayId: string | null
  onSelectDay: (dayId: string) => void
  // 瀏覽器說在線、但讀不到資料時改用的快照時間；null＝真的離線
  snapshotAt: string | null
  onRetry?: () => void
  // 當天警示由 MapTab 算好傳入，和線上同一份
  warningsByItem: Map<string, string[]>
  warningCount: number
}

// 唯讀，互動回呼全給 no-op（離線不寫資料、不開即時地圖/路線）
const noop = () => {}

// 離線唯讀行程（階段 7）：MapTab 偵測無網路時改顯此元件。
// 只呈現「行程文字＋交通」——地圖、搜尋、即時路線仍需網路（使用者已接受取捨）。
// 直接複用展示型卡片（PlaceCard/AreaCard/TransitRow，本身不含 DnD hook），故不包 DndContext。
export default function OfflineItinerary({
  trip,
  days,
  items,
  candidates,
  transports,
  currentDayId,
  onSelectDay,
  snapshotAt,
  onRetry,
  warningsByItem,
  warningCount,
}: OfflineItineraryProps) {
  const [openTransitId, setOpenTransitId] = useState<string | null>(null)
  const candidatesByItem = useMemo(() => {
    const m = new Map<string, AreaCandidate[]>()
    for (const c of candidates) {
      const arr = m.get(c.item_id) ?? []
      arr.push(c)
      m.set(c.item_id, arr)
    }
    return m
  }, [candidates])

  const transportByPair = useMemo(() => {
    const m = new Map<string, Transport>()
    for (const t of transports) m.set(`${t.from_item_id}|${t.to_item_id}`, t)
    return m
  }, [transports])

  const currentDay = days.find((d) => d.id === currentDayId) ?? null
  // 換天從第一站看起（同 DaySidebar）
  const listRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0
  }, [currentDayId])
  const dayItems = useMemo(
    () =>
      items
        .filter((i) => i.status === 'scheduled' && i.day_id === currentDayId)
        .sort((a, b) => a.order_index - b.order_index),
    [items, currentDayId],
  )
  const tripTz = useMemo(
    () => tzForCoords(trip?.dest_lat ?? null, trip?.dest_lng ?? null),
    [trip?.dest_lat, trip?.dest_lng],
  )
  const daySchedule = useMemo(
    () => computeDaySchedule(dayItems, transportByPair, currentDay?.date ?? null, tripTz),
    [dayItems, transportByPair, currentDay?.date, tripTz],
  )

  // 編號只算定點（依 order_index）；區域不給編號
  const points = dayItems.filter((i) => i.type === 'point')
  const numberOf = new Map(points.map((p, i) => [p.id, i + 1]))

  const hasCache = !!trip && days.length > 0

  return (
    <div className="flex h-full flex-col bg-bg">
      {/* 頂列與其他分頁共用（旅程名切換、頭像、最近改動；使用者 2026-12-17 選定方案丙），下面是頁名＋離線徽章 */}
      <div className="flex-none px-4 pt-2">
        <TripHeader variant="page" />
      </div>
      <div className="flex flex-none items-center justify-between px-4 pb-2">
        <h1 className="truncate text-2xl font-bold tracking-[-0.02em]">行程</h1>
        <span
          className="ml-2 inline-flex flex-none items-center gap-[6px] rounded-md border px-3 py-2 text-sm font-bold"
          style={{ color: 'var(--warn-ink)', background: 'var(--warn-soft)', borderColor: '#f3dcc0' }}
        >
          <Icon name="cloudoff" size={16} /> {onRetry ? '連不上' : '離線中'}
        </span>
      </div>

      {hasCache && (
        <>
          {/* 與線上共用同一個日期列（自動捲到選取日、回今天） */}
          <div className="flex-none px-4 pb-2">
            <DayTabs days={days} currentDayId={currentDayId} dragging={false} onSelect={onSelectDay} />
          </div>

          <div className="flex-none px-4 pb-[10px]">
            {onRetry ? (
              <div
                role="status"
                className="flex items-center gap-3 rounded-md bg-warn-soft px-3 py-2 text-sm font-bold text-warn-ink"
              >
                <span className="min-w-0 flex-1 leading-[1.5]">
                  網路連不上，先顯示{snapshotAt ? ` ${formatSyncTime(snapshotAt)} ` : '上次'}存下的行程（只能看）。連上後會自動更新
                </span>
                <button type="button" onClick={onRetry} className="min-h-[36px] flex-none underline underline-offset-2">
                  重試
                </button>
              </div>
            ) : (
              <span className="inline-flex items-center gap-[6px] rounded-sm bg-warn-soft px-[11px] py-[5px] text-sm font-bold text-warn-ink">
                <Icon name="cloudoff" size={13} /> 離線模式：以下為已快取行程（唯讀），地圖需網路
              </span>
            )}
            {warningCount > 0 && (
              <div className="mt-2 inline-flex items-center gap-1 rounded-sm bg-warn-soft px-[8px] py-[2px] text-xs font-bold text-warn-ink">
                <Icon name="warn" size={11} /> {warningCount} 個行程警示
              </div>
            )}
          </div>
        </>
      )}

      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-4 pb-8 [scrollbar-width:none]">
        {!hasCache ? (
          <div className="flex flex-col items-center gap-2 px-6 pt-16 text-center">
            <div className="ph mb-1 flex h-[110px] w-[150px] items-center justify-center rounded-xl">
              <span className="ph-label">離線</span>
            </div>
            <p className="max-w-[250px] text-sm leading-[1.55] text-ink-2">
              離線且尚無快取行程。請先連線開啟一次這趟旅程，行程就會自動存到本機供離線檢視。
            </p>
          </div>
        ) : dayItems.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 pt-12 text-center">
            <div className="ph mb-1 flex h-[110px] w-[150px] items-center justify-center rounded-xl">
              <span className="ph-label">這天還沒有行程</span>
            </div>
            <p className="max-w-[230px] text-sm leading-[1.55] text-ink-2">
              連線時加入的景點與交通會出現在這裡。
            </p>
          </div>
        ) : (
          // 唯讀：離線可以看、修改才停用。區域仍可展開看候選店家（勾選框唯讀）；
          // 有存轉乘步驟的大眾運輸可在原地展開。其餘交通列與卡片不傳點擊處理，改為不可點的樣式，而非整段 pointer-events-none
          // ——那樣連展開都被擋掉，鍵盤卻還能觸發，兩種操作結果不一致（Codex 2026-12-16）
          <div className="flex flex-col gap-2">
            {dayItems.map((it, idx) => {
              const next = dayItems[idx + 1]
              const hasCoord = (i: Item) => i.lat != null && i.lng != null
              const showTransit = !!next && hasCoord(it) && hasCoord(next)
              const transport = showTransit
                ? (transportByPair.get(`${it.id}|${next.id}`) ?? null)
                : null
              const hasSteps = transport?.mode === 'transit' && !!transport.steps?.length
              const expanded = hasSteps && openTransitId === transport.id
              const ends = transitEnds(daySchedule.get(it.id), next && daySchedule.get(next.id))
              return (
                <Fragment key={it.id}>
                  {it.type === 'area' ? (
                    <AreaCard
                      item={it}
                      candidates={candidatesByItem.get(it.id) ?? []}
                      selected={false}
                      onToggleCandidate={noop}
                      readOnly
                    />
                  ) : (
                    <PlaceCard
                      item={it}
                      n={numberOf.get(it.id) ?? 0}
                      selected={false}
                      eff={daySchedule.get(it.id)}
                      warnings={warningsByItem.get(it.id)}
                      allWarnings
                      flightDepart={flightDepartMin(transport)}
                    />
                  )}
                  {showTransit && (
                    <TransitRow
                      transport={transport}
                      departMin={daySchedule.get(it.id)?.departure ?? null}
                      ride={daySchedule.get(it.id)?.ride}
                      latestDeparture={daySchedule.get(it.id)?.latestDeparture ?? null}
                      onClick={hasSteps ? () => setOpenTransitId(expanded ? null : transport.id) : undefined}
                      expanded={hasSteps ? expanded : undefined}
                    />
                  )}
                  {expanded && (
                    <div className="rounded-lg bg-surface p-4 shadow-1">
                      <TransitTimeline
                        transport={transport}
                        fromName={displayName(it)}
                        toName={displayName(next)}
                        departMin={ends.depart}
                        arriveMin={ends.arrive}
                        ride={daySchedule.get(it.id)?.ride ?? null}
                        offline
                      />
                    </div>
                  )}
                </Fragment>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
