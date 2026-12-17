import { useEffect, useMemo, useRef, useState } from 'react'
import type { Day, Item } from '../../lib/types'
import { displayName } from '../../lib/itinerary'
import Sheet, { SheetCloseButton } from '../ui/Sheet'
import Icon from '../Icon'
import PlacePhoto from './PlacePhoto'
import EmptyState from '../ui/EmptyState'
import CategoryBadge, { CategoryPlaceholder } from './CategoryBadge'
import DayChoiceGrid from './DayChoiceGrid'
import { BADGE_ORDER, badgeKeyOf, badgeOf, type BadgeKey } from '../../lib/placeCategory'
import { normalizeTag, tagLabel } from '../../lib/bookmarkLists'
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
  // 刪除景點（只會收到沒有任何一天排著的景點）；回傳復原函式，提示條按「復原」時呼叫
  onRemove: (group: PlaceGroup) => Promise<() => Promise<void>>
  onUpdateTags: (group: PlaceGroup, tags: string[]) => Promise<void>
  viewingDayId?: string | null // 地圖頁正在看的那天：選日時加外框
  suspended?: boolean // 上面開著地點詳情：暫時隱形、讓底部導覽可直接點，返回時原樣回來
}

// 復原提示停留時間（設計稿二乙：刪完 6 秒內可復原）
const UNDO_MS = 6000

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

  // 刪除後的復原提示；換篩選不清（復原的是資料，與篩選無關），關面板就隨元件消失
  const [undo, setUndo] = useState<{ name: string; run: () => Promise<void> } | null>(null)
  const [undoBusy, setUndoBusy] = useState(false)
  const undoTimer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(undoTimer.current), [])

  async function handleRemove(g: PlaceGroup) {
    const restore = await onRemove(g)
    setActionKey(null)
    window.clearTimeout(undoTimer.current)
    setUndo({ name: displayName(g.rep), run: restore })
    undoTimer.current = window.setTimeout(() => setUndo(null), UNDO_MS)
  }

  async function handleUndo() {
    if (!undo) return
    window.clearTimeout(undoTimer.current)
    setUndoBusy(true)
    try {
      await undo.run()
      setUndo(null)
    } catch {
      // 失敗已由地圖頁錯誤浮層顯示；保留提示讓使用者可以再按一次
    } finally {
      setUndoBusy(false)
    }
  }

  // 兩列篩選鍵共用同一組尺寸（固定高度、內距、字級、1px 框），只換顏色：
  // 原本兩列各自一套（29.3 vs 30.8px 高、12 vs 12.5px 字），上下對不齊（使用者 2026-12-16 指出）。
  // 框線一律 1px，沒有框的狀態用透明框，選取前後高度才不會差一條線
  const chipBase =
    'flex h-8 flex-none items-center gap-1 whitespace-nowrap rounded-full border px-3 text-[12.5px] font-bold active:scale-95'

  // 標籤：選中實心紫、未選淡紫
  const chipClass = (selected: boolean) =>
    `${chipBase} border-transparent ${selected ? 'bg-primary text-white' : 'bg-primary-soft text-primary-deep'}`

  // 類型篩選用中性色（白底細框），和標籤的紫色區分開，一看就知道是兩組不同的篩選
  const catChipClass = (selected: boolean) =>
    `${chipBase} ${selected ? 'border-transparent bg-ink-2 text-white' : 'border-line-strong bg-surface text-ink-2'}`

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
                className="inline-flex items-center gap-1 rounded-full bg-pink-soft px-[14px] py-2 text-[13px] font-bold text-pink-deep active:scale-95"
              >
                <Icon name="plus" size={15} /> 新增書籤
              </button>
              <SheetCloseButton onClick={onClose} />
            </div>
          </div>

          {groups.length > 0 && (
            <>
              <label className="mb-2 flex h-10 flex-none items-center gap-2 rounded-[12px] border border-line-strong bg-surface-2 px-3 text-ink-3 focus-within:border-primary focus-within:bg-white">
                <Icon name="search" size={15} />
                <input
                  type="search"
                  value={q}
                  onChange={(e) => onFilterChange({ ...filter, q: e.target.value })}
                  placeholder="搜尋名稱、#標籤、備註"
                  aria-label="搜尋書籤"
                  className="min-w-0 flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:text-ink-3 [&::-webkit-search-cancel-button]:hidden"
                />
                {q && (
                  <button
                    type="button"
                    onClick={() => onFilterChange({ ...filter, q: '' })}
                    aria-label="清除搜尋"
                    className="-mr-2 flex h-9 w-9 items-center justify-center text-ink-3"
                  >
                    <Icon name="x" size={15} />
                  </button>
                )}
              </label>

              <div
                role="group"
                aria-label="依類型篩選"
                className="mb-2 flex flex-none gap-2 overflow-x-auto [scrollbar-width:none]"
              >
                <button
                  type="button"
                  onClick={() => setCat(null)}
                  aria-pressed={catFilter === null}
                  className={catChipClass(catFilter === null)}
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
                      className={catChipClass(catFilter === k)}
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
                className="mb-2 flex flex-none gap-2 overflow-x-auto [scrollbar-width:none]"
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
                  <span role="status" className="text-[12.5px] font-bold text-ink-3">
                    找到 <span className="num">{shown.length}</span> 個
                  </span>
                  {shown.length > 0 && (
                    <button
                      type="button"
                      onClick={onShowOnMap}
                      className="inline-flex min-h-[32px] items-center gap-1 rounded-full bg-primary-soft px-3 text-[12.5px] font-bold text-primary-deep active:scale-95"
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
                <p className="text-[14px] font-bold text-ink-2">{noMatchText}</p>
                <div className="flex gap-2">
                  {q.trim() && (
                    <button
                      type="button"
                      onClick={() => onFilterChange({ ...filter, q: '' })}
                      className="rounded-[12px] bg-line px-3 py-[7px] text-[13px] font-bold text-ink-2 active:scale-95"
                    >
                      清除搜尋
                    </button>
                  )}
                  {groupFilter !== null && (
                    <button
                      type="button"
                      onClick={() => setTag(null)}
                      className="rounded-[12px] bg-line px-3 py-[7px] text-[13px] font-bold text-ink-2 active:scale-95"
                    >
                      清除標籤
                    </button>
                  )}
                  {catFilter !== null && (
                    <button
                      type="button"
                      onClick={() => setCat(null)}
                      className="rounded-[12px] bg-line px-3 py-[7px] text-[13px] font-bold text-ink-2 active:scale-95"
                    >
                      清除類型
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className={`flex flex-col gap-[10px] ${undo ? 'pb-20' : 'pb-2'}`}>
                {shown.map((g) => (
                  <BookmarkRow
                    key={g.key}
                    group={g}
                    days={days}
                    knownTags={knownTags}
                    onOpenDetail={onOpenDetail}
                    onMore={() => setActionKey(g.key)}
                    onScheduleToDay={onScheduleToDay}
                    onUpdateTags={onUpdateTags}
                    viewingDayId={viewingDayId}
                  />
                ))}
              </div>
            )}
          </div>

          {undo && (
            <div
              role="status"
              className="absolute inset-x-[14px] bottom-[18px] z-10 flex items-center gap-3 rounded-[14px] bg-[#2b2440] py-2 pl-4 pr-2 text-[13px] text-white shadow-3"
            >
              <Icon name="check" size={14} className="flex-none" />
              <span className="min-w-0 flex-1 truncate">已刪除「{undo.name}」</span>
              <button
                type="button"
                disabled={undoBusy}
                onClick={() => void handleUndo()}
                className="min-h-[36px] flex-none rounded-[10px] px-3 font-extrabold text-[#c9c1ff] active:bg-white/10 disabled:opacity-60"
              >
                {undoBusy ? '復原中…' : '復原'}
              </button>
            </div>
          )}
        </div>
      </Sheet>

      {actionGroup && (
        <BookmarkActionSheet
          group={actionGroup}
          days={days}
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
        />
      )}
    </>
  )
}

type Panel = 'tag' | 'day' | null

function BookmarkRow({
  group,
  days,
  knownTags,
  onOpenDetail,
  onMore,
  onScheduleToDay,
  onUpdateTags,
  viewingDayId,
}: {
  group: PlaceGroup
  days: Day[]
  knownTags: string[]
  onOpenDetail: (item: Item) => void
  onMore: () => void
  onScheduleToDay: (group: PlaceGroup, dayId: string) => Promise<void>
  onUpdateTags: (group: PlaceGroup, tags: string[]) => Promise<void>
  viewingDayId?: string | null
}) {
  const item = group.rep
  const [panel, setPanel] = useState<Panel>(null)
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState('')
  const nameRef = useRef<HTMLButtonElement>(null)

  const dayText = groupDayText(group, days)
  const scheduled = dayText != null
  const suggestable = knownTags.filter((t) => !group.tags.includes(t))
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

  function addTag(raw: string) {
    const t = normalizeTag(raw)
    if (!t || group.tags.includes(t)) {
      setDraft('')
      return
    }
    void run(() => onUpdateTags(group, [...group.tags, t]))
    setDraft('')
  }

  function removeTag(t: string) {
    void run(() => onUpdateTags(group, group.tags.filter((x) => x !== t)))
  }

  return (
    <div className="rounded-lg bg-surface p-[10px] shadow-1">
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
            className="h-[52px] w-[52px] rounded-[13px] object-cover"
            fallback={<CategoryPlaceholder item={item} className="h-[52px] w-[52px] rounded-[13px]" />}
            overlay={<CategoryBadge item={item} size={20} className="absolute -bottom-[4px] -right-[4px]" />}
          />
        </button>
        <div className="min-w-0 flex-1">
          <button
            ref={nameRef}
            type="button"
            onClick={() => onOpenDetail(item)}
            className="block w-full truncate text-left text-[15px] font-extrabold active:opacity-80"
          >
            {displayName(item)}
          </button>
          {/* 丁案（使用者 2026-12-16 選定）：日期晶片本身就是排日期的按鈕，標籤列尾端「＋標籤」 */}
          <div className="mt-[3px] flex flex-wrap items-center gap-[6px]">
            <button
              type="button"
              disabled={busy}
              onClick={() => setPanel((p) => (p === 'day' ? null : 'day'))}
              aria-expanded={panel === 'day'}
              aria-label={scheduled ? `已排入 ${dayText}，再排一天` : '排入行程'}
              className={`num inline-flex min-h-[24px] items-center gap-1 rounded-full px-[9px] py-[3px] text-[11.5px] font-bold active:scale-95 disabled:opacity-60 ${
                scheduled ? 'bg-primary-soft text-primary-deep' : 'bg-primary text-white'
              }`}
            >
              <Icon name={scheduled ? 'calendar' : 'plus'} size={11} />
              {scheduled ? dayText : '排入行程'}
              <Icon name="chevD" size={9} />
            </button>
            {group.tags.map((t) => (
              <span
                key={t}
                className="inline-flex items-center gap-1 rounded-full bg-line px-[9px] py-[2px] text-[11px] font-bold text-ink-2"
              >
                {tagLabel(t)}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => removeTag(t)}
                  aria-label={`移除標籤 ${tagLabel(t)}`}
                  // -m-2 p-2：可點範圍約 27px 見方，外觀位置不變（原本約 14×11px 很難點中）
                  className="-m-2 flex items-center p-2 text-ink-3 active:scale-90 disabled:opacity-50"
                >
                  <Icon name="x" size={11} />
                </button>
              </span>
            ))}
            <button
              type="button"
              disabled={busy}
              onClick={() => setPanel((p) => (p === 'tag' ? null : 'tag'))}
              aria-expanded={panel === 'tag'}
              aria-label="加標籤"
              className="inline-flex min-h-[24px] items-center gap-1 rounded-full border border-dashed border-line-strong bg-surface px-[9px] py-[2px] text-[11.5px] font-bold text-ink-3 active:scale-95 disabled:opacity-60"
            >
              <Icon name="plus" size={9} /> 標籤
            </button>
          </div>
        </div>
        {/* 刪除、查看當天都收進「⋯」：不再和「排入行程」同時常駐，避免誤觸（muse 建議，使用者 2026-12-17 選定乙） */}
        <button
          type="button"
          disabled={busy}
          onClick={onMore}
          aria-label={`更多：${displayName(item)}`}
          aria-haspopup="dialog"
          className="flex h-11 w-11 flex-none items-center justify-center rounded-[12px] text-ink-2 active:bg-surface-2 disabled:opacity-50"
        >
          <Icon name="more" size={17} />
        </button>
      </div>

      {panel === 'tag' && (
        <div className="mt-[10px] border-t border-line pt-[10px]">
          {suggestable.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-2">
              {suggestable.map((t) => (
                <button
                  key={t}
                  type="button"
                  disabled={busy}
                  onClick={() => addTag(t)}
                  className="rounded-full bg-surface-2 px-3 py-[5px] text-[12.5px] font-bold text-ink-2 active:scale-95 disabled:opacity-50"
                  style={{ border: '1px solid var(--line)' }}
                >
                  + {tagLabel(t)}
                </button>
              ))}
            </div>
          )}
          <input
            value={draft}
            disabled={busy}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ',') {
                // 注音選字的 Enter／標點不能當成加入；Safari 不支援 isComposing，要靠 keyCode 229 補
                if (e.nativeEvent.isComposing || e.keyCode === 229) return
                e.preventDefault()
                addTag(draft)
              }
            }}
            placeholder="新增標籤，例如 #美食，Enter 加入"
            className="w-full rounded-[12px] border border-line-strong bg-surface-2 px-[12px] py-[8px] text-[13px] text-ink outline-none focus:border-primary focus:bg-white"
          />
        </div>
      )}

      {panel === 'day' && (
        <div className="mt-[10px] rounded-lg bg-surface-2 p-[10px]">
          {scheduled && (
            <p className="mb-2 text-[12px] text-ink-3">已排的那天會保留；點任一天都是再多排一次。</p>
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
                setPanel(null)
              })
            }
          />
        </div>
      )}
    </div>
  )
}

