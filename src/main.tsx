import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router-dom'
import { router } from './router'
import './index.css'

// 部署新版後，開著的舊頁面要載入的分頁程式可能已不存在：重新整理一次就會拿到新版。
// 一分鐘內只重整一次，免得真的斷線時一直重來（之後由 RouteError 顯示重新載入鈕）。
window.addEventListener('vite:preloadError', (e) => {
  const KEY = 'cotravel:chunkReloadAt'
  const last = Number(sessionStorage.getItem(KEY) ?? 0)
  if (!navigator.onLine || Date.now() - last < 60_000) return
  sessionStorage.setItem(KEY, String(Date.now()))
  e.preventDefault()
  window.location.reload()
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
