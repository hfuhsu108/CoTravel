import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import Icon from './Icon'
import Avatar from './Avatar'
import NotificationsSheet from './NotificationsSheet'
import Sheet, { SheetCloseButton } from './ui/Sheet'
import { useAuth } from '../lib/auth'
import { useTripRealtime } from '../lib/tripRealtime'
import { listMyTrips } from '../lib/api'
import { loadTripsCache } from '../lib/offline/tripsCache'
import { formatRange } from '../lib/date'
import { memberName } from '../lib/people'
import type { Trip } from '../lib/types'

// 旅程內四個分頁共用的頂列（使用者 2026-12-17 選定方案丙）：
// 左＝「旅程名 ▾」，按下去開「切換旅程」面板（不再像返回鍵一按就離開旅程）；右＝兩人頭像＋最近改動。
// floating＝地圖分頁浮在地圖上的版本（白底卡片），page＝文件／清單／設定頁頁名上方的版本。
export default function TripHeader({ variant }: { variant: 'page' | 'floating' }) {
  const { user, offlineUser } = useAuth()
  const meId = user?.id ?? offlineUser?.id ?? ''
  const rt = useTripRealtime()
  const [switcherOpen, setSwitcherOpen] = useState(false)
  const [notifOpen, setNotifOpen] = useState(false)

  // 離線時 provider 讀不到旅程，改用旅程列表的離線快照拿名稱與日期
  const tripId = useTripIdFromPath()
  const trip: Trip | null = rt.trip ?? loadTripsCache()?.trips.find((t) => t.id === tripId) ?? null
  const members = rt.members.length > 0 ? rt.members : (rt.trip?.members ?? [])
  const me = members.find((m) => m.user_id === meId)
  const partner = members.find((m) => m.user_id !== meId)
  const range = trip ? formatRange(trip.start_date, trip.end_date) : null
  const floating = variant === 'floating'

  const card = floating ? 'border border-line bg-surface shadow-1' : ''

  const bar = (
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setSwitcherOpen(true)}
          aria-haspopup="dialog"
          aria-label={`${trip?.name ?? '旅程'}，切換旅程`}
          className={`flex min-h-[44px] min-w-0 flex-1 items-center gap-[6px] rounded-[13px] text-left active:bg-surface-2 ${
            floating ? `${card} px-3 py-[5px]` : '-ml-1 px-1'
          }`}
        >
          <span className="min-w-0 leading-[1.15]">
            <span className="flex items-center gap-[5px]">
              <span className="truncate text-[15px] font-bold">{trip?.name ?? '旅程'}</span>
              <Icon name="chevD" size={11} className="flex-none text-ink-3" />
            </span>
            {range && <span className="num block text-[11.5px] font-bold text-ink-3">{range}</span>}
          </span>
        </button>

        <div className="flex flex-none">
          <Avatar name={memberName(me, '')} avatarUrl={me?.profile?.avatar_url} size={32} ring />
          {partner && (
            <Avatar
              name={memberName(partner, '')}
              avatarUrl={partner.profile?.avatar_url}
              partner
              size={32}
              ring
              className="-ml-[9px]"
            />
          )}
        </div>
        <button
          type="button"
          // 與面板標題同名；排程提醒是另一回事，不叫「通知」
          aria-label={rt.unread ? '最近改動（有未讀）' : '最近改動'}
          title="最近改動"
          onClick={() => setNotifOpen(true)}
          className={`relative flex h-10 w-10 flex-none items-center justify-center rounded-[13px] text-ink-2 active:scale-95 ${
            floating ? card : 'active:bg-surface-2'
          }`}
        >
          {/* 歷史圖示：這裡列的是共編改動紀錄，鈴鐺留給推播與排程提醒（使用者 2026-12-16 選定） */}
          <Icon name="history" size={19} />
          {rt.unread && (
            <span className="absolute right-2 top-[7px] h-[9px] w-[9px] rounded-full border-2 border-white bg-danger" />
          )}
        </button>
      </div>
  )

  return (
    <>
      {floating ? (
        // 只有頂列這一條浮在地圖上；面板必須放在這個外框外面——Sheet 以最近的定位祖先為底，
        // 放進來會被關在 56px 高的頂列裡（Codex 2026-12-17 實測面板只剩約 52px）
        <div
          className="pointer-events-none absolute inset-x-0 top-0 z-30 px-3"
          style={{ paddingTop: 'calc(env(safe-area-inset-top) + 12px)' }}
        >
          <div className="pointer-events-auto">{bar}</div>
        </div>
      ) : (
        bar
      )}

      {switcherOpen && <TripSwitcherSheet currentId={tripId} onClose={() => setSwitcherOpen(false)} />}
      {notifOpen && (
        <NotificationsSheet
          tripId={tripId}
          members={members}
          meId={meId}
          onClose={() => setNotifOpen(false)}
          onLoaded={rt.markSeen}
        />
      )}
    </>
  )
}

