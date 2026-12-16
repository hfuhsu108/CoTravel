import type { KeyboardEvent, ReactNode } from 'react'
import type { Document, Lodging } from '../../lib/types'
import { isDateOutsideTrip } from '../../lib/scheduleWarnings'
import { daysBetween, formatDateParen } from '../../lib/date'
import Icon from '../Icon'

interface LodgingCardProps {
  lodging: Lodging
  docs: Document[] // 連結的訂房單／文件（DocsTab 統一載入）
  tripStart: string | null // 旅程起訖（日期防呆）
  tripEnd: string | null
  onEdit: () => void // 點整張卡＝編輯（刪除、管理連結都在表單裡）
  onViewDoc: (doc: Document) => void
  onAddDoc: () => void // 還沒有訂房單時的「＋訂房單」
  readOnly?: boolean // 離線：寫入不會成功，點卡片不開編輯
}

// 住宿時間軸卡（和航班卡同一套）：左欄日期(星期)、右欄入住／退房、中段晚數。
// 不放入住退房時間、不放訂房代號（使用者定案）；訂房單縮成一顆鈕。
export default function LodgingCard({
  lodging,
  docs,
  tripStart,
  tripEnd,
  onEdit,
  onViewDoc,
  onAddDoc,
  readOnly = false,
}: LodgingCardProps) {
  const n = Math.max(0, daysBetween(lodging.check_in, lodging.check_out))
  const dateOutside =
    isDateOutsideTrip(lodging.check_in, tripStart, tripEnd) || isDateOutsideTrip(lodging.check_out, tripStart, tripEnd)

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
      aria-label={readOnly ? undefined : `編輯住宿 ${lodging.name}`}
      onClick={readOnly ? undefined : onEdit}
      onKeyDown={readOnly ? undefined : onKey}
      className={`rounded-lg bg-surface p-4 shadow-1 ${readOnly ? '' : 'cursor-pointer transition active:scale-[0.99]'}`}
    >
      {/* 日期欄固定寬（容得下 12/31(日)）：各卡圓點上下對齊 */}
      <div className="grid grid-cols-[86px_16px_minmax(0,1fr)] gap-x-[10px]">
        <DateCell>{formatDateParen(lodging.check_in)}</DateCell>
        <Dot />
        <div className="flex min-w-0 flex-wrap items-center gap-[6px] text-[15px] font-extrabold leading-[1.45]">
          <Tag>入住</Tag>
          <span className="min-w-0 break-words">{lodging.name}</span>
        </div>

        <div />
        <div className="flex justify-center">
          <div className="min-h-[30px] w-[3px] bg-primary-soft" />
        </div>
        <div className="flex items-center gap-[6px] py-[6px] text-[13px] font-bold text-ink-2">
          <Icon name="bed" size={14} className="text-primary" />
          <span className="num">{n} 晚</span>
        </div>

        <DateCell>{formatDateParen(lodging.check_out)}</DateCell>
        <Dot />
        <div className="flex items-center leading-[1.45]">
          <Tag muted>退房</Tag>
        </div>
      </div>

      {dateOutside && (
        <div className="mt-3 rounded-md bg-warn-soft px-3 py-2 text-[12.5px] font-semibold text-warn-ink">
          住宿日期不在旅程日期範圍內
        </div>
      )}

      {lodging.notes && (
        <div className="mt-3 rounded-md bg-surface-2 px-3 py-2 text-[13px] leading-[1.5] text-ink-2">
          {lodging.notes}
        </div>
      )}

      {docs.length > 0 ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            // 多份時開第一份；其餘在編輯表單「已連結的文件」裡管
            onViewDoc(docs[0])
          }}
          className="mt-3 inline-flex min-h-[40px] items-center gap-[6px] rounded-[10px] bg-primary-soft px-3 text-[13px] font-bold text-primary-deep active:scale-[0.98]"
        >
          <Icon name="attach" size={14} /> 查看訂房單
          {docs.length > 1 && <span className="num font-semibold">（共 {docs.length} 份）</span>}
        </button>
      ) : (
        !readOnly && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onAddDoc()
            }}
            className="mt-3 inline-flex min-h-[40px] items-center gap-[6px] rounded-[10px] border border-dashed border-line-strong bg-white px-3 text-[13px] font-bold text-ink-3 active:scale-[0.98]"
          >
            <Icon name="plus" size={13} /> 訂房單
          </button>
        )
      )}
    </div>
  )
}

function DateCell({ children }: { children: ReactNode }) {
  return (
    <div className="num whitespace-nowrap text-right text-[16px] font-bold leading-[1.45] text-ink">{children}</div>
  )
}

function Dot() {
  return (
    <div className="flex justify-center pt-[6px]">
      <span className="h-[13px] w-[13px] rounded-full border-[3px] border-primary bg-white" />
    </div>
  )
}

function Tag({ children, muted = false }: { children: ReactNode; muted?: boolean }) {
  return (
    <span
      className={`flex-none rounded-[6px] px-[7px] text-[12px] font-bold leading-[20px] ${
        muted ? 'bg-line text-ink-2' : 'bg-primary-soft text-primary-deep'
      }`}
    >
      {children}
    </span>
  )
}
