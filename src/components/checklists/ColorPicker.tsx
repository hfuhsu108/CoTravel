import { CARD_COLORS, safeCardColor } from '../../lib/cardColors'
import Icon from '../Icon'

interface ColorPickerProps {
  value: string | null
  onChange: (color: string | null) => void
}

// 清單底色調色盤（12 色圓點）。選色即生效、不需確認——與整個清單分頁的「即時儲存」一致。
export default function ColorPicker({ value, onChange }: ColorPickerProps) {
  const current = safeCardColor(value)
  return (
    <div className="flex flex-wrap gap-[10px]">
      {CARD_COLORS.map((c) => {
        const active = current === c.value
        return (
          <button
            key={c.name}
            type="button"
            onClick={() => onChange(c.value)}
            aria-label={c.name}
            aria-pressed={active}
            className={`flex h-9 w-9 items-center justify-center rounded-full border-2 active:scale-95 ${
              active ? 'border-primary' : 'border-line-strong'
            }`}
            style={{ background: c.value ?? 'var(--surface)' }}
          >
            {active && (
              <span className="text-primary-deep">
                <Icon name="check" size={13} />
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}
