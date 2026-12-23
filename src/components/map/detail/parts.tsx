import type { ReactNode } from 'react'
import Icon, { type IconName } from '../../Icon'

// 詳情頁共用零件（對照 design_handoff/screens-main.jsx 的 DetailHead / InfoRow）。

export function DetailHead({
  title,
  sub,
  badge,
}: {
  title: ReactNode
  sub?: ReactNode
  badge?: ReactNode
}) {
  return (
    <div className="mb-[14px]">
      {badge}
      <h1 className="mt-[6px] text-2xl font-bold tracking-[-0.02em]">{title}</h1>
      {sub && <div className="mt-[5px] text-sm text-ink-2">{sub}</div>}
    </div>
  )
}

export function InfoRow({
  icon,
  label,
  value,
}: {
  icon: IconName
  label: string
  value: ReactNode
}) {
  return (
    <div className="flex items-center gap-3 border-b border-line py-3">
      <span className="flex w-[19px] flex-none justify-center text-ink-3">
        <Icon name={icon} size={17} />
      </span>
      <span className="w-[46px] flex-none text-sm font-bold text-ink-3">{label}</span>
      <span className="min-w-0 flex-1 break-words text-base">{value}</span>
    </div>
  )
}

// 收成一行的欄位：左邊名稱、中間現況，點整列才展開編輯。
// empty＝還沒有內容，右側改用加號，看得出按下去是新增
export function DetailRow({
  icon,
  label,
  summary,
  empty = false,
  alert = false,
  open,
  onToggle,
  children,
}: {
  icon: IconName
  label: string
  summary: string
  empty?: boolean
  alert?: boolean
  open: boolean
  onToggle: () => void
  children: ReactNode
}) {
  return (
    <div className="border-b border-line">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex min-h-[50px] w-full items-center gap-3 text-left active:bg-surface-2"
      >
        <span className="flex w-[19px] flex-none justify-center text-ink-3">
          <Icon name={icon} size={17} />
        </span>
        <span className="w-[46px] flex-none text-sm font-bold text-ink-3">{label}</span>
        <span
          className={`min-w-0 flex-1 truncate text-base ${
            alert ? 'font-bold text-danger-ink' : empty ? 'text-ink-3' : ''
          }`}
        >
          {summary}
        </span>
        <Icon
          name={empty && !open ? 'plus' : 'chevD'}
          size={14}
          className={`mr-1 flex-none text-ink-3 ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open && <div className="pb-4 pt-1">{children}</div>}
    </div>
  )
}

export function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <div className="font-round text-xs font-bold uppercase tracking-[0.14em] text-ink-3">
      {children}
    </div>
  )
}
