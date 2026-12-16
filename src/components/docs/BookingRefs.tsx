import { useState } from 'react'
import type { BookingRef, TripMemberWithProfile, TripPerson } from '../../lib/types'
import { memberName, personTone } from '../../lib/people'
import Icon from '../Icon'

// 訂位代號（線上報到用）：卡片上的收合清單＋表單裡的編輯列。
// 一航班可多個代號（兩人分開訂），同一代號可跨航班（來回、轉機）——後者靠表單「沿用」建議填入。
// who 指旅伴名額（trip_people.id），旅伴還沒加入也能標；舊資料的 user_id 仍認得。

type Tone = 'me' | 'pt' | 'both'

function whoOf(
  who: string,
  people: TripPerson[],
  members: TripMemberWithProfile[],
  meId: string,
): { label: string; tone: Tone } {
  if (who === 'both') return { label: '兩人', tone: 'both' }
  const p = people.find((x) => x.id === who)
  if (p) return { label: p.name, tone: personTone(p, meId) }
  const m = members.find((x) => x.user_id === who)
  return { label: memberName(m, '成員'), tone: who === meId ? 'me' : 'pt' }
}

const TONE_CLASS: Record<Tone, string> = {
  me: 'bg-primary-soft text-primary-deep',
  pt: 'bg-pink-soft text-pink-deep',
  both: 'bg-line text-ink-2',
}

function WhoTag({ label, tone }: { label: string; tone: Tone }) {
  return (
    <span className={`flex-none rounded-full px-2 py-px text-[12px] font-bold ${TONE_CLASS[tone]}`}>{label}</span>
  )
}

// 等寬字＋字距：0/O、1/I 分得開，報到時照抄不出錯
const CODE_FONT = "font-['Consolas','Cascadia_Mono',ui-monospace,monospace] font-bold tracking-[0.1em]"

