import { createContext, useContext } from 'react'

// 旅程內四個分頁切走後保留在背景、不卸載（切回來不必重抓、不再整頁「載入中」）。
// 原本靠「卸載」做的離開清理（如清掉沒填東西的新清單）改看這個值由 true 變 false。
export const TabActiveContext = createContext(true)

export function useTabActive(): boolean {
  return useContext(TabActiveContext)
}