// 「⋯」的底部動作面板（設計稿二乙）：編輯詳情／查看每個已排的那天／刪除（二段確認）。
function BookmarkActionSheet({
  group,
  days,
  candidateCount,
  onClose,
  onOpenDetail,
  onViewDay,
  onRemove,
}: {
  group: PlaceGroup
  days: Day[]
  candidateCount: number
  onClose: () => void
  onOpenDetail: (item: Item) => void
  onViewDay: (item: Item) => void
  onRemove: () => Promise<void>
}) {
  const item = group.rep
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const dayText = groupDayText(group, days)
  // 每個已排的天一顆「查看」；同天兩次只列一次（切到那天就兩站都看得到）
  const visits = useMemo(() => {
    const seen = new Set<string>()
    return group.scheduled
      .map((it) => ({ it, day: days.find((d) => d.id === it.day_id) }))
      .filter((x): x is { it: Item; day: Day } => {
        if (!x.day || seen.has(x.day.id)) return false
        seen.add(x.day.id)
        return true
      })
      .sort((a, b) => a.day.day_index - b.day.day_index)
  }, [group.scheduled, days])

  async function doRemove() {
    setBusy(true)
    try {
      await onRemove()
    } catch {
      // 失敗已由地圖頁錯誤浮層顯示
      setBusy(false)
    }
  }

  const bigBtn =
    'flex min-h-[52px] w-full items-center gap-3 rounded-[14px] bg-surface-2 px-4 py-3 text-left text-[14.5px] font-bold active:scale-[0.99] disabled:opacity-55'
  const lost = ['備註', '#標籤', ...(candidateCount > 0 ? [`${candidateCount} 個候選地點`] : [])]

  return (
    <Sheet onClose={onClose} stacked label={`${displayName(item)} 的動作`}>
      <div className="px-[18px] pb-[26px] pt-1">
        <div className="mb-3 flex items-center gap-3">
          <PlacePhoto
            item={item}
            alt=""
            className="h-11 w-11 flex-none rounded-[12px] object-cover"
            fallback={<CategoryPlaceholder item={item} className="h-11 w-11 flex-none rounded-[12px]" />}
          />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[16px] font-extrabold">{displayName(item)}</div>
            <div className="num text-[12px] text-ink-3">{dayText ? `已排入 ${dayText}` : '還沒排進行程'}</div>
          </div>
          <SheetCloseButton onClick={onClose} />
        </div>

        {confirming ? (
          <>
            <div className="mb-3 rounded-[14px] bg-pink-soft px-4 py-3 text-[13.5px] text-danger-ink">
              刪除「{displayName(item)}」？旅伴那邊也會一起消失，它的{lost.join('、')}會一併刪除。刪除後 6 秒內可以復原。
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirming(false)}
                className="min-h-[48px] flex-1 rounded-[12px] bg-line text-[14px] font-bold text-ink-2 active:scale-95"
              >
                取消
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void doRemove()}
                className="min-h-[48px] flex-1 rounded-[12px] bg-danger text-[14px] font-bold text-white active:scale-95 disabled:opacity-60"
              >
                {busy ? '刪除中…' : '刪除'}
              </button>
            </div>
          </>
        ) : (
          <div className="flex flex-col gap-2">
            <button type="button" onClick={() => onOpenDetail(item)} className={bigBtn}>
              <Icon name="edit" size={17} className="flex-none text-primary-deep" />
              編輯詳情
            </button>
            {visits.map(({ it, day }) => (
              <button key={day.id} type="button" onClick={() => onViewDay(it)} className={bigBtn}>
                <Icon name="map" size={17} className="flex-none text-primary-deep" />
                <span>
                  查看 Day {day.day_index}
                  <span className="block text-[12px] font-normal text-ink-3">關閉書籤，地圖切到那天</span>
                </span>
              </button>
            ))}
            <button
              type="button"
              disabled={group.scheduled.length > 0}
              onClick={() => setConfirming(true)}
              className={`${bigBtn} !bg-pink-soft text-danger-ink`}
            >
              <Icon name="trash" size={17} className="flex-none" />
              <span>
                刪除地點
                {group.scheduled.length > 0 && (
                  <span className="block text-[12px] font-normal">
                    已排入 {dayText}，先從行程「移出這天」才能刪
                  </span>
                )}
              </span>
            </button>
          </div>
        )}
      </div>
    </Sheet>
  )
}
