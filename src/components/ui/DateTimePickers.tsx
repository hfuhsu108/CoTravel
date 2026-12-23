import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { tripDayIndex } from '../../lib/date'
import { formatDurationZh } from '../../lib/time'
import Icon, { type IconName } from '../Icon'
import Time24Field, { isTime24 } from './Time24Field'

// 全 App 共用的日期／時間／時長輸入（使用者定案：日期在欄位下方展開月曆、時間用雙圈 24 小時錶盤；
// 2026-12-23「時間的部分可以有一致輸入選單」：地點、交通、提醒也改用這一套，時長另有加減選單）。
// 觸發鈕與面板分開：同一列兩個觸發鈕（日期＋時間）共用下方一塊展開區，一次只開一個由父層管。

const WEEKDAY = ['日', '一', '二', '三', '四', '五', '六']

function ymd(y: number, m: number, d: number): string {
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

// 欄位在畫面下方時，展開的選單會開在看不到的地方：只捲最近的捲動區讓它露出來。
// 不用 scrollIntoView：它會連帶捲動外層容器，把整個版面推歪
function useRevealPanel() {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    const scroller = el?.closest<HTMLElement>('.overflow-y-auto')
    if (!el || !scroller) return
    const box = el.getBoundingClientRect()
    const view = scroller.getBoundingClientRect()
    const hidden = box.bottom + 12 - view.bottom
    // 上面留 90px：連同欄位本身一起看得到
    if (hidden > 0) scroller.scrollTop += Math.min(hidden, Math.max(0, box.top - view.top - 90))
  }, [])
  return ref
}

