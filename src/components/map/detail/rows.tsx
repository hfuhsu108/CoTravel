import { useState } from 'react'
import type { Item } from '../../../lib/types'
import { googleMapsDirectionsUrl, googleMapsPlaceUrl, openExternal } from '../../../lib/deeplinks'
import { CATEGORY_ICONS, CATEGORY_LABELS, categoryOf, type PlaceCategory } from '../../../lib/placeCategory'
import { tagLabel } from '../../../lib/bookmarkLists'
import Icon from '../../Icon'
import Button from '../../ui/Button'
import CategoryPicker from './CategoryPicker'
import TagEditor from './TagEditor'
import { DetailRow } from './parts'

// 地點詳情與書籤詳情共用的幾列（使用者 2026-12-22 核可示範檔），兩邊長得一樣、只寫一份。

// 走在路上最常按的兩個動作放在標題正下方。左邊真的帶路線，所以才叫「導航」；右邊只開地點頁
export function MapButtons({ item }: { item: Item }) {
  if (item.lat == null || item.lng == null) return null
  const { lat, lng, google_place_id: placeId } = item
  return (
    // 欄寬用 rem：系統字級放大時改成上下排，不會把字擠到邊
    <div className="mb-2 grid grid-cols-[repeat(auto-fit,minmax(8rem,1fr))] gap-2">
      <Button className="!px-2" onClick={() => openExternal(googleMapsDirectionsUrl(lat, lng, placeId))}>
        <Icon name="directions" size={16} /> 導航到這裡
      </Button>
      <Button
        variant="soft"
        className="!px-2"
        onClick={() => openExternal(googleMapsPlaceUrl(lat, lng, placeId))}
      >
        <Icon name="pin" size={16} /> Google 地圖
      </Button>
    </div>
  )
}

export function CategoryRow({
  item,
  busy,
  onChange,
}: {
  item: Item
  busy: boolean
  onChange: (c: PlaceCategory) => void
}) {
  const [open, setOpen] = useState(false)
  const value = categoryOf(item)
  return (
    <DetailRow
      icon={CATEGORY_ICONS[value]}
      label="類型"
      summary={CATEGORY_LABELS[value]}
      open={open}
      onToggle={() => setOpen((v) => !v)}
    >
      <CategoryPicker
        value={value}
        busy={busy}
        onChange={(c) => {
          onChange(c)
          setOpen(false)
        }}
      />
    </DetailRow>
  )
}

export function TagsRow({
  tags,
  busy,
  onChange,
}: {
  tags: string[]
  busy: boolean
  onChange: (tags: string[]) => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <DetailRow
      icon="tag"
      label="標籤"
      summary={tags.length > 0 ? tags.map(tagLabel).join('　') : '沒有標籤'}
      empty={tags.length === 0}
      open={open}
      onToggle={() => setOpen((v) => !v)}
    >
      <TagEditor tags={tags} busy={busy} onChange={onChange} />
    </DetailRow>
  )
}
