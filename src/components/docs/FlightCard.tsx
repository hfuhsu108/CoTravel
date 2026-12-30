import type { KeyboardEvent } from 'react'
import type { Document, TripMemberWithProfile, TripPerson } from '../../lib/types'
import { bookingRefsOf, type FlightView } from '../../lib/transports'
import { isDateOutsideTrip } from '../../lib/scheduleWarnings'
import { formatDurationZh, spanMinutes, tzOffsetDiffLabel } from '../../lib/time'
import { daysBetween } from '../../lib/date'
import Icon from '../Icon'
import { TimelineGrid, TimelineLeg, TimelineStop } from '../ui/Timeline'
import { BookingCodes } from './BookingRefs'
import UnplacedFlight from './UnplacedFlight'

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
  onAddTicket?: () => void // 沒連結機票檔時的「加上機票」（行程的航班詳情用）
  onPlaced?: () => void // 有給才提示「機場沒排進行程」；排回之後通知外層重讀
  onCopy: (code: string) => void
  readOnly?: boolean // 離線：寫入不會成功，點卡片不開編輯
}

// 航班時間軸卡（使用者選定「時間軸式」）：左欄大字時間、中間點線、右欄機場＋航廈；
// 中段放航班編號、飛行時數、時差（同時區不寫）；隔天抵達在時間旁標 +1。
// 文件頁與行程的航班詳情（FlightDetail）共用這張卡。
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
  onAddTicket,
  onPlaced,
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
      <TimelineGrid>
        <TimelineStop
          time={t.depart_local?.slice(11, 16) ?? '—'}
          name={fromItem?.name ?? '出發'}
          tag={t.depart_terminal}
        />
        <TimelineLeg>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 py-2 text-sm font-bold text-ink-2">
            <span className="num inline-flex items-center gap-[5px] rounded-sm bg-primary-soft px-[10px] py-[2px] text-sm text-primary-deep">
              <Icon name="plane" size={13} />
              {t.flight_no || '航班'}
            </span>
            {durationMin != null && durationMin >= 0 && <span className="num">{formatDurationZh(durationMin)}</span>}
            {diff && diff !== '同時區' && <span className="num text-primary-deep">時差 {diff}</span>}
          </div>
        </TimelineLeg>
        <TimelineStop
          time={t.arrive_local?.slice(11, 16) ?? '—'}
          dayShift={dayShift}
          name={toItem?.name ?? '抵達'}
          tag={t.arrive_terminal}
        />
      </TimelineGrid>

      {dateOutside && (
        <div className="mt-3 rounded-md bg-warn-soft px-3 py-2 text-sm font-semibold text-warn-ink">
          航班日期不在旅程日期範圍內
        </div>
      )}
      {onPlaced && !readOnly && (
        <UnplacedFlight flight={flight} tripStart={tripStart} tripEnd={tripEnd} onPlaced={onPlaced} />
      )}

      {t.notes && (
        <div className="mt-3 rounded-md bg-surface-2 px-3 py-2 text-sm leading-[1.5] text-ink-2">{t.notes}</div>
      )}

      <BookingCodes refs={refs} people={people} members={members} meId={meId} onCopy={onCopy} />

      {ticket && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onViewTicket()
          }}
          className="mt-3 inline-flex min-h-[40px] items-center gap-[6px] rounded-md bg-primary-soft px-3 text-sm font-bold text-primary-deep active:scale-[0.98]"
        >
          <Icon name="ticket" size={15} /> 查看機票
        </button>
      )}
      {!ticket && onAddTicket && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onAddTicket()
          }}
          className="mt-3 inline-flex min-h-[40px] items-center gap-[6px] rounded-md border border-dashed border-line-strong bg-white px-3 text-sm font-bold text-ink-3 active:scale-[0.98]"
        >
          <Icon name="plus" size={13} /> 加上機票
        </button>
      )}
    </div>
  )
}
