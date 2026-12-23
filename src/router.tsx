import { lazy, Suspense, useEffect } from 'react'
import {
  createHashRouter,
  Navigate,
  Outlet,
  useBlocker,
  useLocation,
  useNavigate,
  useParams,
} from 'react-router-dom'
import { hasUnsaved } from './lib/unsavedGuard'
import { closeTopLayer, hasBackLayer, setLayerOpenHandler } from './lib/backLayers'
import { AuthProvider, RequireAuth } from './lib/auth'
import { PwaProvider } from './lib/pwa/PwaProvider'
import PwaUpdateBanner from './components/PwaUpdateBanner'
import Login from './routes/Login'
import TripList from './routes/TripList'
import RouteError from './routes/RouteError'

// 旅程內頁（地圖、拖拉、時區資料）佔程式的大半，登入與旅程列表用不到：分開下載，首頁才快
const TripMain = lazy(() => import('./routes/TripMain'))
const Legal = lazy(() => import('./routes/Legal'))

// App 外殼：以 AuthProvider 包裹全站。
// 旅程內頁（/trips/:id/...）走寬版（寬螢幕＝地圖左側常駐 + 行程右欄，見 MapTab）；
// 其餘（登入、旅程列表）維持手機寬度置中欄（桌面兩側留白、手機滿版）。
function AppRoot() {
  const location = useLocation()
  const { pathname } = location
  const wideRoute = /^\/trips\/[^/]+/.test(pathname)

  const navigate = useNavigate()

  // 推播點擊時若 App 已開著，SW 會送 open-hash 過來（見 public/push-handler.js）。
  // 走 router.navigate 而非直接改 hash，才會經過下方的未存內容攔截。
  useEffect(() => {
    const sw = navigator.serviceWorker
    if (!sw) return
    function onMessage(e: MessageEvent) {
      const data = e.data as { type?: string; hash?: string } | null
      if (data?.type === 'open-hash' && typeof data.hash === 'string' && data.hash.startsWith('#/')) {
        navigate(data.hash.slice(1))
      }
    }
    sw.addEventListener('message', onMessage)
    return () => sw.removeEventListener('message', onMessage)
  }, [navigate])

  // 第一個畫面前面沒有歷史紀錄：開視窗時先墊一筆，返回鍵才關得到視窗而不是整個 App
  useEffect(() => {
    setLayerOpenHandler(() => {
      const idx = (window.history.state as { idx?: number } | null)?.idx
      if (idx === 0) navigate(location)
    })
    return () => setLayerOpenHandler(null)
  }, [navigate, location])

  // 切分頁、瀏覽器返回、推播跳轉：有未存內容先問（登記見 lib/unsavedGuard）
  // 不攔兩種：REPLACE＝<Navigate replace> 等自動導向（使用者剛同意離開，不可再問一次）；
  // 非 router 建立的歷史紀錄（history.state 無 idx，如手改網址）——router 退不回去，
  // 攔了會反覆進入 blocked 狀態連續跳確認框
  const blocker = useBlocker(({ currentLocation, nextLocation, historyAction }) => {
    const idx = (window.history.state as { idx?: number } | null)?.idx
    // 有視窗開著時，返回只關最上面那層
    if (historyAction === 'POP' && typeof idx === 'number' && hasBackLayer()) return true
    if (!hasUnsaved() || currentLocation.pathname === nextLocation.pathname) return false
    // 同一趟旅程內切分頁：分頁保留在背景不卸載，未存內容還在，切回來就看得到，不必問
    const tripOf = (p: string) => /^\/trips\/([^/]+)\//.exec(p)?.[1]
    const fromTrip = tripOf(currentLocation.pathname)
    if (fromTrip && fromTrip === tripOf(nextLocation.pathname)) return false
    if (historyAction === 'REPLACE') return false
    if (historyAction === 'POP' && typeof idx !== 'number') return false
    return true
  })
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    if (hasBackLayer()) {
      blocker.reset()
      closeTopLayer()
      return
    }
    if (window.confirm('有尚未儲存的內容，離開後會遺失。確定離開？')) blocker.proceed()
    else blocker.reset()
  }, [blocker])

  // 關分頁、重新整理：瀏覽器只允許顯示它自己的通用提示
  useEffect(() => {
    function onBeforeUnload(e: BeforeUnloadEvent) {
      if (!hasUnsaved()) return
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [])

  return (
    <PwaProvider>
      <AuthProvider>
        <div className="flex h-[100dvh] flex-col">
          <PwaUpdateBanner />
          <div
            className={`relative min-h-0 w-full flex-1 overflow-hidden bg-bg ${
              wideRoute ? '' : 'mx-auto max-w-[480px]'
            }`}
          >
            <Suspense
              fallback={<div className="flex h-full items-center justify-center text-ink-3">載入中…</div>}
            >
              <Outlet />
            </Suspense>
          </div>
        </div>
      </AuthProvider>
    </PwaProvider>
  )
}

// 舊版提醒推播的網址是 #/trip/:id（少了 s），已送出的通知仍會帶這個路徑
function LegacyTripRedirect() {
  const { tripId } = useParams()
  return <Navigate to={`/trips/${tripId}/map`} replace />
}

// HashRouter：GitHub Pages 子路徑下重新整理不會 404（見 docs/02 決策 5）。
// /login 公開；/trips* 需登入（RequireAuth 守衛，未登入導回 /login）。
export const router = createHashRouter([
  {
    element: <AppRoot />,
    errorElement: <RouteError />,
    children: [
      { index: true, element: <Navigate to="/login" replace /> },
      { path: 'login', element: <Login /> },
      { path: 'terms', element: <Legal kind="terms" /> },
      { path: 'privacy', element: <Legal kind="privacy" /> },
      {
        element: <RequireAuth />,
        children: [
          { path: 'trips', element: <TripList /> },
          { path: 'trip/:tripId', element: <LegacyTripRedirect /> },
          {
            path: 'trips/:tripId',
            element: <TripMain />,
            children: [
              { index: true, element: <Navigate to="map" replace /> },
              // 四個分頁由 TripMain 自己掛載並保留在背景（切分頁不重抓），路由只負責網址比對
              { path: 'map' },
              { path: 'docs' },
              { path: 'lists' },
              // 舊路徑：已安裝的 PWA 捷徑/書籤可能還指向 packing
              { path: 'packing', element: <Navigate to="../lists" replace /> },
              { path: 'settings' },
            ],
          },
        ],
      },
      { path: '*', element: <Navigate to="/login" replace /> },
    ],
  },
])