// 路由是 /trips/:tripId/<分頁>：切換旅程時留在同一個分頁
function useTripIdFromPath(): string {
  const { pathname } = useLocation()
  return pathname.split('/')[2] ?? ''
}

function TripSwitcherSheet({ currentId, onClose }: { currentId: string; onClose: () => void }) {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const tab = pathname.split('/')[3] || 'map'
  // 先顯示離線快照（立即有內容），線上讀到再換成最新；讀不到就沿用快照
  const [trips, setTrips] = useState<Trip[]>(() => loadTripsCache()?.trips ?? [])
  const [loadFailed, setLoadFailed] = useState(false)

  useEffect(() => {
    let active = true
    listMyTrips()
      .then((ts) => {
        if (active) setTrips(ts)
      })
      .catch((e) => {
        console.warn('[TripHeader] 讀取旅程列表失敗，改用離線快照', e)
        if (active) setLoadFailed(true)
      })
    return () => {
      active = false
    }
  }, [])

  // 目前這趟排第一，其餘照列表原順序
  const ordered = [...trips].sort((a, b) => Number(b.id === currentId) - Number(a.id === currentId))

  function go(path: string) {
    onClose()
    navigate(path)
  }

  return (
    <Sheet onClose={onClose}>
      <div className="flex min-h-0 flex-col px-[18px] pb-[26px] pt-2">
        <div className="mb-2 flex items-center justify-between px-1">
          <h2 className="text-xl font-bold">切換旅程</h2>
          <SheetCloseButton onClick={onClose} />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {ordered.map((t) => {
            const current = t.id === currentId
            const range = formatRange(t.start_date, t.end_date)
            return (
              <button
                key={t.id}
                type="button"
                aria-current={current ? 'page' : undefined}
                onClick={() => (current ? onClose() : go(`/trips/${t.id}/${tab}`))}
                className={`flex min-h-[56px] w-full items-center gap-3 rounded-[14px] px-2 text-left active:bg-surface-2 ${
                  current ? 'bg-primary-softer' : ''
                }`}
              >
                <span className="flex h-9 w-9 flex-none items-center justify-center rounded-[11px] bg-primary-soft text-primary-deep">
                  <Icon name={current ? 'check' : 'bag'} size={16} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-bold">{t.name}</span>
                  <span className="num block text-[12px] text-ink-3">
                    {[range, current ? '目前這趟' : null].filter(Boolean).join(' · ')}
                  </span>
                </span>
              </button>
            )
          })}
          {loadFailed && trips.length === 0 && (
            <p className="px-2 py-3 text-[13px] text-ink-3">暫時讀不到其他旅程，請確認網路後再開一次。</p>
          )}
        </div>
        <div className="mt-2 border-t border-line pt-2">
          <button
            type="button"
            onClick={() => go('/trips')}
            className="flex min-h-[56px] w-full items-center gap-3 rounded-[14px] px-2 text-left active:bg-surface-2"
          >
            <span className="flex h-9 w-9 flex-none items-center justify-center rounded-[11px] bg-surface-2 text-ink-2">
              <Icon name="list" size={16} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-bold">所有旅程</span>
              <span className="block text-[12px] text-ink-3">回旅程列表，可新增或加入旅程</span>
            </span>
            <Icon name="chevR" size={16} className="flex-none text-ink-4" />
          </button>
        </div>
      </div>
    </Sheet>
  )
}
