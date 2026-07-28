import { useEffect, useRef } from 'react'
import { useMapsLibrary } from '@vis.gl/react-google-maps'
import { fetchOpeningHours, hoursStale } from '../../lib/placeHours'
import { updateItem } from '../../lib/itinerary'
import type { Item } from '../../lib/types'

// 本 session 已嘗試過的 item（成功或失敗都記）：失敗也不重試，避免壞 place_id 每次切天都重打 API
const attempted = new Set<string>()

interface HoursSyncProps {
  items: Item[] // 當天已排入的項目（只有 google_place_id 者會抓）
  onUpdated: (item: Item) => void
}

// 背景補抓營業時間快照（功能 8）：無 UI，序列執行避免一次打出大量 Places 請求。
// 需在 APIProvider 內使用（useMapsLibrary）。失敗只 warn——背景性質，不打擾使用者。
export default function HoursSync({ items, onUpdated }: HoursSyncProps) {
  const places = useMapsLibrary('places')
  const onUpdatedRef = useRef(onUpdated)
  onUpdatedRef.current = onUpdated
  const itemsRef = useRef(items)
  itemsRef.current = items

  // 以 id 清單為依賴：寫回營業時間會換掉 items 陣列，用陣列本身當依賴會讓 effect 反覆重跑
  const idsKey = items.map((i) => i.id).join(',')

  useEffect(() => {
    if (!places) return
    const targets = itemsRef.current.filter(
      (it) => it.google_place_id && !attempted.has(it.id) && hoursStale(it.hours_fetched_at),
    )
    if (targets.length === 0) return
    let active = true
    void (async () => {
      for (const it of targets) {
        if (!active) return
        attempted.add(it.id)
        try {
          const hours = await fetchOpeningHours(places, it.google_place_id as string)
          // 抓不到（hours=null）也寫入時間戳，7 天內不再重試
          const updated = await updateItem(it.id, {
            opening_hours: hours,
            hours_fetched_at: new Date().toISOString(),
          })
          if (!active) return
          onUpdatedRef.current(updated)
        } catch (e) {
          console.warn('[HoursSync] 營業時間取得失敗', it.name, e)
        }
      }
    })()
    return () => {
      active = false
    }
  }, [places, idsKey])

  return null
}
