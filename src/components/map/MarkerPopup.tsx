import { useState } from 'react'
import type { Day, Item } from '../../lib/types'
import { displayName } from '../../lib/itinerary'
import { googleMapsPlaceUrl, openExternal } from '../../lib/deeplinks'
import { HOURS_UNKNOWN, useLivePlaceDetails } from '../../lib/useLivePlaceDetails'
import Icon from '../Icon'
import PlacePhoto from './PlacePhoto'
import { CategoryPlaceholder } from './CategoryBadge'
import DayChoiceGrid from './DayChoiceGrid'

interface MarkerPopupProps {
  item: Item
  days: Day[]
  onClose: () => void
  onOpenDetail: () => void
  onScheduleToDay: (dayId: string) => Promise<void> // 書籤「排入某天」用
  viewingDayId?: string | null // 地圖頁正在看的那天：選日時加外框，對得上剛剛看的行程
}

// 點地圖標記浮出的小卡（畫面 2）：縮圖＋名稱＋基本資訊（評分／今日營業／備註）＋動作。
// 書籤 → 排入某天（展開日選）；已排入定點/區域 → 看詳情；皆可一鍵在 Google 地圖開啟。
export default function MarkerPopup({
  item,
  days,
  onClose,
  onOpenDetail,
  onScheduleToDay,
  viewingDayId,
}: MarkerPopupProps) {
  const isBookmark = item.status === 'bookmark'
  const [pickerOpen, setPickerOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  // 即時抓評分／今日營業（無 google_place_id 的區域回 null，不顯示這兩列）
  const live = useLivePlaceDetails(
    item.google_place_id,
    days.find((d) => d.id === item.day_id)?.date,
  )
  const hasCoord = item.lat != null && item.lng != null

  return (
    <div
      data-map-card
      className="map-card pointer-events-auto absolute inset-x-4 z-[55] max-w-[400px] animate-fadeup"
    >
      <div className="overflow-hidden rounded-lg bg-surface shadow-3">
        <div className="flex">
          <PlacePhoto
            item={item}
            alt={displayName(item)}
            className="w-24 flex-none self-stretch object-cover"
            style={{ minHeight: 88 }}
            // 沒照片時用類型圖示，和詳情頁的無照片頭一致（斜紋看起來像圖片沒載入，Codex 2026-12-17）
            fallback={
              <CategoryPlaceholder item={item} className="min-h-[88px] w-24 flex-none self-stretch" iconSize={26} />
            }
          />
          <div className="min-w-0 flex-1 p-[11px]">
            <div className="flex items-start justify-between gap-2">
              <div className="truncate text-base font-extrabold">{displayName(item)}</div>
              <button
                type="button"
                onClick={onClose}
                aria-label="關閉"
                className="-m-2 flex h-10 w-10 flex-none items-center justify-center text-ink-3"
              >
                <Icon name="x" size={16} />
              </button>
            </div>

            {/* 狀態與評分同一行：小卡愈矮，下面露出的地圖愈多 */}
            <div className="mt-[6px] flex flex-wrap items-center gap-2">
              {isBookmark ? (
                <span className="inline-flex rounded-sm bg-pink-soft px-[10px] py-[3px] text-xs font-bold text-pink-deep">
                  想去・尚未排入
                </span>
              ) : (
                <span className="inline-flex rounded-sm bg-primary-soft px-[10px] py-[3px] text-xs font-bold text-primary-deep">
                  {item.type === 'area' ? '區域' : '已排入行程'}
                </span>
              )}

              {/* 評分／今日營業（即時查詢，抓不到就不顯示） */}
              {live?.rating != null && (
                <span className="inline-flex items-center gap-[3px] text-xs font-bold text-ink-2">
                  <Icon name="star" size={12} fill className="text-warn" />
                  {live.rating.toFixed(1)}
                </span>
              )}
            </div>
            {live?.hoursToday && live.hoursToday !== HOURS_UNKNOWN && (
              <div className="mt-[6px] flex items-center gap-[4px] text-xs text-ink-3">
                <Icon name="clock" size={12} className="flex-none" />
                <span className="truncate">{live.hoursToday}</span>
              </div>
            )}

            {/* 我寫的備註（截兩行，避免小卡過高） */}
            {item.notes && (
              <p
                className="mt-[6px] text-sm leading-[1.5] text-ink-2"
                style={{
                  display: '-webkit-box',
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: 'vertical',
                  overflow: 'hidden',
                }}
              >
                {item.notes}
              </p>
            )}

            <div className="mt-[10px] flex flex-wrap gap-2">
              {isBookmark ? (
                <button
                  type="button"
                  onClick={() => setPickerOpen((o) => !o)}
                  className="flex min-h-[40px] items-center gap-1 rounded-md bg-primary px-3 text-sm font-bold text-white active:scale-95"
                >
                  <Icon name="plus" size={14} /> 排入行程
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onOpenDetail}
                  className="flex min-h-[40px] items-center gap-1 rounded-md bg-primary px-3 text-sm font-bold text-white active:scale-95"
                >
                  {/* 資訊圖示：條列圖示留給「整日行程」（Codex 2026-12-16） */}
                  <Icon name="info" size={14} /> 看詳情
                </button>
              )}
              {hasCoord && (
                <button
                  type="button"
                  onClick={() =>
                    openExternal(
                      googleMapsPlaceUrl(item.lat as number, item.lng as number, item.google_place_id),
                    )
                  }
                  className="flex min-h-[40px] items-center gap-1 rounded-md bg-surface-2 px-3 text-sm font-bold text-ink-2 active:scale-95"
                >
                  {/* 只開地點、不帶路線：用圖釘＋如實文字，轉向圖示留給真的開路線的交通詳情（使用者 2026-12-16 選定） */}
                  <Icon name="pin" size={14} /> Google 地圖
                </button>
              )}
            </div>

            {isBookmark && pickerOpen && (
              // 與書籤列表、詳情同一種日期格（使用者 2026-12-16 選定統一）
              <div className="mt-[10px] rounded-lg bg-surface-2 p-[10px]">
                <DayChoiceGrid
                  days={days}
                  currentDayId={item.day_id}
                  viewingDayId={viewingDayId}
                  busy={busy}
                  onPick={async (id) => {
                    setBusy(true)
                    try {
                      await onScheduleToDay(id)
                    } finally {
                      setBusy(false)
                    }
                  }}
                />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
