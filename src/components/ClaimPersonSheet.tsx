import { useState } from 'react'
import { useAuth } from '../lib/auth'
import { useTripRealtime } from '../lib/tripRealtime'
import { claimTripPerson } from '../lib/people'
import { useOnline } from '../lib/useOnline'
import { errMessage } from '../lib/errMessage'
import Sheet, { SheetCloseButton } from './ui/Sheet'
import Button from './ui/Button'
import Icon from './Icon'

// 旅伴用邀請碼加入後：列出還沒人選的名稱，讓對方點自己是哪一位（使用者 2026-12-16 選定），當場也能改名。
// 關掉不選：這次進旅程不再問，下次進來再問（名額仍空著）。
export default function ClaimPersonSheet() {
  const { user } = useAuth()
  const meId = user?.id ?? ''
  const online = useOnline()
  const { people, reloadPeople } = useTripRealtime()
  const [dismissed, setDismissed] = useState(false)
  const open = people.filter((p) => !p.user_id)
  const needed = !!meId && online && people.length > 0 && !people.some((p) => p.user_id === meId) && open.length > 0

  const [pick, setPick] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!needed || dismissed) return null
  const chosen = open.find((p) => p.id === pick) ?? (open.length === 1 ? open[0] : null)

  async function confirm() {
    if (!chosen) return
    setBusy(true)
    setError(null)
    try {
      await claimTripPerson(chosen.id, name.trim() || undefined)
      await reloadPeople()
    } catch (e) {
      setError(errMessage(e))
      setBusy(false)
    }
  }

  return (
    <Sheet onClose={() => setDismissed(true)}>
      <div className="flex min-h-0 flex-col px-[22px] pb-[30px] pt-2">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-xl font-bold">你是哪一位？</h2>
          <SheetCloseButton onClick={() => setDismissed(true)} />
        </div>
        <p className="mb-4 text-[13.5px] leading-[1.6] text-ink-3">
          旅伴已經先幫你取好名稱。選你自己那個，這趟旅程裡就會用這個名稱顯示你。
        </p>

        <div role="radiogroup" aria-label="選擇你的名稱" className="flex flex-col gap-2">
          {open.map((p) => {
            const on = chosen?.id === p.id
            return (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => {
                  setPick(p.id)
                  setName('')
                }}
                className={`flex min-h-[52px] items-center gap-3 rounded-[14px] border-[1.5px] px-4 text-left text-[16px] font-bold transition ${
                  on ? 'border-primary bg-primary-softer text-primary-deep' : 'border-line-strong bg-white text-ink'
                }`}
              >
                <Icon name={on ? 'check' : 'users'} size={16} className={on ? 'text-primary' : 'text-ink-3'} />
                {p.name}
              </button>
            )
          })}
        </div>

        {chosen && (
          <label className="mt-4 flex flex-col gap-[7px]">
            <span className="text-[13px] font-bold text-ink-2">想換個名稱？（選填，之後也能在設定改）</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={chosen.name}
              maxLength={20}
              className="rounded-[13px] border-[1.5px] border-line-strong bg-surface-2 px-[14px] py-[13px] text-[15px] outline-none focus:border-primary focus:bg-white"
            />
          </label>
        )}

        {error && <div className="mt-3 rounded-md bg-warn-soft px-3 py-2 text-[13px] text-warn-ink">{error}</div>}

        <div className="pt-4">
          <Button variant="primary" block disabled={!chosen || busy} onClick={() => void confirm()}>
            <Icon name="check" size={18} /> {busy ? '儲存中…' : chosen ? `我是「${name.trim() || chosen.name}」` : '請先選一個'}
          </Button>
        </div>
      </div>
    </Sheet>
  )
}
