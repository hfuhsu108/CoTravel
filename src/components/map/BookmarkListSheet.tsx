import { useEffect, useMemo, useRef, useState } from 'react'
import type { Day, Item } from '../../lib/types'
import { displayName } from '../../lib/itinerary'
import { confirmBookmarkRemoval } from '../../lib/bookmarkRemoval'
import Sheet from '../ui/Sheet'
import Icon from '../Icon'
import PlacePhoto from './PlacePhoto'
import CategoryBadge, { CategoryPlaceholder } from './CategoryBadge'
import { formatDayChoice } from '../../lib/date'
import { BADGE_ORDER, badgeKeyOf, badgeOf, type BadgeKey } from '../../lib/placeCategory'

import { normalizeTag, tagLabel } from '../../lib/bookmarkLists'

interface BookmarkListSheetProps {
  bookmarks: Item[] // is_bookmarked 的項目（含已排入某天者）
  days: Day[]
  knownTags: string[] // 全趟用過的標籤（供快速選用）
  candidateCountOf: (itemId: string) => number // 區域的候選數（刪除確認要說明會一起刪）
  onClose: () => void
  onAddBookmark: () => void
  onOpenDetail: (item: Item) => void
  onViewDay: (item: Item) => void // 已排入者：關列表、切到那天並選取
  onScheduleToDay: (item: Item, dayId: string) => Promise<void>
  onRemove: (item: Item) => Promise<void> // 只會收到未排入者（整筆刪）
  onUpdateTags: (item: Item, tags: string[]) => Promise<void>
  viewingDayId?: string | null // 地圖頁正在看的那天：選日時加外框
}

