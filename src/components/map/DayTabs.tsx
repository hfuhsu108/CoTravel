import { useEffect, useRef, type MutableRefObject } from 'react'
import { useDroppable } from '@dnd-kit/core'
import type { Day } from '../../lib/types'
import { formatDayLabel } from '../../lib/date'
import { todayDayId } from '../../lib/selectedDay'

interface DayTabsProps {
  days: Day[]
  currentDayId: string | null
  dragging: boolean // 是否正在拖拉卡片（拖拉時 tab 變放置目標、顯示提示）
  onSelect: (dayId: string) => void
}

// 橫向 Day 分頁（選中主色實心）。拖拉卡片時每顆成為放置目標 → 放開＝把項目移到該天。
export default function DayTabs({ days, currentDayId, dragging, onSelect }: DayTabsProps) {
  const activeRef = useRef<HTMLButtonElement | null>(null)
  const scrollerRef = useRef<HTMLDivElement | null>(null)
  const todayId = todayDayId(days)

  // 長旅程選到後段日期時，選取日常落在可視範圍外——只捲日期列本身
  // （不用 scrollIntoView：它會連帶捲動外層容器，把地圖版面推歪）
  useEffect(() => {
    const el = activeRef.current
    const sc = scrollerRef.current
    if (!el || !sc) return
    const left = el.offsetLeft // scroller 為 relative → offsetLeft 即在捲動內容中的位置
    if (left < sc.scrollLeft) sc.scrollLeft = left - 8
    else if (left + el.offsetWidth > sc.scrollLeft + sc.clientWidth)
      sc.scrollLeft = left + el.offsetWidth - sc.clientWidth + 8
  }, [currentDayId, days.length])

  return (
    <div className="flex items-stretch gap-[7px] pt-3">
      {/* 「回今天」放在捲動區外，看後段日期時也不會被捲走 */}
      {todayId && todayId !== currentDayId && !dragging && (
        <button
          type="button"
          onClick={() => onSelect(todayId)}
          className="mb-1 flex flex-none items-center rounded-[13px] bg-white/90 px-[11px] text-[12.5px] font-bold text-primary-deep shadow-1 backdrop-blur-[4px]"
        >
          回今天
        </button>
      )}
      <div
        ref={scrollerRef}
        className="relative flex min-w-0 flex-1 gap-[7px] overflow-x-auto px-[2px] pb-1 [scrollbar-width:none]"
      >
        {days.map((d) => (
          <DayTab
            key={d.id}
            day={d}
            active={d.id === currentDayId}
            dragging={dragging}
            onSelect={() => onSelect(d.id)}
            activeRef={d.id === currentDayId ? activeRef : undefined}
          />
        ))}
      </div>
    </div>
  )
}

function DayTab({
  day,
  active,
  dragging,
  onSelect,
  activeRef,
}: {
  day: Day
  active: boolean
  dragging: boolean
  onSelect: () => void
  activeRef?: MutableRefObject<HTMLButtonElement | null>
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `day:${day.id}` })
  const highlight = dragging && isOver
  return (
    <button
      ref={(el) => {
        setNodeRef(el)
        if (activeRef) activeRef.current = el
      }}
      type="button"
      onClick={onSelect}
      aria-pressed={active}
      className={`flex flex-none flex-col items-center rounded-[13px] px-[13px] py-[7px] text-[13px] font-bold leading-[1.25] shadow-1 backdrop-blur-[4px] transition-all ${
        active ? 'bg-primary text-white' : 'bg-white/90 text-ink-2'
      } ${highlight ? 'ring-2 ring-primary ring-offset-1 scale-105' : ''} ${
        dragging && !active ? 'ring-1 ring-primary/40' : ''
      }`}
    >
      <span className="num">Day {day.day_index}</span>
      {/* 選取時是紫底白字，再降透明度只剩 4.07:1；未選取的 ink-2 本身已夠淡 */}
      <span className="num text-[10.5px] font-semibold">{formatDayLabel(day.date)}</span>
    </button>
  )
}
