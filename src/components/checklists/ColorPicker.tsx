import { CARD_COLORS, safeCardColor } from '../../lib/cardColors'
import Icon from '../Icon'

interface ColorPickerProps {
  value: string | null
  onChange: (color: string | null) => void
}

// 清單底色調色盤（12 色）。選色即生效、不需確認——與整個清單分頁的「即時儲存」一致。
export default function ColorPicker({ value, onChange }: ColorPickerProps) {
  const current = safeCardColor(value)
  return (
    <div className="grid grid-cols-6 gap-2">
      {CARD_COLORS.map((c) => {
        const active = current === c.value
        return (
          <button
            key={c.name}
            type="button"
            onClick={() => onChange(c.value)}
            aria-label={`底色 ${c.name}`}
            aria-pressed={active}
            className={`flex h-10 items-center justify-center rounded-md border text-primary-deep ${
              active ? 'border-primary-deep ring-1 ring-inset ring-primary-deep' : 'border-line-strong'
            }`}
            style={{ background: c.value ?? 'var(--surface)' }}
          >
            {active && <Icon name="check" size={13} />}
          </button>
        )
      })}
    </div>
  )
}
