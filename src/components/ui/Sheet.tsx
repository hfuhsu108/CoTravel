import { useEffect, useId, useRef, type ReactNode } from 'react'
import { notifyLayerOpen } from '../../lib/backLayers'
import { useUnsavedGuard } from '../../lib/unsavedGuard'
import Icon from '../Icon'

// 由下滑入的底部 sheet（scrim + 圓角頂），對應 prototype 的 .scrim/.sheet（.grip 把手已拿掉）。
// 以 absolute 定位於最近的 relative 祖先（App 外殼），故須在外殼容器內渲染。
interface SheetProps {
  onClose: () => void
  children: ReactNode
  className?: string
  // 疊在詳情全頁浮層（z-[72]）之上時設 true，用更高 z 避免被遮
  stacked?: boolean
  // 表單已有輸入：點遮罩／Esc 先確認，避免誤觸就丟掉打好的字（空白表單照常一點就關）
  dirty?: boolean
  // 沒有可見標題的 sheet 才需要傳；有 h2/h3 會自動拿來當名稱
  label?: string
  // 上面疊了全頁浮層（如書籤→地點詳情）時設 true：整個 sheet 暫時隱形、不攔點擊與按鍵，但不卸載，
  // 返回時篩選與捲動位置都還在。否則它蓋住底部導覽的遮罩會吃掉第一下點擊（Codex 2026-12-16）
  suspended?: boolean
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

// 給 sheet 內自己的「關閉」鈕共用同一套確認
export function confirmDiscard(dirty: boolean | undefined): boolean {
  return !dirty || window.confirm('內容尚未儲存，確定關閉並捨棄？')
}

// 所有 sheet 右上角的關閉鍵：可點範圍統一 40×40（比照地圖返回鍵），圖示仍 20px。
// 負邊距抵掉多出的內距，叉號右緣對齊內容邊、標題列高度不變（Codex 2026-12-16 量到 24～36px 不一）
export function SheetCloseButton({ onClick, label = '關閉' }: { onClick: () => void; label?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="-my-[6px] -mr-[10px] flex h-10 w-10 flex-none items-center justify-center rounded-full text-ink-3 active:bg-surface-2"
    >
      <Icon name="x" size={20} />
    </button>
  )
}

export default function Sheet({
  onClose,
  children,
  className = '',
  stacked = false,
  dirty = false,
  label,
  suspended = false,
}: SheetProps) {
  const suspendedRef = useRef(suspended)
  suspendedRef.current = suspended
  const dialogRef = useRef<HTMLDivElement>(null)
  const headingId = useId()

  // 讀屏進入視窗時要念出它是什麼：數十個 sheet 的標題寫法各異，由這裡找第一個標題綁上，
  // 不必每個呼叫端各自傳 id。標題可能隨狀態換字（如建立完成），所以每次 render 後重綁。
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog || label) return
    const h = dialog.querySelector<HTMLElement>('h1, h2, h3')
    if (!h) return
    if (!h.id) h.id = headingId
    dialog.setAttribute('aria-labelledby', h.id)
  })
  // 登記到全 App 未存清單：切分頁、返回、推播跳轉、套用更新時一併攔截
  useUnsavedGuard(dirty)
  const dirtyRef = useRef(dirty)
  dirtyRef.current = dirty
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  // 開啟時焦點移進視窗、關閉後還給原按鈕（鍵盤與讀屏使用者才不會留在背景）
  useEffect(() => {
    notifyLayerOpen()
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
      if (!dialog || suspendedRef.current) return
      // 疊多層時只有最上層（DOM 中最後一個看得見的 dialog）處理按鍵。分頁切走後整頁保留在背景
      // （visibility:hidden），那裡開著的面板仍在 DOM 中，不能搶走眼前面板的 Esc／Tab
      const dialogs = Array.from(document.querySelectorAll<HTMLElement>('[data-sheet-dialog]')).filter(
        (d) => getComputedStyle(d).visibility !== 'hidden',
      )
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

  // visibility:hidden 而非卸載或 display:none：捲動位置保留，也自動移出焦點順序與讀屏
  const hiddenStyle = suspended ? ({ visibility: 'hidden' } as const) : undefined
  return (
    <>
      {/* scrim 用 fixed 蓋滿視窗（含底部分頁列）：sheet 開啟時誤觸 nav 切路由會丟表單。
          dialog 仍 absolute 定位於 relative 祖先，位置不變。 */}
      <div
        className={`fixed inset-0 animate-fade bg-[rgba(28,20,52,0.42)] ${stacked ? 'z-[80]' : 'z-[70]'}`}
        style={hiddenStyle}
        onClick={() => {
          if (confirmDiscard(dirtyRef.current)) onClose()
        }}
        aria-hidden="true"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        // 暫停時不算在「最上層」判斷內，蓋在上面的 sheet 才收得到 Esc
        data-sheet-dialog={suspended ? undefined : ''}
        style={hiddenStyle}
        className={`absolute inset-x-0 bottom-0 flex max-h-[92%] flex-col rounded-t-xl bg-surface shadow-3 outline-none animate-slideup ${stacked ? 'z-[81]' : 'z-[71]'} ${className}`}
      >
        {/* 原本是拖曳把手，但實際不能拖下關閉，看了反而以為可以拖：拿掉橫條（使用者 2026-12-16 選定），
            保留同樣 20px 高的留白，內容位置不變；離開一律用右上關閉鍵、遮罩或 Esc */}
        <div className="h-5 flex-none" aria-hidden="true" />
        {children}
      </div>
    </>
  )
}
