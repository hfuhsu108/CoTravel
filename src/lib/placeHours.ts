// 營業時間抓取（功能 8）：以 Places API (New) 取整週營業時間，存進 items.opening_hours。
// 為何存 DB 而非每次即時抓：行程頁要判斷的是「造訪那天」是否營業（不是今天），
// 且離線與切天都要能判斷；即時抓只在詳情頁顯示「今日營業」文字時仍保留。
import type { OpeningPeriod, StoredOpeningHours } from './types'

// Place 類別實例不可直接存進 jsonb（含方法與不可序列化欄位），逐欄映射成純物件
export async function fetchOpeningHours(
  placesLib: google.maps.PlacesLibrary,
  placeId: string,
): Promise<StoredOpeningHours | null> {
  const place = new placesLib.Place({ id: placeId })
  await place.fetchFields({ fields: ['regularOpeningHours'] })
  const hours = place.regularOpeningHours
  if (!hours) return null

  const periods: OpeningPeriod[] = []
  for (const p of hours.periods ?? []) {
    if (p.open == null) continue
    periods.push({
      open: { day: p.open.day, hour: p.open.hour, minute: p.open.minute },
      close:
        p.close == null
          ? null
          : { day: p.close.day, hour: p.close.hour, minute: p.close.minute },
    })
  }
  return { descs: [...(hours.weekdayDescriptions ?? [])], periods }
}

// 快照是否該重抓（沒抓過或超過 7 天）
export function hoursStale(fetchedAt: string | null): boolean {
  if (!fetchedAt) return true
  const t = Date.parse(fetchedAt)
  if (Number.isNaN(t)) return true
  return Date.now() - t > 7 * 24 * 60 * 60 * 1000
}
