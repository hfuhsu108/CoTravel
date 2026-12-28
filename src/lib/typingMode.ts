import { useSyncExternalStore } from 'react'

// 清單正在打字嗎：手機鍵盤已佔掉半個畫面，這時把底部分頁列收起來讓出空間。
// 用模組層小 store 而不是 context：分頁列在清單頁的外層，狀態要往上傳
let typing = false
const listeners = new Set<() => void>()

export function setTyping(on: boolean) {
  if (typing === on) return
  typing = on
  for (const l of listeners) l()
}

export function useTyping(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => typing,
  )
}
