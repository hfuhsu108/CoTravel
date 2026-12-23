import { useEffect, useRef, useState } from 'react'
import { daysBetween, formatDateParen } from '../../lib/date'
import { CalendarPanel, PickerTrigger } from './DateTimePickers'

interface TripDatesFieldProps {
  start: string // 'YYYY-MM-DD' 或 ''
  end: string
  disabled?: boolean
  onChange: (start: string, end: string) => void
}

function rangeText(start: string, end: string): string {
  if (!start && !end) return ''
  // 要帶年份：旅程常排到隔年，只寫月日會看不出是哪一年
  const full = (d: string) => (d ? `${d.slice(0, 4)}/${formatDateParen(d)}` : '未定')
  const tail = end && end.slice(0, 4) === start.slice(0, 4) ? formatDateParen(end) : full(end)
  const n = start && end ? daysBetween(start, end) + 1 : 0
  return `${full(start)} – ${tail}${n > 0 ? `・${n} 天` : ''}`
}

// 旅程日期：與航班、住宿同一個月曆，先點出發再點回程（使用者 2026-12-22 核可示範檔）。
// 只點了出發就離開時不回寫——編輯既有旅程若先把回程清空，存檔會連帶動到每日行程。
export default function TripDatesField({ start, end, disabled = false, onChange }: TripDatesFieldProps) {
  const [open, setOpen] = useState(false)
  const [draftStart, setDraftStart] = useState<string | null>(null)

  // 小手機上月曆會開在畫面下方看不到。只捲最近的捲動區，
  // 不用 scrollIntoView：它會連帶捲動外層容器，把整個版面推歪
  const rootRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const root = rootRef.current
    const scroller = root?.closest<HTMLElement>('.overflow-y-auto')
    if (!open || !root || !scroller) return
    const hidden = root.getBoundingClientRect().bottom - scroller.getBoundingClientRect().bottom
    if (hidden > 0)
      scroller.scrollTop += Math.min(hidden, root.getBoundingClientRect().top - scroller.getBoundingClientRect().top)
  }, [open])

  function pick(date: string) {
    if (draftStart === null || date < draftStart) {
      setDraftStart(date)
      return
    }
    onChange(draftStart, date)
    setDraftStart(null)
    setOpen(false)
  }

  return (
    <div ref={rootRef} className="mb-[15px]">
      <div className="mb-[7px] text-sm font-bold text-ink-2">旅程日期</div>
      {disabled ? (
        <div className="num rounded-md border-[1.5px] border-line bg-surface-2 px-[14px] py-[13px] text-base text-ink-2">
          {rangeText(start, end) || '日期未定'}
        </div>
      ) : (
        <PickerTrigger
          icon="calendar"
          text={rangeText(start, end)}
          placeholder="選出發日與回程日"
          open={open}
          onClick={() => {
            setDraftStart(null)
            setOpen((o) => !o)
          }}
          ariaLabel={`旅程日期，${rangeText(start, end) || '還沒選'}`}
          invalid={!!start && !!end && end < start}
        />
      )}
      {open && !disabled && (
        <>
          <p role="status" className="mt-2 text-sm text-ink-2">
            {draftStart === null
              ? start || end
                ? '要改日期：先點新的出發日'
                : '先點出發日'
              : `出發 ${formatDateParen(draftStart)}，再點回程日（當天來回就再點一次）`}
          </p>
          <CalendarPanel
            value={draftStart ?? end}
            rangeFrom={draftStart === null ? start || null : null}
            solidFrom
            onPick={pick}
            tripStart={null}
            tripEnd={null}
            openAt={start || null}
          />
          {(start || end) && (
            <button
              type="button"
              onClick={() => {
                onChange('', '')
                setDraftStart(null)
                setOpen(false)
              }}
              className="mt-1 min-h-[44px] px-1 text-sm font-bold text-ink-2 underline underline-offset-2"
            >
              清除日期
            </button>
          )}
        </>
      )}
    </div>
  )
}
