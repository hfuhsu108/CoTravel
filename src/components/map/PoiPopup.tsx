import { useState } from 'react'
import type { PoiDetails } from '../../lib/places'
import { errMessage } from '../../lib/errMessage'
import Icon from '../Icon'
import SavedStatusLine, { type SavedInfo } from './SavedStatusLine'
import { CategoryPlaceholder } from './CategoryBadge'

interface PoiPopupProps {
  poi: PoiDetails
  dayLabel: string // 「加入行程」會排進的當天標籤，如「Day 2」
  onClose: () => void
  onAdd: (kind: 'point' | 'bookmark') => Promise<void>
  saved?: SavedInfo | null // 已收藏／已排入哪幾天
}

// 點 Google 地標（POI）浮出的資訊卡（功能 4）：縮圖＋名稱＋地址/評分＋加入行程/書籤。
// 仿 MarkerPopup 樣式，但資料來自 Places 即時查詢、尚未存進 DB。
export default function PoiPopup({ poi, dayLabel, onClose, onAdd, saved }: PoiPopupProps) {
  const [busy, setBusy] = useState<'point' | 'bookmark' | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function handleAdd(kind: 'point' | 'bookmark') {
    setBusy(kind)
    setError(null)
    try {
      await onAdd(kind)
    } catch (e) {
      setError(errMessage(e))
      setBusy(null)
    }
  }

  return (
    <div
      data-map-card
      className="map-card pointer-events-auto absolute inset-x-4 z-[55] max-w-[400px] animate-fadeup"
    >
      <div className="overflow-hidden rounded-lg bg-surface shadow-3">
        <div className="flex">
          {poi.photo_url ? (
            <img src={poi.photo_url} alt={poi.name} className="h-[88px] w-24 flex-none object-cover" />
          ) : (
            <CategoryPlaceholder
              item={{ type: 'point', place_category: poi.place_category }}
              className="min-h-[88px] w-24 flex-none self-stretch"
              iconSize={26}
            />
          )}
          <div className="min-w-0 flex-1 p-[11px]">
            <div className="flex items-start justify-between gap-2">
              <div className="truncate text-base font-extrabold">{poi.name}</div>
              <button
                type="button"
                onClick={onClose}
                aria-label="關閉"
                className="-m-2 flex h-10 w-10 flex-none items-center justify-center text-ink-3"
              >
                <Icon name="x" size={16} />
              </button>
            </div>

            <div className="mt-[3px] flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-3">
              {poi.rating != null && (
                <span className="inline-flex items-center gap-[3px] font-bold text-ink-2">
                  <Icon name="star" size={12} fill className="text-warn" />
                  {poi.rating.toFixed(1)}
                  {poi.userRatingCount != null && (
                    <span className="font-normal text-ink-3">（{poi.userRatingCount}）</span>
                  )}
                </span>
              )}
              {poi.address && <span className="truncate">{poi.address}</span>}
            </div>
            {saved && <SavedStatusLine text={saved.text} onView={saved.onView} />}

            <div className="mt-[10px] flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => handleAdd('point')}
                className="flex min-h-[40px] items-center gap-1 rounded-md bg-primary px-3 text-sm font-bold text-white active:scale-95 disabled:bg-off disabled:text-off-ink disabled:shadow-none"
              >
                <Icon name="plus" size={14} /> {busy === 'point' ? '加入中…' : `加入 ${dayLabel}`}
              </button>
              {saved?.onManageTags ? (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={saved.onManageTags}
                  className="flex min-h-[40px] items-center gap-1 rounded-md bg-pink-soft px-3 text-sm font-bold text-pink-deep active:scale-95 disabled:bg-off disabled:text-off-ink disabled:shadow-none"
                >
                  <Icon name="tag" size={14} /> 管理標籤
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => handleAdd('bookmark')}
                  className="flex min-h-[40px] items-center gap-1 rounded-md bg-pink-soft px-3 text-sm font-bold text-pink-deep active:scale-95 disabled:bg-off disabled:text-off-ink disabled:shadow-none"
                >
                  <Icon name="bookmark" size={14} /> {busy === 'bookmark' ? '加入中…' : '加入書籤'}
                </button>
              )}
            </div>

            {error && <p className="mt-[8px] text-xs text-danger-ink">{error}</p>}
          </div>
        </div>
      </div>
    </div>
  )
}
