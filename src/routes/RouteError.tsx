import { useEffect } from 'react'
import { useRouteError } from 'react-router-dom'

// 畫面程式載入失敗或執行出錯時的最後一道：不讓使用者看到英文錯誤或一片空白
export default function RouteError() {
  const error = useRouteError()
  useEffect(() => console.error('[route]', error), [error])
  return (
    <div className="flex h-[100dvh] flex-col items-center justify-center gap-3 bg-bg px-8 text-center">
      <p className="text-base font-bold">這個畫面沒有載入成功</p>
      <p className="text-sm leading-[1.6] text-ink-2">可能是網路不穩或 App 剛更新。你的資料沒有遺失。</p>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="min-h-[44px] rounded-md bg-primary px-5 text-base font-bold text-white"
      >
        重新載入
      </button>
    </div>
  )
}
