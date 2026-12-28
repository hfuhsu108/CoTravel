import { lazy, Suspense, useEffect, useState, type ComponentType } from 'react'
import { NavLink, Outlet, useLocation, useParams } from 'react-router-dom'
import Icon, { type IconName } from '../components/Icon'
import ActivityBanner from '../components/ActivityBanner'
import ClaimPersonSheet from '../components/ClaimPersonSheet'
import { useAuth } from '../lib/auth'
import { TripRealtimeProvider } from '../lib/tripRealtime'
import { TabActiveContext } from '../lib/tabActive'
import { useTyping } from '../lib/typingMode'

// 四個分頁各自下載：先看到的那頁不必等其他三頁的程式
const MapTab = lazy(() => import('./tabs/MapTab'))
const DocsTab = lazy(() => import('./tabs/DocsTab'))
const ChecklistsTab = lazy(() => import('./tabs/ChecklistsTab'))
const SettingsTab = lazy(() => import('./tabs/SettingsTab'))

type TabKey = 'map' | 'docs' | 'lists' | 'settings'
const VIEWS: Record<TabKey, ComponentType> = {
  map: MapTab,
  docs: DocsTab,
  lists: ChecklistsTab,
  settings: SettingsTab,
}
const ALL_TABS = Object.keys(VIEWS) as TabKey[]
// 進入旅程後多久在背景預先載入其他分頁：讓眼前這頁先抓完資料、先畫出來
const PRELOAD_DELAY_MS = 1000

// 切分頁原本會卸載舊頁、新頁重抓全部資料並整頁「載入中」0.5～2 秒（muse 回報，使用者要求 0.1 秒內）。
// 改為開過的分頁都保留在背景（visibility:hidden，不卸載）：切回來 0 等待，即時同步照常更新背景分頁；
// 第一次去的分頁靠背景預先載入。地圖用 visibility 而非 display:none 隱藏，Google 地圖才量得到尺寸。
function KeepAliveTabs() {
  const { pathname } = useLocation()
  const seg = pathname.split('/')[3] ?? ''
  const active = seg in VIEWS ? (seg as TabKey) : null
  const [mounted, setMounted] = useState<TabKey[]>(() => (active ? [active] : []))
  const shown = active && !mounted.includes(active) ? [...mounted, active] : mounted

  useEffect(() => {
    if (active && !mounted.includes(active)) setMounted((m) => (m.includes(active) ? m : [...m, active]))
  }, [active, mounted])
  useEffect(() => {
    const t = window.setTimeout(() => setMounted(ALL_TABS), PRELOAD_DELAY_MS)
    return () => window.clearTimeout(t)
  }, [])

  return (
    <>
      {/* 不是四個分頁之一（index 導向、舊 packing 路徑）時交給路由處理 */}
      {!active && <Outlet />}
      {ALL_TABS.filter((k) => shown.includes(k)).map((k) => {
        const View = VIEWS[k]
        const on = k === active
        return (
          <div key={k} className={`absolute inset-0 ${on ? '' : 'pointer-events-none invisible'}`}>
            <TabActiveContext.Provider value={on}>
              <Suspense
                fallback={<div className="flex h-full items-center justify-center text-ink-3">載入中…</div>}
              >
                <View />
              </Suspense>
            </TabActiveContext.Provider>
          </div>
        )
      })}
    </>
  )
}

// 畫面 2 外殼：主畫面，底部四分頁（地圖 / 文件 / 清單 / 設定）。內容由各 tab 子路由填入。
// 通用標題列移除——地圖分頁是全幅地圖、有自己的浮層頂列（返回/旅程名/頭像/鈴鐺）。
// Realtime 訂閱掛在這層：分頁切換不重建 channel，banner 三分頁皆可見。
const tabs: { to: string; label: string; icon: IconName }[] = [
  { to: 'map', label: '地圖', icon: 'map' },
  { to: 'docs', label: '文件', icon: 'doc' },
  { to: 'lists', label: '清單', icon: 'checklist' },
  { to: 'settings', label: '設定', icon: 'gear' },
]

export default function TripMain() {
  const { tripId = '' } = useParams()
  const { user, offlineUser } = useAuth()
  const typing = useTyping()

  return (
    // 離線時 user 為 null，退用 offlineUser.id 讓 realtime/頭像仍認得「我」
    // key＝tripId：從頂列「切換旅程」換到別趟時整個旅程畫面重建，各分頁不殘留上一趟的狀態
    <TripRealtimeProvider key={tripId} tripId={tripId} meId={user?.id ?? offlineUser?.id ?? ''}>
      {/* 窄螢幕：上內容 + 下分頁列（col-reverse 讓 DOM 先放 nav 仍顯示在下）。
          寬螢幕與手機橫放：左側直立 nav rail + 右側內容（row）。 */}
      <div className="flex h-full flex-col-reverse lg:flex-row land:flex-row land:pl-[env(safe-area-inset-left)] land:pr-[env(safe-area-inset-right)]">
        {/* 分頁導覽：窄=底部列、寬=左側 rail（z 低於地圖浮層/側欄/詳情） */}
        <nav
          // 清單打字時收起底部列；側邊的直式導覽不佔高度，維持顯示
          className={`z-10 flex-none border-line bg-surface border-t px-[10px] pb-[env(safe-area-inset-bottom)] lg:w-[80px] lg:flex-col lg:gap-1 lg:border-r lg:border-t-0 lg:px-2 lg:pb-4 lg:pt-5 land:w-16 land:flex-col land:gap-0 land:border-r land:border-t-0 land:px-1 land:py-0 ${
            typing ? 'hidden lg:flex land:flex' : 'flex'
          }`}
        >
          {tabs.map((tab) => (
            <NavLink
              key={tab.to}
              to={tab.to}
              className={({ isActive }) =>
                `flex h-[60px] flex-1 flex-col items-center justify-center gap-[2px] rounded-md text-xs font-bold leading-[1.3] lg:h-auto lg:flex-none lg:gap-1 lg:py-[6px] lg:leading-normal land:h-auto land:flex-1 land:py-0 ${
                  isActive ? 'text-primary-deep' : 'text-ink-3'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <span
                    className={`flex h-[28px] w-[46px] items-center justify-center rounded-md transition-colors ${
                      isActive ? 'bg-primary-soft' : ''
                    }`}
                  >
                    <Icon name={tab.icon} size={22} />
                  </span>
                  {tab.label}
                </>
              )}
            </NavLink>
          ))}
        </nav>

        {/* 各分頁自管捲動；地圖分頁需全幅，故這裡 overflow-hidden + relative 供浮層定位 */}
        <main className="relative flex-1 overflow-hidden">
          <KeepAliveTabs />
          <ActivityBanner />
        </main>
        {/* 旅伴剛用邀請碼加入：選自己是哪個名額 */}
        <ClaimPersonSheet />
      </div>
    </TripRealtimeProvider>
  )
}
