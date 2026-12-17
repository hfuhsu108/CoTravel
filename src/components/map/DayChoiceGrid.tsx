import type { Day } from '../../lib/types'
import { formatDayChoice } from '../../lib/date'

// 改排日期的日期格，書籤列表、書籤詳情、行程詳情三個入口共用（使用者 2026-12-16 選定甲案）：
// 每天固定在同一格，原本那天留在原位、外框變灰並標「原定」，不可選。
// 原本行程詳情直接把原日期拿掉，第一格會從 Day 1 變成 Day 2，和書籤那邊對不起來。
export default function DayChoiceGrid({
  days,
  currentDayId,
  viewingDayId,
  busy,
  onPick,
  scheduledCounts,
}: {
  days: Day[]
  currentDayId: string | null
  viewingDayId?: string | null // 地圖正在看的那天：加外圈，方便排到眼前這天
  busy: boolean
  onPick: (dayId: string) => void
  // 書籤列表「再加一次」用（使用者 2026-12-17 選定）：已排的天照樣可選（同一天可排兩次），只標「已排」
  scheduledCounts?: Map<string, number>
}) {
  if (days.length === 0) return <div className="text-[13px] text-ink-3">這趟還沒有天數可排</div>
  return (
    <div className="grid grid-cols-2 gap-2">
      {days.map((d) => {
        const orig = d.id === currentDayId
        const placed = scheduledCounts?.get(d.id) ?? 0
        return (
          <button
            key={d.id}
            type="button"
            disabled={busy || orig}
            onClick={() => onPick(d.id)}
            aria-label={
              orig
                ? `${formatDayChoice(d)}（原定）`
                : placed > 0
                  ? `${formatDayChoice(d)}（已排 ${placed} 次，再加一次）`
                  : undefined
            }
            className={`num flex flex-col items-center justify-center rounded-full border-[1.5px] bg-white px-2 py-[6px] text-[12.5px] font-bold leading-[1.25] shadow-1 active:scale-95 ${
              orig ? 'border-ink-4 text-ink-4 shadow-none' : 'border-transparent text-primary-deep disabled:opacity-50'
            } ${!orig && d.id === viewingDayId ? 'ring-2 ring-primary' : ''}`}
          >
            <span>{formatDayChoice(d)}</span>
            {orig && <span className="text-[10px]">原定</span>}
            {!orig && placed > 0 && (
              <span className="text-[10px] text-ink-3">{placed > 1 ? `已排 ×${placed}` : '已排'}</span>
            )}
          </button>
        )
      })}
    </div>
  )
}