export function BookingCodes({
  refs,
  people,
  members,
  meId,
  onCopy,
}: {
  refs: BookingRef[]
  people: TripPerson[]
  members: TripMemberWithProfile[]
  meId: string
  onCopy: (code: string) => void
}) {
  const [open, setOpen] = useState(false)
  if (refs.length === 0) return null
  const named = [
    ...new Set(refs.filter((r) => r.who !== 'both').map((r) => whoOf(r.who, people, members, meId).label)),
  ]

  return (
    // 卡片本身點了是「編輯」：代號區的點擊一律攔下，只做收合／複製
    <div className="mt-3" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex min-h-[44px] w-full items-center gap-2 rounded-[12px] border-[1.5px] border-primary-soft bg-white px-3 text-left text-[13.5px] font-bold text-ink-2 active:scale-[0.99]"
      >
        <Icon name="id" size={15} className="flex-none text-primary" />
        <span className="min-w-0 flex-1 truncate">
          訂位代號 · <span className="num">{refs.length}</span> 個{named.length > 0 && `（${named.join('、')}）`}
        </span>
        <Icon name="chevD" size={14} className={`flex-none text-ink-3 transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="mt-[6px] flex flex-col gap-[6px]">
          {refs.map((r, i) => {
            const w = whoOf(r.who, people, members, meId)
            return (
              <button
                key={`${r.code}-${i}`}
                type="button"
                onClick={() => onCopy(r.code)}
                aria-label={`複製訂位代號 ${r.code.split('').join(' ')}（${w.label}）`}
                className="flex min-h-[44px] w-full items-center gap-2 rounded-[12px] border-[1.5px] border-primary-soft bg-white px-3 text-left active:scale-[0.99]"
              >
                <WhoTag {...w} />
                <span className={`min-w-0 flex-1 select-text truncate text-[20px] text-ink ${CODE_FONT}`}>{r.code}</span>
                <span className="flex flex-none items-center gap-1 text-[12.5px] font-bold text-primary-deep">
                  <Icon name="copy" size={13} /> 複製
                </span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

export interface RefSuggestion {
  ref: BookingRef
  from: string // 來自哪個航班（顯示用，如 'AE362'）
}

export function BookingRefsEditor({
  value,
  onChange,
  people,
  members,
  meId,
  suggestions,
}: {
  value: BookingRef[]
  onChange: (next: BookingRef[]) => void
  people: TripPerson[]
  members: TripMemberWithProfile[]
  meId: string
  suggestions: RefSuggestion[]
}) {
  // 選項：兩人＋兩個名額（我的排第一）；名額表還沒建（第 13 節 SQL 未跑）時退回已加入成員
  const mineFirst = <T,>(arr: T[], isMine: (x: T) => boolean) =>
    [...arr].sort((a, b) => Number(isMine(b)) - Number(isMine(a)))
  const options: { who: string; label: string; tone: Tone }[] = [
    { who: 'both', label: '兩人', tone: 'both' },
    ...(people.length > 0
      ? mineFirst(people, (p) => p.user_id === meId).map((p) => ({ who: p.id, label: p.name, tone: personTone(p, meId) }))
      : mineFirst(members, (m) => m.user_id === meId).map((m) => ({
          who: m.user_id,
          ...whoOf(m.user_id, people, members, meId),
        }))),
  ]
  const have = new Set(value.map((r) => r.code.trim().toUpperCase()).filter(Boolean))
  const offer = suggestions.filter((s) => !have.has(s.ref.code.toUpperCase()))

  function patch(i: number, p: Partial<BookingRef>) {
    onChange(value.map((r, j) => (j === i ? { ...r, ...p } : r)))
  }

  return (
    <div className="flex flex-col gap-2">
      {value.map((r, i) => (
        <div key={i} className="flex flex-col gap-[6px] rounded-[13px] border border-line bg-surface-2 p-2">
          <div className="flex items-center gap-2">
            <input
              value={r.code}
              onChange={(e) => patch(i, { code: e.target.value.toUpperCase().replace(/\s/g, '') })}
              placeholder="例如 54EODZ"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              maxLength={20}
              aria-label={`訂位代號 ${i + 1}`}
              className={`min-w-0 flex-1 rounded-[11px] border-[1.5px] border-line-strong bg-white px-3 py-[10px] text-[17px] text-ink outline-none focus:border-primary ${CODE_FONT}`}
            />
            <button
              type="button"
              onClick={() => onChange(value.filter((_, j) => j !== i))}
              aria-label={`移除訂位代號 ${i + 1}`}
              className="flex h-10 w-10 flex-none items-center justify-center rounded-[10px] text-ink-3 active:scale-90"
            >
              <Icon name="x" size={16} />
            </button>
          </div>
          <div role="radiogroup" aria-label="這個代號是誰的" className="flex flex-wrap gap-[6px]">
            {options.map((o) => {
              const on = r.who === o.who
              return (
                <button
                  key={o.who}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => patch(i, { who: o.who })}
                  className={`min-h-[36px] rounded-[10px] px-3 text-[13px] font-bold transition ${
                    on
                      ? o.tone === 'pt'
                        ? 'bg-pink text-white'
                        : o.tone === 'me'
                          ? 'bg-primary text-white'
                          : 'bg-ink-2 text-white'
                      : 'border border-line-strong bg-white text-ink-3'
                  }`}
                >
                  {o.label}
                </button>
              )
            })}
          </div>
        </div>
      ))}

      <button
        type="button"
        onClick={() => onChange([...value, { code: '', who: 'both' }])}
        className="flex min-h-[44px] items-center gap-[6px] self-start rounded-[10px] px-1 text-[14px] font-bold text-primary-deep"
      >
        <Icon name="plus" size={14} /> {value.length === 0 ? '新增訂位代號' : '再加一個代號'}
      </button>

      {offer.length > 0 && (
        <div>
          <p className="mb-[6px] text-[12.5px] text-ink-3">沿用本趟已填的代號（同一筆訂位的來回、轉機）：</p>
          <div className="flex flex-wrap gap-[6px]">
            {offer.map((s) => {
              const w = whoOf(s.ref.who, people, members, meId)
              return (
                <button
                  key={`${s.ref.code}-${s.ref.who}`}
                  type="button"
                  onClick={() => onChange([...value.filter((r) => r.code.trim()), { ...s.ref }])}
                  className="flex min-h-[38px] items-center gap-[6px] rounded-[10px] border border-dashed border-line-strong bg-white px-3 text-[13px] font-bold text-ink-2 active:scale-95"
                >
                  <Icon name="link" size={12} className="text-primary" />
                  <span className={CODE_FONT}>{s.ref.code}</span>
                  {w.tone !== 'both' && <WhoTag {...w} />}
                  <span className="num font-semibold text-ink-3">{s.from}</span>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
