import { useEffect, useRef } from 'react'

// 手機返回鍵一次只關一層（使用者 2026-12-23）：原本返回會直接離開整趟旅程。
// 視窗類（標了 data-sheet-dialog）沿用 Esc 的關閉流程，未存確認與「誰在最上層」不必寫第二套；
// 不是視窗的（地圖小卡、拉到最高的行程面板、清單內頁、設定子頁）用 useBackLayer 登記。
const layers: { close: () => void }[] = []

let onOpen: (() => void) | null = null

// 視窗開啟時呼叫。App 的第一個畫面前面沒有歷史紀錄，按返回會直接關掉 App、攔不到，
// 由 router 先墊一筆（見 router.tsx）
export function notifyLayerOpen() {
  onOpen?.()
}

export function setLayerOpenHandler(fn: (() => void) | null) {
  onOpen = fn
}

export function useBackLayer(active: boolean, close: () => void) {
  const closeRef = useRef(close)
  closeRef.current = close
  useEffect(() => {
    if (!active) return
    const layer = { close: () => closeRef.current() }
    layers.push(layer)
    notifyLayerOpen()
    return () => {
      layers.splice(layers.indexOf(layer), 1)
    }
  }, [active])
}

function dialogOpen(): boolean {
  // 切走的分頁保留在背景（visibility:hidden），它開著的視窗不算
  return Array.from(document.querySelectorAll('[data-sheet-dialog]')).some(
    (d) => getComputedStyle(d).visibility !== 'hidden',
  )
}

export function hasBackLayer(): boolean {
  return layers.length > 0 || dialogOpen()
}

export function closeTopLayer() {
  // 按畫面上的返回鈕會先讓輸入框失焦而存檔；返回鍵不會，要自己補
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  if (dialogOpen()) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  else layers[layers.length - 1]?.close()
}
