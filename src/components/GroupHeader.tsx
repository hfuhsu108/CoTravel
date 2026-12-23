import Icon, { type IconName } from './Icon'

// 旅程分組標題：圖示 + 標題 + 數量（過往組可摺疊，整列都能點）。
interface GroupHeaderProps {
  icon: IconName
  title: string
  count: number
  color: string
  collapsible?: boolean
  open?: boolean
  onToggle?: () => void
}

export default function GroupHeader({
  icon,
  title,
  count,
  color,
  collapsible = false,
  open = false,
  onToggle,
}: GroupHeaderProps) {
  const content = (
    <>
      <span className="flex" style={{ color }}>
        <Icon name={icon} size={18} />
      </span>
      <span className="text-base font-bold">{title}</span>
      <span className="num text-sm font-bold text-ink-2">{count}</span>
    </>
  )
  if (!collapsible) return <h2 className="mx-1 mb-2 mt-5 flex items-center gap-[9px]">{content}</h2>
  return (
    <h2 className="mx-1 mb-2 mt-3">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex min-h-[48px] w-full items-center gap-[9px] text-left"
      >
        {content}
        <Icon
          name="chevD"
          size={14}
          className={`ml-auto mr-1 text-ink-2 transition-transform duration-200 ${open ? '' : '-rotate-90'}`}
        />
      </button>
    </h2>
  )
}
