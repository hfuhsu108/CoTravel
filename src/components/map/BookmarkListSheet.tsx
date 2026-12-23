import { useEffect, useMemo, useRef, useState } from 'react'
import type { Day, Item } from '../../lib/types'
import { displayName } from '../../lib/itinerary'
import Sheet, { SheetCloseButton } from '../ui/Sheet'
import Icon from '../Icon'
import PlacePhoto from './PlacePhoto'
import EmptyState from '../ui/EmptyState'
import CategoryBadge, { CategoryPlaceholder } from './CategoryBadge'
import DayChoiceGrid from './DayChoiceGrid'
import BookmarkActionSheet from './BookmarkActionSheet'
import { BADGE_ORDER, badgeKeyOf, badgeOf, type BadgeKey } from '../../lib/placeCategory'
import { tagLabel } from '../../lib/bookmarkLists'
import {
  filterActive,
  groupDayText,
  groupMatches,
  type BookmarkFilter,
  type PlaceGroup,
} from '../../lib/bookmarkPlaces'

interface BookmarkListSheetProps {
  groups: PlaceGroup[] // 以景點為單位（同一景點排在多天只算一個；使用者 2026-12-17 選定）
  days: Day[]
  knownTags: string[] // 全趟用過的標籤（供快速選用）
  candidateCountOf: (itemId: string) => number // 區域的候選數（刪除確認要說明會一起刪）
  // 篩選條件由地圖頁持有：關掉面板後仍套在地圖標記上（使用者 2026-12-17 選定「篩選留在地圖上」）
  filter: BookmarkFilter
  onFilterChange: (f: BookmarkFilter) => void
  onShowOnMap: () => void
  onClose: () => void
  onAddBookmark: () => void
  onOpenDetail: (item: Item) => void
  onViewDay: (item: Item) => void // 關列表、切到那天並選取
  onScheduleToDay: (group: PlaceGroup, dayId: string) => Promise<void>
  // 刪除景點（只會收到沒有任何一天排著的景點）。復原提示由地圖頁顯示，關掉列表也還在
  onRemove: (group: PlaceGroup) => Promise<void>
  onUpdateTags: (group: PlaceGroup, tags: string[]) => Promise<void>
  viewingDayId?: string | null // 地圖頁正在看的那天：選日時加外框
  suspended?: boolean // 上面開著地點詳情：暫時隱形、讓底部導覽可直接點，返回時原樣回來
  undoShown?: boolean // 地圖頁正顯示復原提示：列表底部留空，最後一張卡不被擋住
}

