import { Fragment, useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react'
import EmptyState from '../ui/EmptyState'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import type { AreaCandidate, Day, Item, Transport } from '../../lib/types'
import type { EffTime } from '../../lib/schedule'
import { formatDateParen } from '../../lib/date'
import Icon from '../Icon'
import PlaceCard from './cards/PlaceCard'
import AreaCard from './cards/AreaCard'
import SortableCard from './SortableCard'
import TransitRow from './TransitRow'
import { flightDepartMin } from './transitMeta'

export type PanelSnap = 'closed' | 'half' | 'full'

// 一半：固定 150px 在平板把地圖壓成一條、在手機也只露出頂列下方一小塊（Codex 2026-12-17 晚間覆核）。
// 拉到最高：停在日期列下方，仍可換天
const TOPS = { half: '50%', full: 'calc(env(safe-area-inset-top) + 124px)' }

interface DaySidebarProps {
  day: Day | null
  items: Item[] // 當天 scheduled，已依 order_index 排序
  candidatesByItem: Map<string, AreaCandidate[]>
  transportByPair: Map<string, Transport> // key `${fromId}|${toId}`
  selectedItemId: string | null
  showRoute: boolean
  onToggleRoute: () => void
  snap: PanelSnap // 手機用；寬螢幕忽略
  onSnap: (snap: PanelSnap) => void
  onSelectItem: (item: Item) => void
  onSelectTransport: (from: Item, to: Item, transport: Transport | null) => void
  onToggleCandidate: (candidate: AreaCandidate) => void
  onAddItem?: () => void
  onOpenBookmarks?: () => void
  bookmarkCount?: number
  schedule?: Map<string, EffTime> // 有效時間（抵達/離開顯示用）
  warningsByItem?: Map<string, string[]> // 各項目時間警告
  warningCount?: number // 當天警告總數
  wide?: boolean // 寬螢幕：當作右側固定欄（非底部抽屜）
}

// 當日行程側欄（畫面 2）：底部升起的圓角面板，列出定點/區域卡（混排），底部「＋ 加項目」。
// 拖拉排序於 Phase F 加上；此處先是靜態清單骨架。
export default function DaySidebar({
  day,
  items,
  candidatesByItem,
  transportByPair,
  selectedItemId,
  showRoute,
  onToggleRoute,
  snap,
  onSnap,
  onSelectItem,
  onSelectTransport,
  onToggleCandidate,
  onAddItem,
  onOpenBookmarks,
  bookmarkCount = 0,
  schedule,
  warningsByItem,
  warningCount = 0,
  wide = false,
}: DaySidebarProps) {
  // 編號只算定點（依 order_index）；區域不給編號
  const points = items.filter((i) => i.type === 'point')
  const numberOf = new Map(points.map((p, i) => [p.id, i + 1]))

  const rootRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  // 換天從第一站看起，不留在上一天捲到的位置；指定要看某一站（書籤「查看 Day N」）就捲到那一站
  useLayoutEffect(() => {
    const list = listRef.current
    if (!list) return
    list.scrollTop = 0
    const card = selectedItemId && list.querySelector(`[data-item="${selectedItemId}"]`)
    if (!card) return
    const box = list.getBoundingClientRect()
    const at = card.getBoundingClientRect()
    if (at.bottom > box.bottom) list.scrollTop = at.top - box.top - 12
    // 只看換天：點卡片選取時清單不該跳動
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day?.id])

  // 拖曳標題列改變高度。拖動中直接改樣式，不逐格重畫整串行程卡
  const drag = useRef<{ y: number; top: number; lastY: number; lastT: number; v: number; moved: boolean } | null>(null)
  const dragged = useRef(false) // 拖完放開時滑鼠還會補一個 click，不能當成點橫條
  const current = snap === 'full' ? 'full' : 'half'

  function onDragStart(e: ReactPointerEvent<HTMLDivElement>) {
    const root = rootRef.current
    if (wide || !root || !e.isPrimary || (e.target as Element).closest('button:not([data-grip])')) return
    dragged.current = false
    // 接管在按下的那個元素上（不是標題列）：滑鼠快拉離開橫條仍收得到移動，單純點橫條的 click 也還在
    ;(e.target as Element).setPointerCapture(e.pointerId)
    drag.current = { y: e.clientY, top: root.offsetTop, lastY: e.clientY, lastT: e.timeStamp, v: 0, moved: false }
  }
  function onDragMove(e: ReactPointerEvent<HTMLDivElement>) {
    const d = drag.current
    const root = rootRef.current
    if (!d || !root) return
    const dy = e.clientY - d.y
    if (!d.moved && Math.abs(dy) < 6) return
    d.moved = true
    d.v = (e.clientY - d.lastY) / Math.max(1, e.timeStamp - d.lastT)
    d.lastY = e.clientY
    d.lastT = e.timeStamp
    root.style.transition = 'none'
    root.style.top = `${Math.max(60, d.top + dy)}px`
  }
  function onDragEnd() {
    const d = drag.current
    const root = rootRef.current
    drag.current = null
    if (!d?.moved || !root) return
    dragged.current = true
    const height = root.parentElement?.clientHeight ?? 0
    const top = root.offsetTop
    // 甩一下就往那個方向走一段；慢慢放則停在最近的一段
    let next: PanelSnap
    if (d.v < -0.4) next = 'full'
    else if (d.v > 0.4) next = current === 'full' && top < height * 0.6 ? 'half' : 'closed'
    else if (top < height * 0.32) next = 'full'
    else next = top > height * 0.68 ? 'closed' : 'half'
    root.style.transition = ''
    // 停回原本那段時 state 沒變、React 不會改寫樣式，要自己放回去
    root.style.top = next === 'closed' ? TOPS.half : TOPS[next]
    if (next !== snap) onSnap(next)
  }

  return (
    <div
      ref={rootRef}
      data-day-drawer={wide ? undefined : ''}
      className={
        wide
          ? 'relative z-10 flex h-full w-[min(360px,50%)] flex-none lg:w-[400px] flex-col border-l border-line bg-bg'
          : 'absolute inset-x-0 bottom-0 z-20 flex flex-col rounded-t-xl bg-bg transition-[top] duration-200 animate-slideup'
      }
      style={wide ? undefined : { top: TOPS[current], boxShadow: '0 -10px 40px rgba(40,28,90,.2)' }}
    >
      <div
        onPointerDown={onDragStart}
        onPointerMove={onDragMove}
        onPointerUp={onDragEnd}
        onPointerCancel={onDragEnd}
        className={`flex-none ${wide ? '' : 'touch-none select-none'}`}
      >
        {!wide && (
          // 不會拖曳或用鍵盤時，按橫條也能切換高度
          <button
            type="button"
            data-grip
            onClick={() => {
              if (!dragged.current) onSnap(current === 'full' ? 'half' : 'full')
              dragged.current = false
            }}
            aria-label={current === 'full' ? '縮小行程面板' : '放大行程面板'}
            className="mx-auto flex h-[18px] w-[90px] items-center justify-center"
          >
            <span className="h-[5px] w-[42px] rounded-full bg-line-strong" />
          </button>
        )}

        <div className="flex items-center justify-between px-[18px] pb-3 pt-1">
          <div className="min-w-0">
            <div className="text-lg font-extrabold">
              {day ? `${formatDateParen(day.date)}・Day ${day.day_index}` : '行程'}
            </div>
            {/* 摘要與警示上下分行：同一行在 360px 寬會和右側三顆鍵搶寬而斷字 */}
            <div className="flex flex-col items-start gap-1 text-sm font-semibold text-ink-3">
              {/* 區域另計：只放區域的一天不可顯示成「0 個地點」 */}
              <span className="whitespace-nowrap">
                {items.length > 0
                  ? [
                      points.length > 0 ? `${points.length} 個地點` : null,
                      items.some((i) => i.type === 'area')
                        ? `${items.filter((i) => i.type === 'area').length} 個區域`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ') || `${items.length} 個項目`
                  : '尚無安排'}
              </span>
              {warningCount > 0 && (
                <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-sm bg-warn-soft px-[8px] py-[2px] text-xs font-bold text-warn-ink">
                  <Icon name="warn" size={11} /> {warningCount} 個行程警示
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-[6px]">
            {onOpenBookmarks && (
              <button
                type="button"
                onClick={onOpenBookmarks}
                title="書籤"
                aria-label={bookmarkCount > 0 ? `書籤，共 ${bookmarkCount} 個地點` : '書籤'}
                className="relative flex h-10 w-10 items-center justify-center rounded-md border border-line bg-surface text-pink-deep shadow-1 active:scale-95"
              >
                {/* 實心：與收合時的書籤鈕同款（使用者 2026-12-16 選定） */}
                <Icon name="bookmark" size={18} fill />
                {bookmarkCount > 0 && (
                  <span
                    aria-hidden="true"
                    className="num absolute -right-[5px] -top-[5px] flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-pink px-1 text-xs font-extrabold text-ink"
                  >
                    {bookmarkCount}
                  </span>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onToggleRoute}
              title="路線"
              aria-pressed={showRoute}
              className="flex h-10 w-10 items-center justify-center rounded-md border active:scale-95"
              style={{
                color: showRoute ? 'var(--primary-deep)' : 'var(--ink-3)',
                background: showRoute ? 'var(--primary-soft)' : 'transparent',
                borderColor: showRoute ? 'var(--primary-soft)' : 'var(--line)',
              }}
            >
              <Icon name="route" size={18} />
            </button>
            {!wide && (
              <button
                type="button"
                onClick={() => onSnap('closed')}
                title="收合"
                className="flex h-10 w-10 items-center justify-center rounded-md border border-line bg-surface text-ink-2 shadow-1 active:scale-95"
              >
                <Icon name="chevD" size={18} />
              </button>
            )}
          </div>
        </div>

      </div>
      <div ref={listRef} className={`flex-1 overflow-y-auto px-4 [scrollbar-width:none] ${wide ? 'pb-8' : 'pb-28'}`}>
        {items.length === 0 ? (
          <EmptyState
            icon="map"
            title="這天還沒有行程"
            hint="搜尋地點、從書籤排入，或圈選區域放候選店家。"
            action={onAddItem ? { label: '加項目', icon: 'plus', onClick: onAddItem } : undefined}
            className="pt-12"
          />
        ) : (
          <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
            <div className="flex flex-col gap-2">
              {items.map((it, idx) => {
                // 相鄰下一項：兩端都有座標才在中間插交通列（對應 transports 的 from→to）
                const next = items[idx + 1]
                const hasCoord = (i: Item) => i.lat != null && i.lng != null
                const showTransit = !!next && hasCoord(it) && hasCoord(next)
                const transport = showTransit
                  ? (transportByPair.get(`${it.id}|${next.id}`) ?? null)
                  : null
                return (
                  <Fragment key={it.id}>
                    <SortableCard id={it.id} label={it.name} onOpen={() => onSelectItem(it)}>
                      {it.type === 'area' ? (
                        <AreaCard
                          item={it}
                          candidates={candidatesByItem.get(it.id) ?? []}
                          selected={selectedItemId === it.id}
                          onSelect={() => onSelectItem(it)}
                          onToggleCandidate={onToggleCandidate}
                        />
                      ) : (
                        <PlaceCard
                          item={it}
                          n={numberOf.get(it.id) ?? 0}
                          selected={selectedItemId === it.id}
                          eff={schedule?.get(it.id)}
                          warnings={warningsByItem?.get(it.id)}
                          flightDepart={flightDepartMin(transport)}
                          onSelect={() => onSelectItem(it)}
                        />
                      )}
                    </SortableCard>
                    {showTransit && (
                      <TransitRow
                        transport={transport}
                        departMin={schedule?.get(it.id)?.departure ?? null}
                        ride={schedule?.get(it.id)?.ride}
                        latestDeparture={schedule?.get(it.id)?.latestDeparture ?? null}
                        onClick={() => onSelectTransport(it, next, transport)}
                      />
                    )}
                  </Fragment>
                )
              })}
            </div>
          </SortableContext>
        )}

        {/* 空白日上面的空狀態已有「加項目」，不再重複一顆（Codex 2026-12-17） */}
        {onAddItem && items.length > 0 && (
          <button
            type="button"
            onClick={onAddItem}
            className="mt-[14px] flex w-full items-center justify-center gap-2 rounded-md bg-primary-soft py-[15px] font-bold text-primary-deep active:scale-[0.99]"
            style={{ border: '1.5px dashed var(--primary)' }}
          >
            <Icon name="plus" size={18} /> 加項目
          </button>
        )}
      </div>
    </div>
  )
}
