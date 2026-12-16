import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { tripDayIndex } from '../../lib/date'
import Icon, { type IconName } from '../Icon'
import Time24Field, { isTime24 } from './Time24Field'

// 航班、住宿表單共用的日期／時間輸入（使用者定案：日期在欄位下方展開月曆、時間用雙圈 24 小時錶盤）。
// 觸發鈕與面板分開：同一列兩個觸發鈕（日期＋時間）共用下方一塊展開區，一次只開一個由父層管。

const WEEKDAY = ['日', '一', '二', '三', '四', '五', '六']

function ymd(y: number, m: number, d: number): string {
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

function todayStr(): string {
  const n = new Date()
  return ymd(n.getFullYear(), n.getMonth(), n.getDate())
}

export function PickerTrigger({
  icon,
  text,
  placeholder,
  open,
  onClick,
  ariaLabel,
  invalid = false,
}: {
  icon: IconName
  text: string
  placeholder: string
  open: boolean
  onClick: () => void
  ariaLabel: string
  invalid?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      aria-expanded={open}
      className={`flex min-h-[50px] w-full min-w-0 items-center gap-2 rounded-[13px] border-[1.5px] px-[12px] text-left text-[15px] outline-none transition active:scale-[0.99] ${
        open
          ? 'border-primary bg-white'
          : invalid
            ? 'border-warn bg-surface-2'
            : 'border-line-strong bg-surface-2'
      }`}
    >
      <Icon name={icon} size={16} className="flex-none text-primary" />
      <span className={`num min-w-0 flex-1 truncate ${text ? 'font-bold text-ink' : 'text-ink-3'}`}>
        {text || placeholder}
      </span>
    </button>
  )
}

// ---- 月曆 ----

export function CalendarPanel({
  value,
  onPick,
  tripStart,
  tripEnd,
  openAt,
  rangeFrom,
}: {
  value: string // 'YYYY-MM-DD' 或 ''
  onPick: (date: string) => void
  tripStart: string | null
  tripEnd: string | null
  openAt?: string | null // 沒有值時打開哪個月（預設旅程第一天）
  rangeFrom?: string | null // 退房日月曆：把入住日到所選日之間塗色
}) {
  const anchor = value || openAt || tripStart || todayStr()
  const [view, setView] = useState(() => {
    const [y, m] = anchor.split('-').map(Number)
    return { y, m: m - 1 }
  })
  const first = new Date(view.y, view.m, 1).getDay()
  const daysInMonth = new Date(view.y, view.m + 1, 0).getDate()
  const cells: (number | null)[] = [
    ...Array.from({ length: first }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ]
  const today = todayStr()

  function shift(n: number) {
    setView((v) => {
      const d = new Date(v.y, v.m + n, 1)
      return { y: d.getFullYear(), m: d.getMonth() }
    })
  }

  return (
    <div className="mt-2 rounded-[16px] border border-line bg-white p-3 shadow-1">
      <div className="mb-2 flex items-center justify-between">
        <button
          type="button"
          onClick={() => shift(-1)}
          aria-label="上一個月"
          className="flex h-10 w-10 items-center justify-center rounded-[10px] text-ink-2 active:bg-surface-2"
        >
          <Icon name="chevL" size={15} />
        </button>
        <div className="num text-[15px] font-bold">
          {view.y} 年 {view.m + 1} 月
        </div>
        <button
          type="button"
          onClick={() => shift(1)}
          aria-label="下一個月"
          className="flex h-10 w-10 items-center justify-center rounded-[10px] text-ink-2 active:bg-surface-2"
        >
          <Icon name="chevR" size={15} />
        </button>
      </div>
      <div className="grid grid-cols-7 text-center text-[12px] font-bold text-ink-3">
        {WEEKDAY.map((w) => (
          <div key={w} className="py-1">
            {w}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-1">
        {cells.map((d, i) => {
          if (d == null) return <div key={`e${i}`} />
          const date = ymd(view.y, view.m, d)
          const dayN = tripDayIndex(date, tripStart, tripEnd)
          const selected = date === value
          const inRange = !!rangeFrom && !!value && date > rangeFrom && date < value
          const isFrom = !!rangeFrom && date === rangeFrom
          return (
            <button
              key={date}
              type="button"
              onClick={() => onPick(date)}
              aria-label={`${view.m + 1} 月 ${d} 日${dayN ? `，旅程第 ${dayN} 天` : ''}`}
              aria-pressed={selected}
              className={`mx-auto flex h-[46px] w-full max-w-[46px] flex-col items-center justify-center rounded-[12px] leading-none transition active:scale-95 ${
                selected
                  ? 'bg-primary text-white'
                  : isFrom
                    ? 'bg-primary-soft text-primary-deep ring-2 ring-primary'
                    : inRange
                      ? 'bg-primary-soft text-primary-deep'
                      : dayN
                        ? 'bg-primary-softer text-ink'
                        : 'text-ink-2'
              } ${date === today && !selected ? 'underline decoration-2 underline-offset-4' : ''}`}
            >
              <span className="num text-[15px] font-bold">{d}</span>
              {dayN && (
                <span className={`num mt-[3px] text-[10px] font-bold ${selected ? 'text-white/85' : 'text-primary-deep'}`}>
                  D{dayN}
                </span>
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}

// ---- 雙圈 24 小時錶盤 ----

const DIAL = 248 // 錶盤直徑
const R_OUT = 100 // 外圈 0–11、分鐘
const R_IN = 64 // 內圈 12–23

function polar(deg: number, r: number): { left: number; top: number } {
  const rad = (deg * Math.PI) / 180
  return { left: DIAL / 2 + r * Math.sin(rad), top: DIAL / 2 - r * Math.cos(rad) }
}

export function ClockPanel({
  value,
  onChange,
  onDone,
}: {
  value: string // 'HH:MM' 或 ''
  onChange: (v: string) => void
  onDone: () => void
}) {
  const valid = isTime24(value)
  const h = valid ? Number(value.slice(0, 2)) : null
  const m = valid ? Number(value.slice(3, 5)) : null
  const [mode, setMode] = useState<'h' | 'm'>('h')
  const [typing, setTyping] = useState(false)
  const [text, setText] = useState(value)
  const dialRef = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)

  function emit(nh: number, nm: number) {
    onChange(`${String(nh).padStart(2, '0')}:${String(nm).padStart(2, '0')}`)
  }

  function pick(e: ReactPointerEvent<HTMLDivElement>) {
    const rect = dialRef.current?.getBoundingClientRect()
    if (!rect) return
    const dx = e.clientX - (rect.left + rect.width / 2)
    const dy = e.clientY - (rect.top + rect.height / 2)
    const scale = rect.width / DIAL
    const dist = Math.hypot(dx, dy) / scale
    let angle = (Math.atan2(dx, -dy) * 180) / Math.PI
    if (angle < 0) angle += 360
    if (mode === 'h') {
      const idx = Math.round(angle / 30) % 12
      const nh = dist < (R_OUT + R_IN) / 2 ? idx + 12 : idx
      emit(nh, m ?? 0)
    } else {
      // 點在 5 分刻度附近吸附到整 5 分，拖曳時才細到 1 分
      const m5 = (Math.round(angle / 30) * 5) % 60
      const nm = Math.abs(angle - Math.round(angle / 30) * 30) < 4 ? m5 : Math.round(angle / 6) % 60
      emit(h ?? 0, nm)
    }
  }

  const handDeg = mode === 'h' ? ((h ?? 0) % 12) * 30 : (m ?? 0) * 6
  const handR = mode === 'h' ? (h != null && h >= 12 ? R_IN : R_OUT) : R_OUT
  const showHand = mode === 'h' ? h != null : m != null
  const knob = polar(handDeg, handR)

  return (
    <div className="mt-2 rounded-[16px] border border-line bg-white p-3 shadow-1">
      <div className="flex items-center justify-between">
        <div className="num flex items-center gap-1 text-[30px] font-bold leading-none">
          <button
            type="button"
            onClick={() => {
              setTyping(false)
              setMode('h')
            }}
            aria-label="選小時"
            className={`rounded-[10px] px-2 py-1 ${mode === 'h' && !typing ? 'bg-primary-soft text-primary-deep' : 'text-ink'}`}
          >
            {h != null ? String(h).padStart(2, '0') : '--'}
          </button>
          <span className="text-ink-3">:</span>
          <button
            type="button"
            onClick={() => {
              setTyping(false)
              setMode('m')
            }}
            aria-label="選分鐘"
            className={`rounded-[10px] px-2 py-1 ${mode === 'm' && !typing ? 'bg-primary-soft text-primary-deep' : 'text-ink'}`}
          >
            {m != null ? String(m).padStart(2, '0') : '--'}
          </button>
        </div>
        <button
          type="button"
          onClick={() => {
            setText(value)
            setTyping((t) => !t)
          }}
          aria-label={typing ? '改用錶盤' : '改成直接打字'}
          aria-pressed={typing}
          className={`flex h-10 w-10 items-center justify-center rounded-[10px] ${typing ? 'bg-primary-soft text-primary-deep' : 'text-ink-3'}`}
        >
          <Icon name={typing ? 'clock' : 'keyboard'} size={18} />
        </button>
      </div>

      {typing ? (
        <div className="py-4">
          <Time24Field
            value={text}
            onChange={setText}
            onCommit={(v) => {
              setText(v)
              if (isTime24(v)) onChange(v)
            }}
            className="w-full rounded-[13px] border-[1.5px] border-line-strong bg-surface-2 px-[14px] py-[14px] text-center text-[20px] font-bold outline-none focus:border-primary"
            ariaLabel="輸入時間（24 小時制）"
          />
          <p className="mt-2 text-center text-[12.5px] text-ink-3">直接打 4 碼，例如 1445</p>
        </div>
      ) : (
        <>
          <div
            ref={dialRef}
            role="group"
            aria-label={mode === 'h' ? '小時錶盤：外圈 0 到 11 點，內圈 12 到 23 點' : '分鐘錶盤'}
            onPointerDown={(e) => {
              dragging.current = true
              e.currentTarget.setPointerCapture(e.pointerId)
              pick(e)
            }}
            onPointerMove={(e) => {
              if (dragging.current) pick(e)
            }}
            onPointerUp={() => {
              dragging.current = false
              if (mode === 'h') setMode('m')
            }}
            onPointerCancel={() => {
              dragging.current = false
            }}
            className="relative mx-auto mt-3 touch-none select-none rounded-full bg-surface-2"
            style={{ width: DIAL, height: DIAL }}
          >
            {showHand && (
              <>
                <div
                  className="absolute left-1/2 top-1/2 w-[2px] origin-bottom bg-primary"
                  style={{
                    height: handR,
                    transform: `translate(-50%, -100%) rotate(${handDeg}deg)`,
                  }}
                />
                <div className="absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary" />
                {mode === 'm' && m != null && m % 5 !== 0 && (
                  <div
                    className="absolute h-[34px] w-[34px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary"
                    style={{ left: knob.left, top: knob.top }}
                  />
                )}
              </>
            )}
            {mode === 'h'
              ? Array.from({ length: 24 }, (_, n) => {
                  const inner = n >= 12
                  const p = polar((n % 12) * 30, inner ? R_IN : R_OUT)
                  const on = n === h
                  return (
                    <span
                      key={n}
                      aria-hidden="true"
                      className={`num pointer-events-none absolute flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full font-bold ${
                        inner ? 'h-[30px] w-[30px] text-[13px]' : 'h-[36px] w-[36px] text-[16px]'
                      } ${on ? 'bg-primary text-white' : inner ? 'text-ink-3' : 'text-ink'}`}
                      style={{ left: p.left, top: p.top }}
                    >
                      {inner ? n : String(n).padStart(2, '0')}
                    </span>
                  )
                })
              : Array.from({ length: 12 }, (_, i) => {
                  const n = i * 5
                  const p = polar(i * 30, R_OUT)
                  const on = n === m
                  return (
                    <span
                      key={n}
                      aria-hidden="true"
                      className={`num pointer-events-none absolute flex h-[36px] w-[36px] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-[15px] font-bold ${
                        on ? 'bg-primary text-white' : 'text-ink'
                      }`}
                      style={{ left: p.left, top: p.top }}
                    >
                      {String(n).padStart(2, '0')}
                    </span>
                  )
                })}
          </div>
          <p className="mt-2 text-center text-[12.5px] text-ink-3">
            {mode === 'h' ? '外圈 0–11 點、內圈 12–23 點' : '點 5 分刻度，或拖曳調到 1 分'}
          </p>
        </>
      )}

      <button
        type="button"
        onClick={onDone}
        className="mt-3 w-full rounded-[12px] bg-primary-soft py-[11px] text-[14px] font-bold text-primary-deep active:scale-[0.99]"
      >
        完成
      </button>
    </div>
  )
}
