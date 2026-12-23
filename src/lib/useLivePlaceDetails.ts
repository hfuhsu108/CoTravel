import { useEffect, useMemo, useState } from 'react'
import { useMapsLibrary } from '@vis.gl/react-google-maps'

export const HOURS_UNKNOWN = '未提供'

// 即時抓的地點資訊（不持久化；抓不到回 null、不影響編輯）
export interface LiveDetails {
  rating: number | null
  address: string | null
  // 造訪日（未排程則今天）的營業字串；已排程時前綴「M/D・」以免跟今天混淆；查到但無資料＝'未提供'
  hoursToday: string | null
}

interface RawDetails {
  rating: number | null
  address: string | null
  weekdayDescs: string[] | null
}

// 週幾營業字串以 Monday 起算，對應 JS getDay()（Sun=0）。
// visitDate（YYYY-MM-DD，造訪地當地日期）有給就用那天，否則用今天。
export function hoursOn(
  descs: string[] | null | undefined,
  visitDate?: string | null,
): string | null {
  if (!descs || descs.length === 0) return null
  const base = visitDate ? new Date(`${visitDate}T12:00:00`) : new Date()
  if (Number.isNaN(base.getTime())) return null
  const idx = (base.getDay() + 6) % 7
  const desc = descs[idx]
  if (!desc) return null
  if (!visitDate) return desc
  return `${base.getMonth() + 1}/${base.getDate()}・${desc}`
}

// 以 Places API (New) 即時抓 rating / 地址 / 營業；詳情頁、書籤詳情、地圖小卡共用。
// 無 placeId 或 places library 尚未載入時不查（回 null）；元件需在 APIProvider 內使用。
export function useLivePlaceDetails(
  placeId: string | null | undefined,
  visitDate?: string | null,
): LiveDetails | null {
  const places = useMapsLibrary('places')
  const [raw, setRaw] = useState<RawDetails | null>(null)
  const live = useMemo<LiveDetails | null>(
    () =>
      raw && {
        rating: raw.rating,
        address: raw.address,
        hoursToday: hoursOn(raw.weekdayDescs, visitDate) ?? HOURS_UNKNOWN,
      },
    [raw, visitDate],
  )

  useEffect(() => {
    if (!places || !placeId) {
      setRaw(null)
      return
    }
    let active = true
    ;(async () => {
      try {
        const place = new places.Place({ id: placeId })
        await place.fetchFields({
          fields: ['rating', 'formattedAddress', 'regularOpeningHours'],
        })
        if (!active) return
        setRaw({
          rating: place.rating ?? null,
          address: place.formattedAddress ?? null,
          weekdayDescs: place.regularOpeningHours?.weekdayDescriptions ?? null,
        })
      } catch (e) {
        console.warn('[useLivePlaceDetails] 即時地點資訊取得失敗', e)
      }
    })()
    return () => {
      active = false
    }
  }, [places, placeId])

  return live
}
