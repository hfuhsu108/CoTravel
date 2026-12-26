import { useState } from 'react'
import type { Document, TripMemberWithProfile, TripPerson } from '../../../lib/types'
import type { FlightView } from '../../../lib/transports'
import { openDocument } from '../../../lib/documentView'
import { formatDateParen, tripDayIndex } from '../../../lib/date'
import { errMessage } from '../../../lib/errMessage'
import { useOnline } from '../../../lib/useOnline'
import Icon from '../../Icon'
import FlightCard from '../../docs/FlightCard'
import FlightFormSheet from '../../docs/FlightFormSheet'
import LinkedDocs from '../../docs/LinkedDocs'
import DocLinkSheet from '../../docs/DocLinkSheet'
import NoteViewer from '../../docs/NoteViewer'
import { CopyToast, useCopyCode } from '../../docs/CopyToast'
import ReminderSection from '../../ReminderSection'
import { TransitShell, useTransportDocs } from './TransitShell'

interface FlightDetailProps {
  tripId: string
  meId: string
  flight: FlightView
  allFlights: FlightView[] // 編輯表單「沿用本趟已填代號」用
  tripStart: string | null
  tripEnd: string | null
  members: TripMemberWithProfile[]
  people: TripPerson[]
  onClose: () => void
  onChanged: () => void // 航班或機票有變：通知行程與文件頁重讀
  onDelete: () => Promise<void> // 失敗要 throw，由表單顯示
}

// 行程上點開航班：直接用文件頁那張機票卡（同一個元件），看機票、複製代號、編輯都不必切去文件頁
// （使用者 2026-12-26）
export default function FlightDetail({
  tripId,
  meId,
  flight,
  allFlights,
  tripStart,
  tripEnd,
  members,
  people,
  onClose,
  onChanged,
  onDelete,
}: FlightDetailProps) {
  const { transport: t, fromItem, toItem } = flight
  const online = useOnline()
  const { docs, refresh } = useTransportDocs(t.id)
  const [editing, setEditing] = useState(false)
  const [manageOpen, setManageOpen] = useState(false)
  const [note, setNote] = useState<Document | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const { copied, copyCode } = useCopyCode()

  // 與文件頁同一套挑法：檔案優先，其次備忘錄
  const ticket = docs?.find((d) => d.kind === 'file') ?? docs?.[0] ?? null
  const depDate = t.depart_local?.slice(0, 10) ?? null
  const dayN = depDate ? tripDayIndex(depDate, tripStart, tripEnd) : null
  const route = `${fromItem?.name ?? '出發'} → ${toItem?.name ?? '抵達'}`

  function viewTicket() {
    if (!ticket) return
    if (ticket.kind === 'note') setNote(ticket)
    else if (ticket.storage_path) {
      setNotice(null)
      void openDocument(ticket.storage_path).catch((e) => setNotice(errMessage(e)))
    }
  }

  function docsChanged() {
    refresh()
    onChanged()
  }

  return (
    <TransitShell
      label="航班詳情"
      title={
        <span className="num">
          {depDate ? formatDateParen(depDate) : '航班'}
          {dayN && <span className="text-ink-3"> · Day {dayN}</span>}
        </span>
      }
      onBack={onClose}
      overlay={
        <>
          {editing && (
            <FlightFormSheet
              tripId={tripId}
              meId={meId}
              flight={flight}
              tripStart={tripStart}
              tripEnd={tripEnd}
              members={members}
              people={people}
              allFlights={allFlights}
              onDelete={onDelete}
              onClose={() => setEditing(false)}
              onSaved={(cacheFailed) => {
                docsChanged()
                if (cacheFailed) setNotice('機票已上傳，但這台裝置離線下載失敗。可到文件頁點開該檔案再下載一次。')
              }}
            />
          )}
          {manageOpen && (
            <DocLinkSheet
              tripId={tripId}
              targetKind="transport"
              targetId={t.id}
              targetName={t.flight_no ? `航班 ${t.flight_no}` : route}
              onChanged={docsChanged}
              onClose={() => setManageOpen(false)}
            />
          )}
          {note && <NoteViewer doc={note} onClose={() => setNote(null)} />}
          <CopyToast message={copied} />
        </>
      }
    >
      {notice && (
        <div role="alert" className="mb-3 flex items-start gap-2 rounded-md bg-warn-soft px-3 py-2 text-sm leading-[1.5] text-warn-ink">
          <Icon name="warn" size={14} className="mt-[3px] flex-none" />
          <span className="flex-1">{notice}</span>
        </div>
      )}
      <FlightCard
        flight={flight}
        ticket={ticket}
        tripStart={tripStart}
        tripEnd={tripEnd}
        members={members}
        people={people}
        meId={meId}
        readOnly={!online}
        onEdit={() => setEditing(true)}
        onCopy={(code) => void copyCode(code)}
        onViewTicket={viewTicket}
        // 還沒讀到連結清單前不給：否則有機票的航班會先閃一下「加上機票」
        onAddTicket={docs && online ? () => setManageOpen(true) : undefined}
      />
      <div className="mt-3">
        <ReminderSection
          row
          targetType="transport"
          targetId={t.id}
          targetName={`${route}${t.flight_no ? ` (${t.flight_no})` : ''}`}
          baseTime={t.depart_local ?? null}
          baseTz={t.depart_tz ?? null}
          meId={meId}
        />
        <LinkedDocs row docs={docs ?? []} onManage={() => setManageOpen(true)} />
      </div>
    </TransitShell>
  )
}
