import { useNavigate } from 'react-router-dom'
import Icon from './Icon'
import { useTripRealtime } from '../lib/tripRealtime'

// 文件／清單／設定頁的頁名上方小字「‹ 旅程名」：分頁裡看得出現在是哪趟，也能直接回旅程列表
// （使用者 2026-12-16 選定）。地圖分頁有自己的浮層頂列，不用這個。
export default function TripCrumb() {
  const navigate = useNavigate()
  const { trip } = useTripRealtime()
  return (
    <button
      type="button"
      onClick={() => navigate('/trips')}
      aria-label={trip ? `返回旅程列表（目前：${trip.name}）` : '返回旅程列表'}
      // 字小但點擊高度留 28px，避免和下方大標題黏成一塊難按
      className="-ml-1 flex h-7 max-w-full items-center gap-[2px] rounded-[8px] pl-[2px] pr-2 text-[12.5px] font-bold text-ink-3 active:bg-surface-2"
    >
      <Icon name="back" size={12} />
      <span className="truncate">{trip?.name ?? '旅程列表'}</span>
    </button>
  )
}
