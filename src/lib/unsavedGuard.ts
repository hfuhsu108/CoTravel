import { useEffect, useId } from 'react'

// 全 App 共用的「尚未儲存」登記處：表單、清單各自登記自己是否有未存內容，
// 切分頁、瀏覽器返回、推播跳轉、套用新版前都問同一個地方（見 router.tsx 的 useBlocker）。
// 用模組層 Set 而非 Context：攔截點（useBlocker 的判斷函式、SW 訊息、更新鈕）都在元件樹外層，
// 判斷時只需要讀「當下」狀態，不必觸發重新渲染。
const dirtyOwners = new Set<string>()

export function useUnsavedGuard(dirty: boolean) {
  const id = useId()
  useEffect(() => {
    if (!dirty) return
    dirtyOwners.add(id)
    return () => {
      dirtyOwners.delete(id)
    }
  }, [dirty, id])
}

export function hasUnsaved(): boolean {
  return dirtyOwners.size > 0
}

// 有未存內容時詢問；沒有就直接放行
export function confirmLeaveIfUnsaved(): boolean {
  return !hasUnsaved() || window.confirm('有尚未儲存的內容，離開後會遺失。確定離開？')
}