function PanelFooter({ onClear, onDone }: { onClear?: () => void; onDone: () => void }) {
  return (
    <div className="mt-3 flex gap-2">
      {onClear && (
        <button
          type="button"
          onClick={onClear}
          className="min-h-[44px] flex-none rounded-md bg-line px-5 text-base font-bold text-ink-2 active:scale-[0.99]"
        >
          清除
        </button>
      )}
      <button
        type="button"
        onClick={onDone}
        className="min-h-[44px] flex-1 rounded-md bg-primary-soft text-base font-bold text-primary-deep active:scale-[0.99]"
      >
        完成
      </button>
    </div>
  )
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
  icon?: IconName // 上方已有欄名、一列三格的窄欄位不放圖示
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
      className={`flex min-h-[50px] w-full min-w-0 items-center gap-2 rounded-md border-[1.5px] ${icon ? 'px-[12px]' : 'px-[8px]'} text-left text-base outline-none transition active:scale-[0.99] ${
        open
          ? 'border-primary bg-white'
          : invalid
            ? 'border-warn bg-surface-2'
            : 'border-line-strong bg-surface-2'
      }`}
    >
      {icon && <Icon name={icon} size={16} className="flex-none text-primary" />}
      <span className={`num min-w-0 flex-1 truncate ${icon ? '' : 'text-center'} ${text ? 'font-bold text-ink' : 'text-ink-3'}`}>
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
  solidFrom = false,
}: {
  value: string // 'YYYY-MM-DD' 或 ''
  onPick: (date: string) => void
  tripStart: string | null
  tripEnd: string | null
  openAt?: string | null // 沒有值時打開哪個月（預設旅程第一天）
  rangeFrom?: string | null // 退房日月曆：把入住日到所選日之間塗色
  solidFrom?: boolean // 旅程日期：出發與回程在同一個月曆選，兩端都用實心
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

  const panelRef = useRevealPanel()
  return (
    <div ref={panelRef} data-picker className="mt-2 rounded-lg border border-line bg-white p-3 shadow-1">
      <div className="mb-2 flex items-center justify-between">
        <button
          type="button"
          onClick={() => shift(-1)}
          aria-label="上一個月"
          className="flex h-10 w-10 items-center justify-center rounded-md text-ink-2 active:bg-surface-2"
        >
          <Icon name="chevL" size={15} />
        </button>
        <div className="num text-base font-bold">
          {view.y} 年 {view.m + 1} 月
        </div>
        <button
          type="button"
          onClick={() => shift(1)}
          aria-label="下一個月"
          className="flex h-10 w-10 items-center justify-center rounded-md text-ink-2 active:bg-surface-2"
        >
          <Icon name="chevR" size={15} />
        </button>
      </div>
      <div className="grid grid-cols-7 text-center text-xs font-bold text-ink-3">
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
              aria-pressed={selected || (solidFrom && isFrom)}
              className={`mx-auto flex h-[46px] w-full max-w-[46px] flex-col items-center justify-center rounded-md leading-none transition active:scale-95 ${
                selected || (solidFrom && isFrom)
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
              <span className="num text-base font-bold">{d}</span>
              {dayN && (
                <span className={`num mt-[3px] text-xs font-bold ${selected ? 'text-white/85' : 'text-primary-deep'}`}>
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
  onClear,
}: {
  value: string // 'HH:MM' 或 ''
  onChange: (v: string) => void
  onDone: () => void
  onClear?: () => void // 可以不填的時間才給
}) {
  const panelRef = useRevealPanel()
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
    <div ref={panelRef} data-picker className="mt-2 rounded-lg border border-line bg-white p-3 shadow-1">
      <div className="flex items-center justify-between">
        <div className="num flex items-center gap-1 text-2xl font-bold leading-none">
          <button
            type="button"
            onClick={() => {
              setTyping(false)
              setMode('h')
            }}
            aria-label="選小時"
            className={`rounded-md px-2 py-1 ${mode === 'h' && !typing ? 'bg-primary-soft text-primary-deep' : 'text-ink'}`}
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
            className={`rounded-md px-2 py-1 ${mode === 'm' && !typing ? 'bg-primary-soft text-primary-deep' : 'text-ink'}`}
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
          className={`flex h-10 w-10 items-center justify-center rounded-md ${typing ? 'bg-primary-soft text-primary-deep' : 'text-ink-3'}`}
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
            className="w-full rounded-md border-[1.5px] border-line-strong bg-surface-2 px-[14px] py-[14px] text-center text-xl font-bold outline-none focus:border-primary"
            ariaLabel="輸入時間（24 小時制）"
          />
          <p className="mt-2 text-center text-sm text-ink-3">直接打 4 碼，例如 1445</p>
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
                        inner ? 'h-[30px] w-[30px] text-sm' : 'h-[36px] w-[36px] text-base'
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
                      className={`num pointer-events-none absolute flex h-[36px] w-[36px] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-base font-bold ${
                        on ? 'bg-primary text-white' : 'text-ink'
                      }`}
                      style={{ left: p.left, top: p.top }}
                    >
                      {String(n).padStart(2, '0')}
                    </span>
                  )
                })}
          </div>
          <p className="mt-2 text-center text-sm text-ink-3">
            {mode === 'h' ? '外圈 0–11 點、內圈 12–23 點' : '點 5 分刻度，或拖曳調到 1 分'}
          </p>
        </>
      )}

      <PanelFooter onClear={onClear} onDone={onDone} />
    </div>
  )
}

// ---- 時長（停留、交通、提前多久） ----

const MAX_MINUTES = 30 * 1440

export function DurationPanel({
  value,
  onChange,
  onDone,
  onClear,
  presets,
  withDays = false,
}: {
  value: number | null // 分鐘
  onChange: (min: number) => void
  onDone: (picked?: number) => void // 點常用時長會直接帶值收合：此時外層 state 還沒更新，不能讀舊的
  onClear?: () => void
  presets?: number[] // 常用時長，點一下就選好
  withDays?: boolean
}) {
  const panelRef = useRevealPanel()
  const total = value ?? 0
  const days = withDays ? Math.floor(total / 1440) : 0
  const hours = Math.floor((total - days * 1440) / 60)
  const mins = total % 60
  const emit = (n: number) => onChange(Math.min(MAX_MINUTES, Math.max(0, n)))
  const units = [
    ...(withDays ? [{ label: '天', n: days, size: 1440, step: 1440 }] : []),
    { label: '小時', n: hours, size: 60, step: 60 },
    { label: '分', n: mins, size: 1, step: 5 },
  ]

  return (
    <div ref={panelRef} data-picker className="mt-2 rounded-lg border border-line bg-white p-3 shadow-1">
      {presets && (
        <div className="mb-3 grid grid-cols-3 gap-2">
          {presets.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => {
                emit(p)
                onDone(p)
              }}
              aria-pressed={value === p}
              className={`num min-h-[44px] rounded-md border text-sm font-bold active:scale-95 ${
                value === p
                  ? 'border-primary-deep bg-primary-soft text-primary-deep'
                  : 'border-line-strong bg-surface text-ink-2'
              }`}
            >
              {formatDurationZh(p)}
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-col gap-2">
        {units.map((u) => (
          <div key={u.label} className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => emit(total - u.step)}
              disabled={total < u.step}
              aria-label={`減 ${u.step / u.size} ${u.label}`}
              className="flex h-11 w-14 flex-none items-center justify-center rounded-md bg-surface-2 text-primary-deep active:scale-95 disabled:bg-off disabled:text-off-ink"
            >
              <Icon name="minus" size={15} />
            </button>
            <label className="flex h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-md border border-line-strong bg-surface-2 focus-within:border-primary focus-within:bg-white">
              <input
                inputMode="numeric"
                value={value == null ? '' : u.n}
                placeholder="0"
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => {
                  const n = Number.parseInt(e.target.value.replace(/\D/g, '').slice(0, 4), 10) || 0
                  emit(total + (n - u.n) * u.size)
                }}
                aria-label={u.label === '分' ? '分鐘' : u.label}
                className="num w-10 bg-transparent text-right text-lg font-bold text-ink outline-none placeholder:text-ink-3"
              />
              <span className="w-8 text-sm text-ink-2">{u.label}</span>
            </label>
            <button
              type="button"
              onClick={() => emit(total + u.step)}
              aria-label={`加 ${u.step / u.size} ${u.label}`}
              className="flex h-11 w-14 flex-none items-center justify-center rounded-md bg-surface-2 text-primary-deep active:scale-95"
            >
              <Icon name="plus" size={15} />
            </button>
          </div>
        ))}
      </div>
      <PanelFooter onClear={onClear} onDone={() => onDone()} />
    </div>
  )
}
