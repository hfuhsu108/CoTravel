import Icon, { type IconName } from '../Icon'

// 空畫面統一格式：圖示＋主句＋說明＋就近的下一步按鈕（使用者 2026-12-16 選定）。
// 樣式比照文件匣原有的空分類畫面，取代設計稿的斜紋佔位框——那個框在產品裡看起來像圖片沒載入。
export default function EmptyState({
  icon,
  title,
  hint,
  action,
  className = 'py-10',
}: {
  icon: IconName
  title: string
  hint?: string
  action?: { label: string; icon: IconName; onClick: () => void }
  className?: string
}) {
  return (
    <div className={`flex flex-col items-center gap-2 px-5 text-center ${className}`}>
      <div className="flex h-20 w-20 items-center justify-center rounded-full bg-primary-soft text-primary-deep">
        <Icon name={icon} size={34} />
      </div>
      <h3 className="mt-2 text-[17px] font-bold">{title}</h3>
      {hint && <p className="max-w-[260px] text-[14px] leading-[1.5] text-ink-3">{hint}</p>}
      {action && (
        <button
          type="button"
          onClick={action.onClick}
          className="mt-2 inline-flex items-center gap-2 rounded-md bg-primary-soft px-5 py-[13px] font-bold text-primary-deep active:scale-[0.98]"
        >
          <Icon name={action.icon} size={17} /> {action.label}
        </button>
      )}
    </div>
  )
}
