import Icon from '../Icon'
import { deepenForContrast, mixHex } from '../../lib/bookmarkLists'
import { badgeKeyOf, badgeOf } from '../../lib/placeCategory'

interface CategoryBadgeProps {
  item: { type: string; place_category: string | null; lodging_id?: string | null }
  size?: number
  className?: string // 定位（例：照片右下角 absolute）
}

// 類型小圓標：類型色底＋白圖示，與地圖標記同一套配色（2026-12-16 定案放照片右下角），
// 列表和地圖用同色同圖示，看行程就能找到地圖上對應的點
export default function CategoryBadge({ item, size = 22, className }: CategoryBadgeProps) {
  const { icon, label, color } = badgeOf(badgeKeyOf(item))
  return (
    <span
      title={label}
      className={`flex items-center justify-center rounded-full border-2 border-white text-white ${className ?? ''}`}
      style={{ width: size, height: size, background: deepenForContrast(color, '#ffffff') }}
    >
      <Icon name={icon} size={Math.round(size * 0.5)} />
      <span className="sr-only">{label}</span>
    </span>
  )
}

// 無照片時的縮圖：類型淡色底＋置中類型圖示（取代空白佔位，不再另掛角標）
export function CategoryPlaceholder({
  item,
  className,
  iconSize = 22,
}: {
  item: { type: string; place_category: string | null; lodging_id?: string | null }
  className?: string
  iconSize?: number
}) {
  const { icon, label, color } = badgeOf(badgeKeyOf(item))
  const light = mixHex(color, '#ffffff', 0.18) ?? '#f3f1fb'
  return (
    <div
      title={label}
      className={`flex items-center justify-center ${className ?? ''}`}
      style={{ background: light, color: deepenForContrast(color, light) }}
    >
      <Icon name={icon} size={iconSize} />
      <span className="sr-only">{label}</span>
    </div>
  )
}
