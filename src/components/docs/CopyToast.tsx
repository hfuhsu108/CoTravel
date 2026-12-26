import { useEffect, useRef, useState } from 'react'
import Icon from '../Icon'

// 複製訂位代號＋頂部短提示：文件頁與行程的航班詳情共用
export function useCopyCode() {
  const [copied, setCopied] = useState<string | null>(null)
  const timerRef = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timerRef.current), [])

  async function copyCode(code: string) {
    let msg: string
    try {
      await navigator.clipboard.writeText(code)
      msg = `已複製 ${code}`
    } catch {
      // 剪貼簿被瀏覽器拒絕（非 https、權限）：代號字可長按選取
      msg = '無法自動複製，請長按代號選取'
    }
    setCopied(msg)
    window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => setCopied(null), 1800)
  }

  return { copied, copyCode }
}

export function CopyToast({ message }: { message: string | null }) {
  if (!message) return null
  return (
    <div
      role="status"
      className="pointer-events-none fixed inset-x-0 top-[max(16px,env(safe-area-inset-top))] z-[60] flex justify-center px-4"
    >
      <span className="inline-flex items-center gap-[6px] rounded-md bg-ink px-4 py-[9px] text-sm font-bold text-white shadow-3">
        <Icon name="check" size={14} /> {message}
      </span>
    </div>
  )
}
