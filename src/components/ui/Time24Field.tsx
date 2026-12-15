import { useEffect, useState, type ChangeEvent } from 'react'

// 表單送出前用：只接受已正規化的 'HH:MM'（時 0–23、分 0–59）
export function isTime24(v: string): boolean {
  const m = /^(\d{2}):(\d{2})$/.exec(v)
  return !!m && Number(m[1]) <= 23 && Number(m[2]) <= 59
}

interface Time24FieldProps {
  value: string // 'HH:MM' 或 ''
  onChange: (v: string) => void // 即時：已插冒號的顯示值
  onCommit?: (v: string) => void // blur：正規化後的合法值（'HH:MM' 或 ''）
  disabled?: boolean
  className?: string
  placeholder?: string
  ariaLabel?: string
}

// 打字時：尊重使用者輸入的冒號（以它切「時:分」，避免 8→按冒號→'84'→誤判成 23:00）；
// 無冒號則「滿 2 位自動補冒號」，且第一碼 >2 不可能是「時的十位」→ 視為 0X 時、自動跳到分。
function formatTyping(raw: string): string {
  const colon = raw.indexOf(':')
  if (colon >= 0) {
    const h = raw.slice(0, colon).replace(/\D/g, '').slice(0, 2)
    const m = raw.slice(colon + 1).replace(/\D/g, '').slice(0, 2)
    return `${h}:${m}`
  }
  let d = raw.replace(/\D/g, '').slice(0, 4)
  if (d.length === 1 && Number(d) > 2) d = `0${d}`
  // 無冒號卻一次來 3 碼＝貼上或自動填入（逐字打在第 3 碼前已補冒號）→ 讀成 H:MM（930→09:30）
  if (d.length === 3) return `0${d[0]}:${d.slice(1)}`
  return d.length <= 2 ? d : `${d.slice(0, 2)}:${d.slice(2)}`
}

// blur 正規化為合法 24h 'HH:MM'（補零）；空白回 ''。同樣尊重冒號。
// 超出範圍回 null：夾成 23:59 等於默默改約，讓使用者自己改。
function normalize(v: string): string | null {
  if (!v.replace(/\D/g, '')) return ''
  let hPart: string
  let mPart: string
  const colon = v.indexOf(':')
  if (colon >= 0) {
    hPart = v.slice(0, colon).replace(/\D/g, '') || '0'
    mPart = v.slice(colon + 1).replace(/\D/g, '') || '0'
  } else {
    const d = v.replace(/\D/g, '').slice(0, 4)
    const hLen = d.length === 3 ? 1 : 2 // 3 碼同 formatTyping 讀成 H:MM
    hPart = d.length <= 2 ? d : d.slice(0, hLen)
    mPart = d.length <= 2 ? '0' : d.slice(hLen)
  }
  const h = Number.parseInt(hPart, 10) || 0
  const m = Number.parseInt(mPart, 10) || 0
  if (h > 23 || m > 59) return null
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

// 受控 24 小時制時間輸入（功能 4）。用純文字 HH:MM 取代原生 time/datetime-local——
// 後者的時制跟著瀏覽器/OS locale（zh-Hant Chromium 會顯示「上午/下午」12 小時制），
// HTML 屬性管不動；自製受控元件才能保證任何裝置都是 24 小時制。
export default function Time24Field({
  value,
  onChange,
  onCommit,
  disabled,
  className,
  placeholder = '--:--',
  ariaLabel,
}: Time24FieldProps) {
  const [invalid, setInvalid] = useState(false)
  // 外層回填合法值（重試、改回已存）不會經過 onChange/onBlur，要在值本身變合法時重新判定，
  // 否則紅框與「尚未儲存」會殘留到重開。打字中的半成品（如 '1'）不是正規值，不受影響。
  useEffect(() => {
    if (invalid && normalize(value) === value) setInvalid(false)
  }, [value, invalid])
  function handleChange(e: ChangeEvent<HTMLInputElement>) {
    setInvalid(false)
    onChange(formatTyping(e.target.value))
  }
  function handleBlur() {
    const n = normalize(value)
    // 無效時保留使用者打的字、不 commit——已存的時刻維持原樣
    if (n === null) {
      setInvalid(true)
      return
    }
    if (n !== value) onChange(n)
    onCommit?.(n)
  }
  return (
    <span className="flex flex-col items-start">
      <input
        type="text"
        inputMode="numeric"
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        maxLength={5}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        onChange={handleChange}
        onBlur={handleBlur}
        className={className}
        style={invalid ? { borderColor: 'var(--danger)' } : undefined}
      />
      {invalid && (
        <span role="alert" className="mt-1 text-[11.5px] font-semibold text-danger-ink">
          時間無效（00:00–23:59），尚未儲存
        </span>
      )}
    </span>
  )
}