// 書籤列表：上方兩列固定篩選（類型、#標籤，可疊加），下方一個地點一張卡。
// 為什麼不依標籤展開：一個地點可有多個標籤，展開後同一家店會出現好幾張卡，數量也對不上（Codex 2026-12-16）。
// 不設「尚未分組」：使用者定義分組就是標籤（2026-12-16），沒貼標籤就只是沒有標籤，不是一個類別。
export default function BookmarkListSheet({
  bookmarks,
  days,
  knownTags,
  candidateCountOf,
  onClose,
  onAddBookmark,
  onOpenDetail,
  onViewDay,
  onScheduleToDay,
  onRemove,
  onUpdateTags,
  viewingDayId,
}: BookmarkListSheetProps) {
  const [catFilter, setCatFilter] = useState<BadgeKey | null>(null)
  const [groupFilter, setGroupFilter] = useState<string | null>(null)

  // 兩列篩選鍵都由「全部書籤」產生，不隨另一個條件變動，按鍵位置才不會跳
  const catCounts = useMemo(() => {
    const m = new Map<BadgeKey, number>()
    for (const b of bookmarks) {
      const k = badgeKeyOf(b)
      m.set(k, (m.get(k) ?? 0) + 1)
    }
    return BADGE_ORDER.filter((k) => m.has(k)).map((k) => ({ k, n: m.get(k) as number }))
  }, [bookmarks])
  const groups = useMemo(() => {
    const tagSet = new Set<string>()
    for (const b of bookmarks) for (const t of b.tags) tagSet.add(t)
    const keys = [...tagSet].sort((a, b) => a.localeCompare(b))
    return keys.map((key) => ({ key, n: bookmarks.filter((b) => b.tags.includes(key)).length }))
  }, [bookmarks])

  // 只有選中的條件「整個不存在了」（例如刪掉最後一筆）才退回全部；兩條件沒交集時保留，改顯示提示
  useEffect(() => {
    if (catFilter !== null && !catCounts.some((x) => x.k === catFilter)) setCatFilter(null)
  }, [catCounts, catFilter])
  useEffect(() => {
    if (groupFilter !== null && !groups.some((g) => g.key === groupFilter)) setGroupFilter(null)
  }, [groups, groupFilter])

  const shown = useMemo(
    () =>
      bookmarks.filter(
        (b) =>
          (catFilter === null || badgeKeyOf(b) === catFilter) &&
          (groupFilter === null || b.tags.includes(groupFilter)),
      ),
    [bookmarks, catFilter, groupFilter],
  )

  // 刪除結果；換篩選就清掉，免得提示停在不相干的結果上
  const [info, setInfo] = useState<string | null>(null)
  useEffect(() => setInfo(null), [catFilter, groupFilter])
  async function handleRemove(item: Item) {
    if (!confirmBookmarkRemoval(item, candidateCountOf(item.id))) return
    await onRemove(item)
    setInfo(`已刪除地點「${displayName(item)}」`)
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

  const noMatchText =
    catFilter !== null && groupFilter !== null
      ? `${tagLabel(groupFilter)} 裡沒有${badgeOf(catFilter).label}`
      : '沒有符合的地點'

  return (
    // 固定高度：篩選結果多寡不再讓面板伸縮、讓篩選鍵上下跳動
    <Sheet onClose={onClose} className="h-[88%]">
      <div className="flex min-h-0 flex-1 flex-col px-[22px] pb-[28px] pt-1">
        <div className="mb-1 flex items-center justify-between">
          <h2 className="text-xl font-bold">
            書籤 <span className="num text-ink-3">{bookmarks.length}</span>
          </h2>
          <button
            type="button"
            onClick={onAddBookmark}
            className="inline-flex items-center gap-1 rounded-full bg-pink-soft px-[14px] py-2 text-[13px] font-bold text-pink-deep active:scale-95"
          >
            <Icon name="plus" size={15} /> 新增書籤
          </button>
        </div>
        <p className="mb-3 text-[12.5px] text-ink-3">排進行程的地點都會在這裡；類型由 Google 自動判斷，可在詳情修改。</p>
        {info && (
          <div role="status" className="mb-3 flex items-center gap-2 rounded-md bg-ok-soft px-3 py-2 text-[13px] font-bold text-ok-ink">
            <Icon name="check" size={14} className="flex-none" />
            <span className="flex-1">{info}</span>
            <button type="button" onClick={() => setInfo(null)} aria-label="關閉提示" className="flex-none p-1">
              <Icon name="x" size={13} />
            </button>
          </div>
        )}

        {bookmarks.length > 0 && (
          <>
            <div
              role="group"
              aria-label="依類型篩選"
              className="mb-2 flex flex-none gap-2 overflow-x-auto [scrollbar-width:none]"
            >
              <button
                type="button"
                onClick={() => setCatFilter(null)}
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
                    onClick={() => setCatFilter((f) => (f === k ? null : k))}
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
              className="mb-3 flex flex-none gap-2 overflow-x-auto [scrollbar-width:none]"
            >
              <button
                type="button"
                onClick={() => setGroupFilter(null)}
                aria-pressed={groupFilter === null}
                className={chipClass(groupFilter === null)}
              >
                所有標籤
              </button>
              {groups.map(({ key, n }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setGroupFilter((g) => (g === key ? null : key))}
                  aria-pressed={groupFilter === key}
                  className={chipClass(groupFilter === key)}
                >
                  {tagLabel(key)} <span className="num">{n}</span>
                </button>
              ))}
            </div>
          </>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:none]">
          {bookmarks.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-5 py-10 text-center">
              <div className="ph ph-warm flex h-24 w-[120px] items-center justify-center rounded-lg">
                <span className="ph-label">還沒有書籤</span>
              </div>
              <p className="text-[14px] leading-[1.5] text-ink-3">
                在地圖搜尋或點地標，按「加入書籤」收藏想去的地方。
              </p>
            </div>
          ) : shown.length === 0 ? (
            <div className="flex flex-col items-center gap-3 px-5 py-10 text-center">
              <p className="text-[14px] font-bold text-ink-2">{noMatchText}</p>
              <div className="flex gap-2">
                {groupFilter !== null && (
                  <button
                    type="button"
                    onClick={() => setGroupFilter(null)}
                    className="rounded-[12px] bg-line px-3 py-[7px] text-[13px] font-bold text-ink-2 active:scale-95"
                  >
                    清除標籤
                  </button>
                )}
                {catFilter !== null && (
                  <button
                    type="button"
                    onClick={() => setCatFilter(null)}
                    className="rounded-[12px] bg-line px-3 py-[7px] text-[13px] font-bold text-ink-2 active:scale-95"
                  >
                    清除類型
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-[10px] pb-2">
              {shown.map((b) => (
                <BookmarkRow
                  key={b.id}
                  item={b}
                  days={days}
                  knownTags={knownTags}
                  onOpenDetail={onOpenDetail}
                  onViewDay={onViewDay}
                  onScheduleToDay={onScheduleToDay}
                  onRemove={handleRemove}
                  onUpdateTags={onUpdateTags}
                  viewingDayId={viewingDayId}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </Sheet>
  )
}

type Panel = 'tag' | 'day' | null

function BookmarkRow({
  item,
  days,
  knownTags,
  onOpenDetail,
  onViewDay,
  onScheduleToDay,
  onRemove,
  onUpdateTags,
  viewingDayId,
}: {
  item: Item
  days: Day[]
  knownTags: string[]
  onOpenDetail: (item: Item) => void
  onViewDay: (item: Item) => void
  onScheduleToDay: (item: Item, dayId: string) => Promise<void>
  onRemove: (item: Item) => Promise<void>
  onUpdateTags: (item: Item, tags: string[]) => Promise<void>
  viewingDayId?: string | null
}) {
  const [panel, setPanel] = useState<Panel>(null)
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState('')
  const nameRef = useRef<HTMLButtonElement>(null)

  const dayIndex = item.day_id != null ? days.find((d) => d.id === item.day_id)?.day_index : undefined
  const scheduled = dayIndex != null
  const suggestable = knownTags.filter((t) => !item.tags.includes(t))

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
    if (!t || item.tags.includes(t)) {
      setDraft('')
      return
    }
    void run(() => onUpdateTags(item, [...item.tags, t]))
    setDraft('')
  }

  function removeTag(t: string) {
    void run(() => onUpdateTags(item, item.tags.filter((x) => x !== t)))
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
          <div className="mt-[3px] flex flex-wrap items-center gap-[6px]">
            <span
              className={`rounded-full px-[9px] py-[2px] text-[11px] font-bold ${
                scheduled ? 'bg-primary-soft text-primary-deep' : 'bg-pink-soft text-pink-deep'
              }`}
            >
              {scheduled ? `Day ${dayIndex}` : '未排入'}
            </span>
            {item.tags.map((t) => (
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
          </div>
        </div>
        {/* 已排入者不可從書籤刪除，乾脆不放垃圾桶（按了只會被擋），改在下方提供「查看當天」 */}
        {!scheduled && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(() => onRemove(item))}
            aria-label={`刪除此地點：${displayName(item)}`}
            title="刪除此地點"
            className="flex h-10 w-10 flex-none items-center justify-center text-ink-3 active:scale-90 disabled:opacity-50"
          >
            <Icon name="trash" size={17} />
          </button>
        )}
      </div>

      <div className="mt-[10px] flex items-center gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => setPanel((p) => (p === 'tag' ? null : 'tag'))}
          className="flex items-center gap-1 rounded-[12px] bg-line px-3 py-[7px] text-[13px] font-bold text-ink-2 active:scale-95 disabled:opacity-60"
        >
          <Icon name="tag" size={14} /> 標籤
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => setPanel((p) => (p === 'day' ? null : 'day'))}
          className="flex items-center gap-1 rounded-[12px] bg-primary px-3 py-[7px] text-[13px] font-bold text-white active:scale-95 disabled:opacity-60"
        >
          <Icon name={scheduled ? 'move' : 'plus'} size={14} />
          {scheduled ? '改排到…' : '加到行程'}
        </button>
        {scheduled && (
          <button
            type="button"
            disabled={busy}
            onClick={() => onViewDay(item)}
            className="flex items-center gap-1 rounded-[12px] bg-primary-soft px-3 py-[7px] text-[13px] font-bold text-primary-deep active:scale-95 disabled:opacity-60"
          >
            <Icon name="map" size={14} /> 查看當天
          </button>
        )}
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
        <div className="mt-[10px] flex flex-wrap gap-2 border-t border-line pt-[10px]">
          {days.length === 0 && <span className="text-[12.5px] text-ink-3">這趟還沒有天數可排</span>}
          {days.map((d) => (
            <button
              key={d.id}
              type="button"
              disabled={busy || d.id === item.day_id}
              onClick={() =>
                run(async () => {
                  await onScheduleToDay(item, d.id)
                  setPanel(null)
                })
              }
              className={`num rounded-full bg-primary-soft px-3 py-[5px] text-[12.5px] font-bold text-primary-deep active:scale-95 disabled:opacity-40 ${
                d.id === viewingDayId ? 'ring-2 ring-primary' : ''
              }`}
            >
              {formatDayChoice(d)}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
