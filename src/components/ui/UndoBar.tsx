import { useEffect } from 'react'

interface UndoBarProps {
  message: string
  onUndo?: () => void // 沒有給＝只告知結果
  onDismiss: () => void
  // 顯示秒數：連續整理時每刪一筆都彈確認框太煩，改成刪了先生效、給一小段時間反悔
  seconds?: number
}

// 底部浮出的操作結果，多半附「復原」。用 role="status"：報讀器會念出，但不搶焦點打斷連續操作。
export default function UndoBar({ message, onUndo, onDismiss, seconds = 6 }: UndoBarProps) {
  useEffect(() => {
    const t = window.setTimeout(onDismiss, seconds * 1000)
    return () => window.clearTimeout(t)
  }, [message, onDismiss, seconds])

  return (
    <div
      role="status"
      className="pointer-events-auto mx-auto flex w-[calc(100%-32px)] max-w-[420px] items-center gap-3 rounded-md bg-ink px-4 py-[10px] text-sm text-white shadow-3"
    >
      <span className="min-w-0 flex-1 truncate">{message}</span>
      {onUndo && (
        <button
          type="button"
          onClick={onUndo}
          className="tap flex-none rounded-sm px-2 py-1 font-bold text-primary-soft active:bg-white/10"
        >
          復原
        </button>
      )}
    </div>
  )
}
