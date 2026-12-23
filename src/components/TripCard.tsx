import Avatar from './Avatar'
import Icon, { type IconName } from './Icon'
import { getTripBadge, getTripStatus, formatDateRange, type TripStatus } from '../lib/tripStatus'
import { memberName } from '../lib/people'
import type { TripWithMembers } from '../lib/types'

interface TripCardProps {
  trip: TripWithMembers
  meId: string
  onOpen: (trip: TripWithMembers) => void
  // 可選：離線唯讀模式不傳，整顆三點選單鈕不渲染
  onMenu?: (trip: TripWithMembers) => void
}

// 圖示與列表的分組標題同一組，看圖就知道是哪一類
const TILE: Record<TripStatus, { icon: IconName; className: string }> = {
  ongoing: { icon: 'bag', className: 'bg-ok-soft text-ok-ink' },
  upcoming: { icon: 'plane', className: 'bg-primary-soft text-primary-deep' },
  past: { icon: 'history', className: 'bg-line text-ink-2' },
}

const STATUS_TEXT: Record<TripStatus, string> = {
  ongoing: 'text-ok-ink',
  upcoming: 'text-primary-deep',
  past: 'text-ink-2',
}

// 旅程卡（使用者 2026-12-22 核可示範檔）：旅程沒有封面照片，不再放假地圖與斜紋佔位，
// 版面留給狀態、名稱、目的地與日期。
export default function TripCard({ trip, meId, onOpen, onMenu }: TripCardProps) {
  const status = getTripStatus(trip)
  const tile = TILE[status]

  // 我排前面（左、主色），夥伴在後（右、粉色）
  const members = [...trip.members]
    .sort((a, b) => (a.user_id === meId ? -1 : b.user_id === meId ? 1 : 0))
    .slice(0, 2)

  return (
    <div className="relative animate-fadeup rounded-lg bg-surface shadow-1">
      <button
        type="button"
        onClick={() => onOpen(trip)}
        className="flex w-full items-stretch gap-3 rounded-lg p-3 text-left transition active:scale-[0.99]"
      >
        <span className={`flex w-12 flex-none items-center justify-center rounded-md min-[360px]:w-16 ${tile.className}`}>
          <Icon name={tile.icon} size={22} />
        </span>
        <span className="min-w-0 flex-1 leading-[1.5]">
          <span className={`block text-sm font-bold ${STATUS_TEXT[status]}`}>
            {getTripBadge(trip)}
          </span>
          <span className="block break-words text-lg font-bold leading-[1.35] text-ink">{trip.name}</span>
          {trip.destination && (
            <span className="mt-[2px] flex items-baseline gap-[5px] text-base text-ink">
              <Icon name="pin" size={12} className="flex-none text-ink-3" />
              <span className="min-w-0 break-words">{trip.destination}</span>
            </span>
          )}
          <span className="num block text-sm font-semibold text-ink-2">
            {formatDateRange(trip.start_date, trip.end_date)}
          </span>
        </span>
        {/* min-w：上方留給絕對定位的三點選單，長名稱換行時不會鑽到選單底下 */}
        <span className="flex min-w-[36px] flex-none items-end justify-end gap-1">
          {members.map((m) => (
            <Avatar
              key={m.user_id}
              name={memberName(m, '')}
              avatarUrl={m.profile?.avatar_url}
              partner={m.user_id !== meId}
              size={28}
            />
          ))}
        </span>
      </button>

      {/* 與卡片按鈕同層，點選單不會連帶打開旅程 */}
      {onMenu && (
        <button
          type="button"
          onClick={() => onMenu(trip)}
          aria-label={`${trip.name}的旅程選單`}
          className="absolute right-[2px] top-[2px] flex h-11 w-11 items-center justify-center rounded-md text-ink-2 active:bg-surface-2"
        >
          <Icon name="more" size={18} fill />
        </button>
      )}
    </div>
  )
}
