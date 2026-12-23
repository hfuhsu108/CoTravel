import Icon from '../../Icon'
import { CATEGORY_ICONS, CATEGORY_LABELS, PLACE_CATEGORIES, type PlaceCategory } from '../../../lib/placeCategory'

interface CategoryPickerProps {
  value: PlaceCategory
  busy?: boolean
  onChange: (category: PlaceCategory) => void // 呼叫端直接存 DB
}

// 地點類型（自動辨識的結果）手動修正：單選，8 類全攤開，一次點選即改
export default function CategoryPicker({ value, busy = false, onChange }: CategoryPickerProps) {
  return (
    <div role="radiogroup" aria-label="地點類型" className="flex flex-wrap gap-2">
      {PLACE_CATEGORIES.map((c) => {
        const selected = c === value
        return (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={busy}
            onClick={() => {
              if (!selected) onChange(c)
            }}
            className={`inline-flex items-center gap-1 rounded-sm px-[11px] py-[5px] text-sm font-bold active:scale-95 disabled:opacity-50 ${
              selected ? 'bg-primary-soft text-primary-deep ring-1 ring-inset ring-primary-deep' : 'bg-line text-ink-2'
            }`}
          >
            <Icon name={CATEGORY_ICONS[c]} size={12} />
            {CATEGORY_LABELS[c]}
          </button>
        )
      })}
    </div>
  )
}
