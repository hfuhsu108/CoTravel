import { useEffect, useRef, type ReactNode } from 'react'
import { useUnsavedGuard } from '../../lib/unsavedGuard'

// 由下滑入的底部 sheet（scrim + 圓角頂 + 把手），對應 prototype 的 .scrim/.sheet/.grip。
// 以 absolute 定位於最近的 relative 祖先（App 外殼），故須在外殼容器內渲染。
interface SheetProps {
  onClose: () => void
  children: ReactNode
  className?: string
  // 疊在詳情全頁浮層（z-[72]）之上時設 true，用更高 z 避免被遮
  stacked?: boolean
  // 表單已有輸入：點遮罩／Esc 先確認，避免誤觸就丟掉打好的字（空白表單照常一點就關）
  dirty?: boolean
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

// 給 sheet 內自己的「關閉」鈕共用同一套確認
export function confirmDiscard(dirty: boolean | undefined): boolean {
  return !dirty || window.confirm('內容尚未儲存，確定關閉並捨棄？')
}

export default function Sheet({
  onClose,
  children,
  className = '',
  stacked = false,
  dirty = false,
}: SheetProps) {
  const dialogRef = useRef<HTMLDivElement>(null)
  // 登記到全 App 未存清單：切分頁、返回、推播跳轉、套用更新時一併攔截
  useUnsavedGuard(dirty)
  const dirtyRef = useRef(dirty)
  dirtyRef.current = dirty
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  // 開啟時焦點移進視窗、關閉後還給原按鈕（鍵盤與讀屏使用者才不會留在背景）
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    const dialog = dialogRef.current
    if (dialog && !dialog.contains(document.activeElement)) dialog.focus({ preventScroll: true })
    return () => {
      if (prev && document.contains(prev)) prev.focus({ preventScroll: true })
    }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const dialog = dialogRef.current
      if (!dialog) return
      // 疊多層時只有最上層（DOM 中最後一個 dialog）處理按鍵
      const dialogs = document.querySelectorAll('[data-sheet-dialog]')
      if (dialogs[dialogs.length - 1] !== dialog) return
      if (e.key === 'Escape') {
        if (confirmDiscard(dirtyRef.current)) closeRef.current()
        return
      }
      if (e.key !== 'Tab') return
      const nodes = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (n) => n.offsetParent !== null,
      )
      if (nodes.length === 0) {
        e.preventDefault()
        return
      }
      const first = nodes[0]
      const last = nodes[nodes.length - 1]
      const active = document.activeElement
      if (e.shiftKey && (active === first || active === dialog)) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && active === last) {
        e.preventDefault()
        first.focus()
      } else if (!dialog.contains(active)) {
        e.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <>
      {/* scrim 用 fixed 蓋滿視窗（含底部分頁列）：sheet 開啟時誤觸 nav 切路由會丟表單。
          dialog 仍 absolute 定位於 relative 祖先，位置不變。 */}
      <div
        className={`fixed inset-0 animate-fade bg-[rgba(28,20,52,0.42)] ${stacked ? 'z-[80]' : 'z-[70]'}`}
        onClick={() => {
          if (confirmDiscard(dirtyRef.current)) onClose()
        }}
        aria-hidden="true"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        data-sheet-dialog=""
        className={`absolute inset-x-0 bottom-0 flex max-h-[92%] flex-col rounded-t-[28px] bg-surface shadow-3 outline-none animate-slideup ${stacked ? 'z-[81]' : 'z-[71]'} ${className}`}
      >
        <div className="mx-auto mb-1 mt-[11px] h-[5px] w-[42px] flex-none rounded-full bg-line-strong" />
        {children}
      </div>
    </>
  )
}
