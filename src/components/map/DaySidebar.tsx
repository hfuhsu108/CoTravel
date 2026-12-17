import { Fragment } from 'react'
import EmptyState from '../ui/EmptyState'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import type { AreaCandidate, Day, Item, Transport } from '../../lib/types'
import type { EffTime } from '../../lib/schedule'
import { formatDayLabel } from '../../lib/date'
import Icon from '../Icon'
import PlaceCard from './cards/PlaceCard'
import AreaCard from './cards/AreaCard'
import SortableCard from './SortableCard'
import TransitRow from './TransitRow'

interface DaySidebarProps {
  day: Day | null
  items: Item[] // 當天 scheduled，已依 order_index 排序
  candidatesByItem: Map<string, AreaCandidate[]>
  transportByPair: Map<string, Transport> // key `${fromId}|${toId}`
  selectedItemId: string | null
  showRoute: boolean
  onToggleRoute: () => void
  onCollapse: () => void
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
  onCollapse,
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

  return (
    <div
      className={
        wide
          ? 'relative z-10 flex h-full w-[400px] flex-none flex-col border-l border-line bg-bg'
          : // 直立平板畫面高，固定 150px 會把地圖壓到只剩一條；改從半高開始（Codex 2026-12-17）
            'absolute inset-x-0 bottom-0 top-[150px] z-20 flex flex-col rounded-t-[26px] bg-bg animate-slideup md:top-1/2'
      }
      style={wide ? undefined : { boxShadow: '0 -10px 40px rgba(40,28,90,.2)' }}
    >
      {!wide && (
        <div className="mx-auto mb-1 mt-[6px] h-[5px] w-[42px] flex-none rounded-full bg-line-strong" />
      )}

      <div className="flex items-center justify-between px-[18px] pb-3 pt-1">
        <div className="min-w-0">
          <div className="text-[17px] font-extrabold">
            {day ? `${formatDayLabel(day.date)}・Day ${day.day_index}` : '行程'}
          </div>
          {/* 摘要與警示上下分行：同一行在 360px 寬會和右側三顆鍵搶寬而斷字 */}
          <div className="flex flex-col items-start gap-1 text-[12.5px] font-semibold text-ink-3">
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
              <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-warn-soft px-[8px] py-[2px] text-[11px] font-bold text-warn-ink">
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
              className="relative flex h-10 w-10 items-center justify-center rounded-[13px] border border-line bg-surface text-pink-deep shadow-1 active:scale-95"
            >
              {/* 實心：與收合時的書籤鈕同款（使用者 2026-12-16 選定） */}
              <Icon name="bookmark" size={18} fill />
              {bookmarkCount > 0 && (
                <span
                  aria-hidden="true"
                  className="num absolute -right-[5px] -top-[5px] flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-pink px-1 text-[10px] font-extrabold text-ink"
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
            className="flex h-10 w-10 items-center justify-center rounded-[13px] border active:scale-95"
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
              onClick={onCollapse}
              title="收合"
              className="flex h-10 w-10 items-center justify-center rounded-[13px] border border-line bg-surface text-ink-2 shadow-1 active:scale-95"
            >
              <Icon name="chevD" size={18} />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 pb-28 [scrollbar-width:none]">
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
                          onSelect={() => onSelectItem(it)}
                        />
                      )}
                    </SortableCard>
                    {showTransit && (
                      <TransitRow
                        transport={transport}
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
            className="mt-[14px] flex w-full items-center justify-center gap-2 rounded-[14px] bg-primary-soft py-[15px] font-bold text-primary-deep active:scale-[0.99]"
            style={{ border: '1.5px dashed var(--primary)' }}
          >
            <Icon name="plus" size={18} /> 加項目
          </button>
        )}
      </div>
    </div>
  )
}
