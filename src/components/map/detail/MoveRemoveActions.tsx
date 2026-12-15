import { useState } from 'react'
import type { Day } from '../../../lib/types'
import { formatDayChoice } from '../../../lib/date'
import Icon from '../../Icon'

interface MoveRemoveActionsProps {
  itemName: string
  days: Day[]
  currentDayId: string | null
  bookmarked: boolean // 也在書籤裡：提供「移出這天、保留書籤」，刪除時說明書籤會一起消失
  candidateCount?: number // 區域的候選店家數：刪除區域會一併刪除
  onMoveDay: (dayId: string) => Promise<void>
  onUnschedule: () => Promise<void>
  onRemove: () => Promise<void>
}

// 「移到其他天」（展開日選）＋「移出這天」（已收藏才有）＋「刪除」（確認），PlaceDetail / AreaDetail 共用。
// 為什麼分開：從行程按「移除」多半只是這天不去，原本會連書籤整筆刪掉，使用者以為收藏還在。
export default function MoveRemoveActions({
  itemName,
  days,
  currentDayId,
  bookmarked,
  candidateCount = 0,
  onMoveDay,
  onUnschedule,
  onRemove,
}: MoveRemoveActionsProps) {
  const [pickerOpen, setPickerOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const otherDays = days.filter((d) => d.id !== currentDayId)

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

  const removeLabel = bookmarked ? '刪除地點和書籤' : '刪除'

  function confirmRemove(): boolean {
    const lost = [
      '備註',
      '標籤',
      '前後的交通',
      ...(candidateCount > 0 ? [`${candidateCount} 個候選地點`] : []),
      ...(bookmarked ? ['書籤'] : []),
    ]
    return window.confirm(
      `刪除「${itemName}」？\n它的${lost.join('、')}會一併刪除，無法復原。連結的文件本身會保留。` +
        (bookmarked ? '\n\n只是這天不去的話，請改按「移出這天」，書籤會保留。' : ''),
    )
  }

  return (
    <>
      <div className="flex gap-[10px]">
        <button
          type="button"
          disabled={busy || otherDays.length === 0}
          onClick={() => setPickerOpen((o) => !o)}
          className="flex flex-1 items-center justify-center gap-2 rounded-md bg-primary-soft py-[14px] text-base font-bold text-primary-deep active:scale-[0.98] disabled:opacity-50"
        >
          <Icon name="move" size={16} /> 移到其他天
        </button>
        {bookmarked ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(onUnschedule)}
            className="flex flex-1 items-center justify-center gap-2 rounded-md bg-line py-[14px] text-base font-bold text-ink-2 active:scale-[0.98] disabled:opacity-50"
          >
            <Icon name="unschedule" size={16} /> 移出這天
          </button>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (confirmRemove()) void run(onRemove)
            }}
            className="flex flex-1 items-center justify-center gap-2 rounded-md bg-pink-soft py-[14px] text-base font-bold text-danger-ink active:scale-[0.98] disabled:opacity-50"
          >
            <Icon name="trash" size={16} /> {removeLabel}
          </button>
        )}
      </div>
      {bookmarked && (
        <div className="mt-2 flex items-center justify-between gap-3 text-[12.5px] text-ink-3">
          <span>移出這天後仍留在書籤，可再排到別天。</span>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (confirmRemove()) void run(onRemove)
            }}
            className="flex flex-none items-center gap-1 py-2 font-bold text-danger-ink disabled:opacity-50"
          >
            <Icon name="trash" size={13} /> {removeLabel}
          </button>
        </div>
      )}

      {pickerOpen && (
        <div className="mt-3 rounded-lg border border-line bg-surface-2 p-3">
          <div className="mb-2 text-[13px] font-bold text-ink-2">移到哪一天？</div>
          {otherDays.length === 0 ? (
            <div className="text-[13px] text-ink-3">沒有其他天可移動</div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {otherDays.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  disabled={busy}
                  onClick={() => void run(() => onMoveDay(d.id))}
                  className="num rounded-full bg-white px-3 py-[6px] text-[13px] font-bold text-primary-deep shadow-1 active:scale-95 disabled:opacity-50"
                >
                  {formatDayChoice(d)}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  )
}