// 書籤列表：搜尋框（常駐，使用者 2026-12-17 選定甲）＋兩列固定篩選（類型、#標籤，可疊加），下方一個景點一張卡。
// 刪除收進「⋯」動作面板、二段確認、刪後可復原（選定乙），不再和「排入行程」同時常駐在卡上。
export default function BookmarkListSheet({
  groups,
  days,
  knownTags,
  candidateCountOf,
  filter,
  onFilterChange,
  onShowOnMap,
  onClose,
  onAddBookmark,
  onOpenDetail,
  onViewDay,
  onScheduleToDay,
  onRemove,
  onUpdateTags,
  viewingDayId,
  suspended = false,
  undoShown = false,
}: BookmarkListSheetProps) {
  const { q, cat: catFilter, tag: groupFilter } = filter
  const setCat = (cat: BadgeKey | null) => onFilterChange({ ...filter, cat })
  const setTag = (tag: string | null) => onFilterChange({ ...filter, tag })

  // 兩列篩選鍵都由「全部景點」產生，不隨另一個條件變動，按鍵位置才不會跳
  const catCounts = useMemo(() => {
    const m = new Map<BadgeKey, number>()
    for (const g of groups) {
      const k = badgeKeyOf(g.rep)
      m.set(k, (m.get(k) ?? 0) + 1)
    }
    return BADGE_ORDER.filter((k) => m.has(k)).map((k) => ({ k, n: m.get(k) as number }))
  }, [groups])
  const tagCounts = useMemo(() => {
    const tagSet = new Set<string>()
    for (const g of groups) for (const t of g.tags) tagSet.add(t)
    const keys = [...tagSet].sort((a, b) => a.localeCompare(b))
    return keys.map((key) => ({ key, n: groups.filter((g) => g.tags.includes(key)).length }))
  }, [groups])

  // 只有選中的條件「整個不存在了」（例如刪掉最後一筆）才退回全部；兩條件沒交集時保留，改顯示提示
  useEffect(() => {
    if (catFilter !== null && !catCounts.some((x) => x.k === catFilter)) setCat(null)
  }, [catCounts, catFilter])
  useEffect(() => {
    if (groupFilter !== null && !tagCounts.some((g) => g.key === groupFilter)) setTag(null)
  }, [tagCounts, groupFilter])

  const active = filterActive(filter)
  const shown = useMemo(() => groups.filter((g) => groupMatches(g, filter)), [groups, filter])

  const [actionKey, setActionKey] = useState<string | null>(null)
  const actionGroup = groups.find((g) => g.key === actionKey) ?? null

  async function handleRemove(g: PlaceGroup) {
    await onRemove(g)
    setActionKey(null)
  }

  // 兩列篩選鍵共用同一組尺寸（固定高度、內距、字級、1px 框），只換顏色：
  // 原本兩列各自一套（29.3 vs 30.8px 高、12 vs 12.5px 字），上下對不齊（使用者 2026-12-16 指出）。
  // 框線一律 1px，沒有框的狀態用透明框，選取前後高度才不會差一條線
  const chipBase =
    'tap flex h-8 flex-none items-center gap-1 whitespace-nowrap rounded-sm border px-3 text-sm font-bold active:scale-95'

  // 兩列選中都是淡紫加框、未選白底細框（2026-12-22 全站規則：實心紫只給主要按鈕）；
  // 標籤有 #、類型有圖示，不靠顏色也分得出是兩組
  const chipClass = (selected: boolean) =>
    `${chipBase} ${selected ? 'border-primary-deep bg-primary-soft text-primary-deep' : 'border-line-strong bg-surface text-ink-2'}`

  const noMatchText = q.trim()
    ? `沒有符合「${q.trim()}」的書籤`
    : catFilter !== null && groupFilter !== null
      ? `${tagLabel(groupFilter)} 裡沒有${badgeOf(catFilter).label}`
      : '沒有符合的地點'

  return (
    <>
      {/* 固定高度：篩選結果多寡不再讓面板伸縮、讓篩選鍵上下跳動 */}
      <Sheet onClose={onClose} className="h-[88%]" suspended={suspended}>
        <div className="relative flex min-h-0 flex-1 flex-col px-[22px] pb-[28px] pt-1">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-xl font-bold">
              書籤 <span className="num text-ink-3">{groups.length}</span>
            </h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onAddBookmark}
                className="tap inline-flex items-center gap-1 rounded-md bg-pink-soft px-[14px] py-2 text-sm font-bold text-pink-deep active:scale-95"
              >
                <Icon name="plus" size={15} /> 新增書籤
              </button>
              <SheetCloseButton onClick={onClose} />
            </div>
          </div>

          {groups.length > 0 && (
            <>
              <label className="mb-2 flex h-10 flex-none items-center gap-2 rounded-md border border-line-strong bg-surface-2 px-3 text-ink-3 focus-within:border-primary focus-within:bg-white">
                <Icon name="search" size={15} />
                <input
                  type="search"
                  value={q}
                  onChange={(e) => onFilterChange({ ...filter, q: e.target.value })}
                  placeholder="搜尋名稱、#標籤、備註"
                  aria-label="搜尋書籤"
                  className="min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-ink-3 [&::-webkit-search-cancel-button]:hidden"
                />
                {q && (
                  <button
                    type="button"
                    onClick={() => onFilterChange({ ...filter, q: '' })}
                    aria-label="清除搜尋"
                    className="tap -mr-2 flex h-9 w-9 items-center justify-center text-ink-3"
                  >
                    <Icon name="x" size={15} />
                  </button>
                )}
              </label>

              <div
                role="group"
                aria-label="依類型篩選"
                className="-mt-1 mb-1 flex flex-none gap-2 overflow-x-auto py-1 [scrollbar-width:none]"
              >
                <button
                  type="button"
                  onClick={() => setCat(null)}
                  aria-pressed={catFilter === null}
                  className={chipClass(catFilter === null)}
                >
                  所有類型
                </button>
                {catCounts.map(({ k, n }) => {
                  const { icon, label } = badgeOf(k)
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setCat(catFilter === k ? null : k)}
                      aria-pressed={catFilter === k}
                      className={chipClass(catFilter === k)}
                    >
                      <Icon name={icon} size={12} />
                      {label} <span className="num">{n}</span>
                    </button>
                  )
                })}
              </div>

              <div
                role="group"
                aria-label="依標籤篩選"
                className="-mt-1 mb-1 flex flex-none gap-2 overflow-x-auto py-1 [scrollbar-width:none]"
              >
                <button
                  type="button"
                  onClick={() => setTag(null)}
                  aria-pressed={groupFilter === null}
                  className={chipClass(groupFilter === null)}
                >
                  所有標籤
                </button>
                {tagCounts.map(({ key, n }) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setTag(groupFilter === key ? null : key)}
                    aria-pressed={groupFilter === key}
                    className={chipClass(groupFilter === key)}
                  >
                    {tagLabel(key)} <span className="num">{n}</span>
                  </button>
                ))}
              </div>

              {/* 篩選中：結果數＋把條件帶到地圖上看（地圖只留符合的點，見 MapTab） */}
              {active && (
                <div className="mb-2 flex flex-none items-center justify-between gap-2">
                  <span role="status" className="text-sm font-bold text-ink-3">
                    找到 <span className="num">{shown.length}</span> 個
                  </span>
                  {shown.length > 0 && (
                    <button
                      type="button"
                      onClick={onShowOnMap}
                      className="tap inline-flex min-h-[32px] items-center gap-1 rounded-md bg-primary-soft px-3 text-sm font-bold text-primary-deep active:scale-95"
                    >
                      <Icon name="map" size={12} /> 在地圖上看
                    </button>
                  )}
                </div>
              )}
            </>
          )}

          <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:none]">
            {groups.length === 0 ? (
              <EmptyState
                icon="bookmark"
                title="還沒有書籤"
                hint="想去但還沒排進哪天的地方，都先收在這裡。"
                action={{ label: '新增書籤', icon: 'plus', onClick: onAddBookmark }}
              />
            ) : shown.length === 0 ? (
              <div className="flex flex-col items-center gap-3 px-5 py-10 text-center">
                <p className="text-base font-bold text-ink-2">{noMatchText}</p>
                <div className="flex gap-2">
                  {q.trim() && (
                    <button
                      type="button"
                      onClick={() => onFilterChange({ ...filter, q: '' })}
                      className="min-h-[40px] rounded-md bg-line px-3 text-sm font-bold text-ink-2 active:scale-95"
                    >
                      清除搜尋
                    </button>
                  )}
                  {groupFilter !== null && (
                    <button
                      type="button"
                      onClick={() => setTag(null)}
                      className="min-h-[40px] rounded-md bg-line px-3 text-sm font-bold text-ink-2 active:scale-95"
                    >
                      清除標籤
                    </button>
                  )}
                  {catFilter !== null && (
                    <button
                      type="button"
                      onClick={() => setCat(null)}
                      className="min-h-[40px] rounded-md bg-line px-3 text-sm font-bold text-ink-2 active:scale-95"
                    >
                      清除類型
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className={`flex flex-col gap-[10px] ${undoShown ? 'pb-20' : 'pb-2'}`}>
                {shown.map((g) => (
                  <BookmarkRow
                    key={g.key}
                    group={g}
                    days={days}
                    onOpenDetail={onOpenDetail}
                    onMore={() => setActionKey(g.key)}
                    onScheduleToDay={onScheduleToDay}
                    viewingDayId={viewingDayId}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </Sheet>

      {actionGroup && (
        <BookmarkActionSheet
          group={actionGroup}
          days={days}
          knownTags={knownTags}
          candidateCount={actionGroup.items.reduce((n, i) => n + candidateCountOf(i.id), 0)}
          onClose={() => setActionKey(null)}
          onOpenDetail={(item) => {
            setActionKey(null)
            onOpenDetail(item)
          }}
          onViewDay={(item) => {
            setActionKey(null)
            onViewDay(item)
          }}
          onRemove={() => handleRemove(actionGroup)}
          onUpdateTags={(tags) => onUpdateTags(actionGroup, tags)}
        />
      )}
    </>
  )
}

function BookmarkRow({
  group,
  days,
  onOpenDetail,
  onMore,
  onScheduleToDay,
  viewingDayId,
}: {
  group: PlaceGroup
  days: Day[]
  onOpenDetail: (item: Item) => void
  onMore: () => void
  onScheduleToDay: (group: PlaceGroup, dayId: string) => Promise<void>
  viewingDayId?: string | null
}) {
  const item = group.rep
  const [dayOpen, setDayOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const nameRef = useRef<HTMLButtonElement>(null)

  const dayText = groupDayText(group, days)
  const scheduled = dayText != null
  const scheduledCounts = useMemo(() => {
    const m = new Map<string, number>()
    for (const it of group.scheduled) if (it.day_id) m.set(it.day_id, (m.get(it.day_id) ?? 0) + 1)
    return m
  }, [group.scheduled])

  async function run(fn: () => Promise<void>) {
    setBusy(true)
    try {
      await fn()
    } catch {
      // 失敗已由 MapTab 錯誤浮層顯示；這裡吞掉避免 unhandled rejection
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rounded-lg border border-line bg-surface p-[10px]">
      <div className="flex items-center gap-[11px]">
        {/* 縮圖只給滑鼠／觸控點；鍵盤與報讀走旁邊的名稱鈕，免得同一個入口出現兩次（沒照片時還是空名按鈕）。
            點下時焦點會落在縮圖上，詳情關閉後會還給這顆無名按鈕——先把焦點交給名稱鈕再開，返回點就一致 */}
        <button
          type="button"
          onClick={() => {
            nameRef.current?.focus({ preventScroll: true })
            onOpenDetail(item)
          }}
          tabIndex={-1}
          aria-hidden="true"
          className="relative flex-none active:opacity-80"
        >
          <PlacePhoto
            item={item}
            alt={displayName(item)}
            className="h-[52px] w-[52px] rounded-md object-cover"
            fallback={<CategoryPlaceholder item={item} className="h-[52px] w-[52px] rounded-md" />}
            overlay={<CategoryBadge item={item} size={20} className="absolute -bottom-[4px] -right-[4px]" />}
          />
        </button>
        <div className="min-w-0 flex-1">
          <button
            ref={nameRef}
            type="button"
            onClick={() => onOpenDetail(item)}
            className="line-clamp-2 w-full break-words text-left [text-wrap:balance] text-base font-extrabold leading-[1.35] active:opacity-80"
          >
            {displayName(item)}
          </button>
          {/* 丁案（使用者 2026-12-16 選定）：日期晶片本身就是排日期的按鈕。
              標籤在卡上只顯示：常駐的 ✕ 容易誤刪、「＋標籤」又多佔一行，編輯改由「⋯ → 管理標籤」 */}
          <div className="mt-[6px] flex flex-wrap items-center gap-[6px]">
            <button
              type="button"
              disabled={busy}
              onClick={() => setDayOpen((o) => !o)}
              aria-expanded={dayOpen}
              aria-label={scheduled ? `已排入 ${dayText}，再排一天` : '排入行程'}
              className={`tap num inline-flex min-h-[32px] items-center gap-1 rounded-md px-[11px] text-sm font-bold active:scale-95 disabled:opacity-60 ${
                // 整列都是實心紫會蓋過店名；用框線表示還沒排，淡紫底表示已排
                scheduled
                  ? 'bg-primary-soft text-primary-deep'
                  : 'text-primary-deep ring-1 ring-inset ring-line-strong'
              }`}
            >
              <Icon name={scheduled ? 'calendar' : 'plus'} size={12} />
              {scheduled ? dayText : '排入行程'}
              <Icon name="chevD" size={10} />
            </button>
            {group.tags.map((t) => (
              <span
                key={t}
                className="inline-flex items-center rounded-sm bg-line px-[9px] py-[3px] text-xs font-bold text-ink-2"
              >
                {tagLabel(t)}
              </span>
            ))}
          </div>
        </div>
        {/* 刪除、查看當天都收進「⋯」：不再和「排入行程」同時常駐，避免誤觸（muse 建議，使用者 2026-12-17 選定乙） */}
        <button
          type="button"
          disabled={busy}
          onClick={onMore}
          aria-label={`更多：${displayName(item)}`}
          aria-haspopup="dialog"
          className="flex h-11 w-11 flex-none items-center justify-center rounded-md text-ink-2 active:bg-surface-2 disabled:opacity-50"
        >
          <Icon name="more" size={17} />
        </button>
      </div>

      {dayOpen && (
        <div className="mt-[10px] rounded-lg bg-surface-2 p-[10px]">
          {scheduled && (
            <p className="mb-2 text-xs text-ink-3">已排的那天會保留；點任一天都是再多排一次。</p>
          )}
          <DayChoiceGrid
            days={days}
            currentDayId={null}
            viewingDayId={viewingDayId}
            busy={busy}
            scheduledCounts={scheduledCounts}
            onPick={(id) =>
              void run(async () => {
                await onScheduleToDay(group, id)
                setDayOpen(false)
              })
            }
          />
        </div>
      )}
    </div>
  )
}

