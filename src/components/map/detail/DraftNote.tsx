import Icon from '../../Icon'

// 自動儲存失敗的欄位提示：留在欄位旁（不像頁頂錯誤 4 秒就消失），並可重試或改回已存值
export default function DraftNote({
  text,
  onRetry,
  onDiscard,
  retryLabel = '重試',
  discardLabel = '改回已存',
}: {
  text: string
  onRetry: () => void
  onDiscard: () => void
  retryLabel?: string
  discardLabel?: string
}) {
  return (
    <div role="alert" className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-pink-soft px-3 py-2 text-sm font-bold text-danger-ink">
      <span className="flex min-w-0 items-start gap-[6px]">
        <Icon name="warn" size={13} className="mt-[3px] flex-none text-danger" />
        <span className="min-w-0 whitespace-pre-wrap break-words">{text}</span>
      </span>
      <span className="flex gap-3">
        <button type="button" onClick={onRetry} className="underline underline-offset-2">
          {retryLabel}
        </button>
        <button type="button" onClick={onDiscard} className="text-ink-2 underline underline-offset-2">
          {discardLabel}
        </button>
      </span>
    </div>
  )
}
