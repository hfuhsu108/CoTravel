import { useMemo, useState } from 'react'
import type { Day, Item } from '../../lib/types'
import { displayName } from '../../lib/itinerary'
import { tagLabel } from '../../lib/bookmarkLists'
import { groupDayText, type PlaceGroup } from '../../lib/bookmarkPlaces'
import Sheet, { SheetCloseButton } from '../ui/Sheet'
import Icon from '../Icon'
import PlacePhoto from './PlacePhoto'
import { CategoryPlaceholder } from './CategoryBadge'
import TagEditor from './detail/TagEditor'

// 書籤「⋯」的底部動作面板（設計稿二乙）：編輯詳情／管理標籤／查看每個已排的那天／刪除（二段確認）。
// 書籤列表與書籤詳情共用同一個，兩個入口的刪除說法、確認與復原才會一致（Codex 2026-12-17 晚間覆核）。
export default function BookmarkActionSheet({
  group,
  days,
  candidateCount,
  knownTags,
  onClose,
  onOpenDetail,
  onViewDay,
  onRemove,
  onUpdateTags,
  initialMode = 'menu',
}: {
  initialMode?: 'menu' | 'tags' // 搜尋結果「管理標籤」直接開到標籤
  group: PlaceGroup
  days: Day[]
  candidateCount: number
  knownTags: string[]
  onClose: () => void
  onOpenDetail?: (item: Item) => void // 從詳情頁開時不給：已經在詳情裡了
  onViewDay: (item: Item) => void
  onRemove: () => Promise<void>
  onUpdateTags: (tags: string[]) => Promise<void>
}) {
  const item = group.rep
  const [mode, setMode] = useState<'menu' | 'confirm' | 'tags'>(initialMode)
  const [busy, setBusy] = useState(false)
  const dayText = groupDayText(group, days)
  const suggestable = knownTags.filter((t) => !group.tags.includes(t))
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

  async function saveTags(tags: string[]) {
    setBusy(true)
    try {
      await onUpdateTags(tags)
    } catch {
      // 失敗已由地圖頁錯誤浮層顯示
    } finally {
      setBusy(false)
    }
  }

  const bigBtn =
    'flex min-h-[52px] w-full items-center gap-3 rounded-md bg-surface-2 px-4 py-3 text-left text-base font-bold active:scale-[0.99] disabled:opacity-55'
  const lost = ['備註', '#標籤', ...(candidateCount > 0 ? [`${candidateCount} 個候選地點`] : [])]

  return (
    <Sheet onClose={onClose} stacked label={`${displayName(item)} 的動作`}>
      <div className="px-[18px] pb-[26px] pt-1">
        <div className="mb-3 flex items-center gap-3">
          <PlacePhoto
            item={item}
            alt=""
            className="h-11 w-11 flex-none rounded-md object-cover"
            fallback={<CategoryPlaceholder item={item} className="h-11 w-11 flex-none rounded-md" />}
          />
          <div className="min-w-0 flex-1">
            <div className="truncate text-base font-extrabold">{displayName(item)}</div>
            <div className="num text-xs text-ink-3">{dayText ? `已排入 ${dayText}` : '還沒排進行程'}</div>
          </div>
          <SheetCloseButton onClick={onClose} />
        </div>

        {mode === 'confirm' ? (
          <>
            <div className="mb-3 rounded-md bg-pink-soft px-4 py-3 text-sm text-danger-ink">
              刪除「{displayName(item)}」？旅伴那邊也會一起消失，它的{lost.join('、')}會一併刪除。刪除後 6 秒內可以復原。
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setMode('menu')}
                className="min-h-[48px] flex-1 rounded-md bg-line text-base font-bold text-ink-2 active:scale-95"
              >
                取消
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void doRemove()}
                className="min-h-[48px] flex-1 rounded-md bg-danger-ink text-base font-bold text-white active:scale-95 disabled:bg-off disabled:text-off-ink disabled:shadow-none"
              >
                {busy ? '刪除中…' : '刪除'}
              </button>
            </div>
          </>
        ) : mode === 'tags' ? (
          <>
            {/* 標籤以景點為單位：同一景點排了幾次都一起改（Codex 2026-12-17 晚間覆核） */}
            <TagEditor tags={group.tags} busy={busy} onChange={(tags) => void saveTags(tags)} />
            {suggestable.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {suggestable.map((t) => (
                  <button
                    key={t}
                    type="button"
                    disabled={busy}
                    onClick={() => void saveTags([...group.tags, t])}
                    className="min-h-[32px] rounded-sm border border-line bg-surface-2 px-3 text-sm font-bold text-ink-2 active:scale-95 disabled:opacity-50"
                  >
                    + {tagLabel(t)}
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              className="mt-4 min-h-[48px] w-full rounded-md bg-primary text-base font-bold text-white active:scale-[0.99]"
            >
              完成
            </button>
          </>
        ) : (
          <div className="flex flex-col gap-2">
            {onOpenDetail && (
              <button type="button" onClick={() => onOpenDetail(item)} className={bigBtn}>
                <Icon name="edit" size={17} className="flex-none text-primary-deep" />
                編輯詳情
              </button>
            )}
            <button type="button" onClick={() => setMode('tags')} className={bigBtn}>
              <Icon name="tag" size={17} className="flex-none text-primary-deep" />
              管理標籤
            </button>
            {visits.map(({ it, day }) => (
              <button key={day.id} type="button" onClick={() => onViewDay(it)} className={bigBtn}>
                <Icon name="map" size={17} className="flex-none text-primary-deep" />
                <span>
                  查看 Day {day.day_index}
                  <span className="block text-xs font-normal text-ink-3">關閉書籤，地圖切到那天</span>
                </span>
              </button>
            ))}
            <button
              type="button"
              disabled={group.scheduled.length > 0}
              onClick={() => setMode('confirm')}
              className={`${bigBtn} !bg-pink-soft text-danger-ink`}
            >
              <Icon name="trash" size={17} className="flex-none" />
              <span>
                刪除地點
                {group.scheduled.length > 0 && (
                  <span className="block text-xs font-normal">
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
