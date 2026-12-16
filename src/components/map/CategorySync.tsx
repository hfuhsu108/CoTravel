import { useEffect, useRef } from 'react'
import { useMapsLibrary } from '@vis.gl/react-google-maps'
import { fetchPlaceCategory } from '../../lib/placeCategory'
import { updateItem } from '../../lib/itinerary'
import type { Item } from '../../lib/types'

// 本 session 已嘗試過的 item：失敗也不重試，避免壞 place_id 每次重渲染都重打 API
const attempted = new Set<string>()

interface CategorySyncProps {
  items: Item[] // 全趟項目；只處理有 google_place_id 且尚未辨識類型者
  onUpdated: (item: Item) => void
}

// 背景補辨識地點類型：功能上線前建立的項目沒有 place_category。比照 HoursSync——無 UI、
// 序列執行避免一次打出大量 Places 請求、失敗只 warn。需在 APIProvider 內使用。
export default function CategorySync({ items, onUpdated }: CategorySyncProps) {
  const places = useMapsLibrary('places')
  const onUpdatedRef = useRef(onUpdated)
  onUpdatedRef.current = onUpdated
  const itemsRef = useRef(items)
  itemsRef.current = items

  // 只以「待辨識者」的 id 當依賴：寫回後該筆離開清單，不會讓 effect 為無關變動重跑
  const pendingKey = items
    .filter((i) => i.google_place_id && i.place_category == null)
    .map((i) => i.id)
    .join(',')

  useEffect(() => {
    if (!places || !pendingKey) return
    const targets = itemsRef.current.filter(
      (it) => it.google_place_id && it.place_category == null && !attempted.has(it.id),
    )
    if (targets.length === 0) return
    let active = true
    void (async () => {
      for (const it of targets) {
        if (!active) return
        attempted.add(it.id)
        try {
          const category = await fetchPlaceCategory(places, it.google_place_id as string)
          const updated = await updateItem(it.id, { place_category: category })
          if (!active) return
          onUpdatedRef.current(updated)
        } catch (e) {
          console.warn('[CategorySync] 地點類型辨識失敗', it.name, e)
        }
      }
    })()
    return () => {
      active = false
    }
  }, [places, pendingKey])

  return null
}
