import type { KeyboardEvent, ReactNode } from 'react'
import type { Document, TripMemberWithProfile, TripPerson } from '../../lib/types'
import { bookingRefsOf, type FlightView } from '../../lib/transports'
import { isDateOutsideTrip } from '../../lib/scheduleWarnings'
import { formatDurationZh, spanMinutes, tzOffsetDiffLabel } from '../../lib/time'
import { daysBetween } from '../../lib/date'
import Icon from '../Icon'
import { BookingCodes } from './BookingRefs'

interface FlightCardProps {
  flight: FlightView
  ticket: Document | null // 連結的機票檔（可選）
  tripStart: string | null // 旅程起訖（日期防呆）
  tripEnd: string | null
  members: TripMemberWithProfile[]
  people: TripPerson[]
  meId: string
  onEdit: () => void // 點整張卡＝編輯（刪除在表單最下面）
  onViewTicket: () => void
  onCopy: (code: string) => void
  readOnly?: boolean // 離線：寫入不會成功，點卡片不開編輯
}

// 航班時間軸卡（使用者選定「時間軸式」）：左欄大字時間、中間點線、右欄機場＋航廈；
// 中段放航班編號、飛行時數、時差（同時區不寫）；隔天抵達在時間旁標 +1。
// 行程頁的交通詳情仍用 FlightSchedule，不受影響。
export default function FlightCard({
  flight,
  ticket,
  tripStart,
  tripEnd,
  members,
  people,
  meId,
  onEdit,
  onViewTicket,
  onCopy,
  readOnly = false,
}: FlightCardProps) {
  const { transport: t, fromItem, toItem } = flight
  const depDate = t.depart_local?.slice(0, 10) ?? null
  const arrDate = t.arrive_local?.slice(0, 10) ?? null
  const dateOutside = isDateOutsideTrip(depDate, tripStart, tripEnd) || isDateOutsideTrip(arrDate, tripStart, tripEnd)
  const dayShift = depDate && arrDate ? daysBetween(depDate, arrDate) : 0
  const durationMin =
    t.duration_min ??
    (t.depart_local && t.depart_tz && t.arrive_local && t.arrive_tz
      ? spanMinutes(t.depart_local, t.depart_tz, t.arrive_local, t.arrive_tz)
      : null)
  const diff = t.depart_tz && t.arrive_tz ? tzOffsetDiffLabel(t.depart_tz, t.arrive_tz, t.depart_local ?? undefined) : null
  const refs = bookingRefsOf(t)

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    if (e.target !== e.currentTarget) return
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onEdit()
    }
  }

  return (
    <div
      role={readOnly ? undefined : 'button'}
      tabIndex={readOnly ? undefined : 0}
      aria-label={readOnly ? undefined : `編輯航班 ${t.flight_no ?? ''}`.trim()}
      onClick={readOnly ? undefined : onEdit}
      onKeyDown={readOnly ? undefined : onKey}
      className={`rounded-lg bg-surface p-4 shadow-1 ${readOnly ? '' : 'cursor-pointer transition active:scale-[0.99]'}`}
    >
      {/* 時間欄固定寬：各卡的圓點與機場名上下對齊（帶 +1 的卡不會比較寬） */}
      <div className="grid grid-cols-[68px_16px_minmax(0,1fr)] gap-x-[10px]">
        <TimeCell>{t.depart_local?.slice(11, 16) ?? '—'}</TimeCell>
        <Dot />
        <Place name={fromItem?.name ?? '出發'} terminal={t.depart_terminal} />

        <div />
        <div className="flex justify-center">
          <div className="min-h-[34px] w-[3px] bg-primary-soft" />
        </div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 py-2 text-[13px] font-bold text-ink-2">
          <span className="num inline-flex items-center gap-[5px] rounded-full bg-primary-soft px-[10px] py-[2px] text-[13.5px] text-primary-deep">
            <Icon name="plane" size={13} />
            {t.flight_no || '航班'}
          </span>
          {durationMin != null && durationMin >= 0 && <span className="num">{formatDurationZh(durationMin)}</span>}
          {diff && diff !== '同時區' && <span className="num text-primary-deep">· 時差 {diff}</span>}
        </div>

        <TimeCell>
          {t.arrive_local?.slice(11, 16) ?? '—'}
          {dayShift !== 0 && (
            <sup className="ml-[2px] text-[11px] text-primary-deep">
              {dayShift > 0 ? `+${dayShift}` : dayShift}
            </sup>
          )}
        </TimeCell>
        <Dot />
        <Place name={toItem?.name ?? '抵達'} terminal={t.arrive_terminal} />
      </div>

      {dateOutside && (
        <div className="mt-3 rounded-md bg-warn-soft px-3 py-2 text-[12.5px] font-semibold text-warn-ink">
          航班日期不在旅程日期範圍內
        </div>
      )}

      {t.notes && (
        <div className="mt-3 rounded-md bg-surface-2 px-3 py-2 text-[13px] leading-[1.5] text-ink-2">{t.notes}</div>
      )}

      <BookingCodes refs={refs} people={people} members={members} meId={meId} onCopy={onCopy} />

      {ticket && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onViewTicket()
          }}
          className="mt-3 inline-flex min-h-[40px] items-center gap-[6px] rounded-[10px] bg-primary-soft px-3 text-[13px] font-bold text-primary-deep active:scale-[0.98]"
        >
          <Icon name="ticket" size={15} /> 查看機票
        </button>
      )}
    </div>
  )
}

function TimeCell({ children }: { children: ReactNode }) {
  return (
    <div className="num whitespace-nowrap text-right text-[18px] font-bold leading-[1.35] text-ink">{children}</div>
  )
}

function Dot() {
  return (
    <div className="flex justify-center pt-[6px]">
      <span className="h-[13px] w-[13px] rounded-full border-[3px] border-primary bg-white" />
    </div>
  )
}

function Place({ name, terminal }: { name: string; terminal: string | null }) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-[6px] text-[15px] font-extrabold leading-[1.35]">
      <span className="min-w-0 break-words">{name}</span>
      {terminal && (
        <span className="num rounded-[6px] bg-line px-[6px] text-[12px] font-bold leading-[20px] text-ink-2">
          {terminal}
        </span>
      )}
    </div>
  )
}
