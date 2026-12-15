import { useEffect, useMemo, useRef, useState } from 'react'
import type { Day, Item } from '../../lib/types'
import { displayName } from '../../lib/itinerary'
import { bookmarkRemoveLabel, confirmBookmarkRemoval, scheduledDayText } from '../../lib/bookmarkRemoval'
import Sheet from '../ui/Sheet'
import Icon from '../Icon'
import PlacePhoto from './PlacePhoto'
import { formatDayChoice } from '../../lib/date'

const UNTAGGED = '未分類' // 唯一的預設分組：尚未貼標籤的書籤都歸在這裡

interface BookmarkListSheetProps {
  bookmarks: Item[] // is_bookmarked 的項目（含已排入某天者）
  days: Day[]
  knownTags: string[] // 全趟用過的標籤（供快速選用）
  onClose: () => void
  onAddBookmark: () => void
  onOpenDetail: (item: Item) => void
  onScheduleToDay: (item: Item, dayId: string) => Promise<void>
  onRemove: (item: Item) => Promise<void> // 已排入→只移出收藏；純書籤→整筆刪
  onUpdateTags: (item: Item, tags: string[]) => Promise<void>
  viewingDayId?: string | null // 地圖頁正在看的那天：選日時加外框
}

// 書籤（收藏）列表（功能 2）：依標籤分組成區塊（景點、餐廳…，可自訂；未貼者歸「未分類」）。
// 每筆可直接貼/移標籤、加到行程、刪除。加到行程後仍留在列表（is_bookmarked 不變）。
export default function BookmarkListSheet({
  bookmarks,
  days,
  knownTags,
  onClose,
  onAddBookmark,
  onOpenDetail,
  onScheduleToDay,
  onRemove,
  onUpdateTags,
  viewingDayId,
}: BookmarkListSheetProps) {
  // 依標籤分組：每個標籤一組（多標籤者出現在多組），未貼標籤者歸「未分類」
  const sections = useMemo(() => {
    const tagSet = new Set<string>()
    for (const b of bookmarks) for (const t of b.tags) tagSet.add(t)
    const tags = [...tagSet].sort((a, b) => a.localeCompare(b))
    const result: { tag: string; items: Item[] }[] = tags.map((t) => ({
      tag: t,
      items: bookmarks.filter((b) => b.tags.includes(t)),
    }))
    const untagged = bookmarks.filter((b) => b.tags.length === 0)
    if (untagged.length > 0) result.push({ tag: UNTAGGED, items: untagged })
    return result
  }, [bookmarks])

  // 橫列清單分頁：null = 全部（分組總覽），其餘為選中的清單名（只看該清單）
  const [activeTab, setActiveTab] = useState<string | null>(null)
  // 選中的清單若被清空（移除最後一筆 / 改標籤），自動退回「全部」，避免停在空白分頁
  useEffect(() => {
    if (activeTab !== null && !sections.some((s) => s.tag === activeTab)) setActiveTab(null)
  }, [sections, activeTab])
  const activeSection = activeTab === null ? null : sections.find((s) => s.tag === activeTab)

  // 取消收藏後該列會從清單消失，結果要留在列表頂端讓人看見「行程還在」
  const [info, setInfo] = useState<string | null>(null)
  async function handleRemove(item: Item) {
    if (!confirmBookmarkRemoval(item, days)) return
    const dayText = scheduledDayText(item, days)
    await onRemove(item)
    setInfo(
      dayText
        ? `已取消收藏「${displayName(item)}」，仍保留在 ${dayText} 的行程`
        : `已刪除地點「${displayName(item)}」`,
    )
  }

  const renderRow = (b: Item, keyPrefix: string) => (
    <BookmarkRow
      key={`${keyPrefix}:${b.id}`}
      item={b}
      days={days}
      knownTags={knownTags}
      onOpenDetail={onOpenDetail}
      onScheduleToDay={onScheduleToDay}
      onRemove={handleRemove}
      onUpdateTags={onUpdateTags}
      viewingDayId={viewingDayId}
    />
  )

  // chip 樣式：選中實心、未選 soft；未分類用中性灰
  const chipClass = (selected: boolean, untagged = false) =>
    `flex flex-none items-center gap-1 whitespace-nowrap rounded-full px-[13px] py-[6px] text-[12.5px] font-bold active:scale-95 ${
      selected
        ? untagged
          ? 'bg-ink-2 text-white'
          : 'bg-primary text-white'
        : untagged
          ? 'bg-line text-ink-3'
          : 'bg-primary-soft text-primary-deep'
    }`

  return (
    <Sheet onClose={onClose}>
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
        <p className="mb-3 text-[12.5px] text-ink-3">依書籤分組收藏；排入行程後仍會保留在這裡。</p>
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
          <div className="mb-3 flex flex-none gap-2 overflow-x-auto [scrollbar-width:none]">
            <button
              type="button"
              onClick={() => setActiveTab(null)}
              aria-pressed={activeTab === null}
              className={chipClass(activeTab === null)}
            >
              全部 <span className="num">{bookmarks.length}</span>
            </button>
            {sections.map((sec) => {
              const untagged = sec.tag === UNTAGGED
              return (
                <button
                  key={sec.tag}
                  type="button"
                  onClick={() => setActiveTab(sec.tag)}
                  aria-pressed={activeTab === sec.tag}
                  className={chipClass(activeTab === sec.tag, untagged)}
                >
                  {!untagged && <Icon name="tag" size={12} />}
                  {/* 不再額外降透明度：未選分組的小數字原本只有約 2.69:1 */}
                  {sec.tag} <span className="num">{sec.items.length}</span>
                </button>
              )
            })}
          </div>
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
          ) : activeTab === null ? (
            // 全部：依清單分組總覽
            <div className="flex flex-col gap-4 pb-2">
              {sections.map((sec) => (
                <div key={sec.tag}>
                  <div className="mb-2 flex items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-[11px] py-[4px] text-[12.5px] font-bold ${
                        sec.tag === UNTAGGED
                          ? 'bg-line text-ink-3'
                          : 'bg-primary-soft text-primary-deep'
                      }`}
                    >
                      {sec.tag !== UNTAGGED && <Icon name="tag" size={12} />}
                      {sec.tag}
                    </span>
                    <span className="num text-[12px] text-ink-3">{sec.items.length}</span>
                  </div>
                  <div className="flex flex-col gap-[10px]">
                    {sec.items.map((b) => renderRow(b, sec.tag))}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            // 單一清單：平鋪該清單的書籤（分類已由上方 chip 表明）
            <div className="flex flex-col gap-[10px] pb-2">
              {activeSection?.items.map((b) => renderRow(b, activeSection.tag))}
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
  onScheduleToDay,
  onRemove,
  onUpdateTags,
  viewingDayId,
}: {
  item: Item
  days: Day[]
  knownTags: string[]
  onOpenDetail: (item: Item) => void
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
    const t = raw.trim()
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
          className="flex-none active:opacity-80"
        >
          <PlacePhoto
            item={item}
            alt={displayName(item)}
            className="h-[52px] w-[52px] rounded-[13px] object-cover"
            fallback={<div className="ph ph-warm h-[52px] w-[52px] rounded-[13px]" />}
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
                {t}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => removeTag(t)}
                  aria-label={`移除標籤 ${t}`}
                  // -m-2 p-2：可點範圍約 27px 見方，外觀位置不變（原本約 14×11px 很難點中）
                  className="-m-2 flex items-center p-2 text-ink-3 active:scale-90 disabled:opacity-50"
                >
                  <Icon name="x" size={11} />
                </button>
              </span>
            ))}
          </div>
        </div>
        {/* 已排入＝取消收藏（愛心），未排入＝刪除地點（垃圾桶）：後果不同就不用同一個圖示 */}
        <button
          type="button"
          disabled={busy}
          onClick={() => void run(() => onRemove(item))}
          aria-label={`${bookmarkRemoveLabel(item, days)}：${displayName(item)}`}
          title={bookmarkRemoveLabel(item, days)}
          className="flex h-10 w-10 flex-none items-center justify-center text-ink-3 active:scale-90 disabled:opacity-50"
        >
          <Icon name={scheduled ? 'bookmark' : 'trash'} size={17} fill={scheduled} />
        </button>
      </div>

      <div className="mt-[10px] flex items-center gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => setPanel((p) => (p === 'tag' ? null : 'tag'))}
          className="flex items-center gap-1 rounded-[12px] bg-line px-3 py-[7px] text-[13px] font-bold text-ink-2 active:scale-95 disabled:opacity-60"
        >
          <Icon name="tag" size={14} /> 分組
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
                  + {t}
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
            placeholder="新增分組，Enter 加入"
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
