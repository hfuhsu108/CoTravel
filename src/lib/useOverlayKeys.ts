import { useEffect, useRef, type RefObject } from 'react'
import { notifyLayerOpen } from './backLayers'

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

// 自己畫的全頁浮層（不是 Sheet）用：根節點要標 data-sheet-dialog。
// - Esc 只關這一層：在 document 攔下並 stopPropagation，掛在 window 的底層 Sheet 收不到
// - Tab／Shift+Tab 留在這一層：底下的列表或分頁列看不見，焦點跑過去會誤操作
// - 開啟時焦點移進來，關閉後還給原本的入口
export function useOverlayKeys(rootRef: RefObject<HTMLElement | null>, onClose: () => void) {
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    notifyLayerOpen()
    const prev = document.activeElement as HTMLElement | null
    const root = rootRef.current
    if (root && !root.contains(document.activeElement)) root.focus({ preventScroll: true })
    return () => {
      if (prev && document.contains(prev)) prev.focus({ preventScroll: true })
    }
  }, [rootRef])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape' && e.key !== 'Tab') return
      const root = rootRef.current
      // 只看看得見的：切走的分頁保留在背景（visibility:hidden），它開著的浮層不能搶按鍵
      const dialogs = Array.from(document.querySelectorAll<HTMLElement>('[data-sheet-dialog]')).filter(
        (d) => getComputedStyle(d).visibility !== 'hidden',
      )
      if (!root || dialogs[dialogs.length - 1] !== root) return
      e.stopPropagation()
      if (e.key === 'Escape') {
        closeRef.current()
        return
      }
      const nodes = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (n) => n.offsetParent !== null,
      )
      if (nodes.length === 0) {
        e.preventDefault()
        return
      }
      const first = nodes[0]
      const last = nodes[nodes.length - 1]
      const active = document.activeElement
      if (!root.contains(active) || active === root) {
        e.preventDefault()
        ;(e.shiftKey ? last : first).focus()
      } else if (e.shiftKey && active === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && active === last) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [rootRef])
}
