import type { ReactNode } from 'react'

// 時間軸卡的零件：機票卡與行程的交通詳情共用，兩邊才不會各長各的（使用者 2026-12-26）。
// 時間欄固定寬：各卡的圓點與地點名上下對齊（帶 +1 的卡不會比較寬）
export function TimelineGrid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-[68px_16px_minmax(0,1fr)] gap-x-[10px]">{children}</div>
}

// 起點或終點一列：時間、圓點、地點
export function TimelineStop({
  time,
  dayShift = 0,
  name,
  tag,
}: {
  time: string
  dayShift?: number // 跨日：時間旁標 +1
  name: string
  tag?: string | null // 航廈
}) {
  return (
    <>
      <div className="num whitespace-nowrap text-right text-lg font-bold leading-[1.35] text-ink">
        {time}
        {dayShift !== 0 && (
          <sup className="ml-[2px] text-xs text-primary-deep">{dayShift > 0 ? `+${dayShift}` : dayShift}</sup>
        )}
      </div>
      <div className="flex justify-center pt-[6px]">
        <span className="h-[13px] w-[13px] rounded-full border-[3px] border-primary bg-white" />
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-[6px] text-base font-extrabold leading-[1.35]">
        <span className="min-w-0 break-words">{name}</span>
        {tag && (
          <span className="num rounded-sm bg-line px-[6px] text-xs font-bold leading-[20px] text-ink-2">{tag}</span>
        )}
      </div>
    </>
  )
}

// 兩站之間：豎線＋右側內容
export function TimelineLeg({ children }: { children: ReactNode }) {
  return (
    <>
      <div />
      <div className="flex justify-center">
        <div className="min-h-[34px] w-[3px] bg-primary-soft" />
      </div>
      {children}
    </>
  )
}
