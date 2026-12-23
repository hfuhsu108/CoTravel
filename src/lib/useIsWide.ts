import { useEffect, useState } from 'react'

// 寬版面偵測（RWD）：預設為 lg=1024px 以上，或手機橫放（條件與 tailwind.config.js 的 land: 相同，要一起改）。給需要「依寬窄切行為」的地方用
// （純樣式差異優先用 Tailwind 的 lg: 變體；這個 hook 是給需要 JS 分支的邏輯，
// 例如寬螢幕時行程面板恆顯示、不渲染收合那條）。
const WIDE_QUERY =
  '(min-width: 1024px), ((orientation: landscape) and (min-width: 560px) and (max-height: 500px))'

export function useIsWide(query = WIDE_QUERY): boolean {
  const [isWide, setIsWide] = useState(
    () => typeof window !== 'undefined' && window.matchMedia(query).matches,
  )
  useEffect(() => {
    const mql = window.matchMedia(query)
    const onChange = () => setIsWide(mql.matches)
    setIsWide(mql.matches)
    mql.addEventListener('change', onChange)
    return () => mql.removeEventListener('change', onChange)
  }, [query])
  return isWide
}
