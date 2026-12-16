import { useState } from 'react'
import { useAuth } from '../../../lib/auth'
import { useTripRealtime } from '../../../lib/tripRealtime'
import { renameTripPerson } from '../../../lib/people'
import { errMessage } from '../../../lib/errMessage'
import { useUnsavedGuard } from '../../../lib/unsavedGuard'
import type { TripPerson } from '../../../lib/types'
import Icon from '../../../components/Icon'

// 設定→旅伴：兩人在這趟旅程顯示的名稱（全 App 在這趟內都用它）。
// 旅伴還沒加入也能先填好；兩人都能改兩個名字（使用者 2026-12-16 選定）。
export default function PeoplePanel() {
  const { user, offlineUser } = useAuth()
  const meId = user?.id ?? offlineUser?.id ?? ''
  const { people, reloadPeople } = useTripRealtime()

  if (people.length === 0) {
    return (
      <p className="rounded-lg border border-line bg-surface-2 px-3 py-4 text-[13px] leading-[1.6] text-ink-3">
        讀不到旅伴名單。若剛更新版本，請先在 Supabase 執行 schema.sql 第 13 節；離線時也無法修改。
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="px-1 text-[13px] leading-[1.6] text-ink-3">
        這兩個名稱會用在這趟旅程的所有地方（通知、清單、訂位代號…）。旅伴用邀請碼加入時，會選自己是哪一位。
      </p>
      {people.map((p) => (
        <PersonRow key={p.id} person={p} meId={meId} onSaved={reloadPeople} />
      ))}
    </div>
  )
}

function PersonRow({ person, meId, onSaved }: { person: TripPerson; meId: string; onSaved: () => Promise<void> }) {
  const [draft, setDraft] = useState(person.name)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [savedFlash, setSavedFlash] = useState(false)
  const mine = person.user_id === meId
  const dirty = !busy && draft.trim() !== person.name

  // 對方改了名稱（即時同步）：我沒在改這格就跟著換；正在打字的不蓋掉
  const [lastRemote, setLastRemote] = useState(person.name)
  if (person.name !== lastRemote) {
    setLastRemote(person.name)
    if (draft.trim() === lastRemote) setDraft(person.name)
  }

  useUnsavedGuard(dirty)

  async function save() {
    if (!dirty) return
    if (!draft.trim()) {
      setError('名稱不可空白')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await renameTripPerson(person.id, draft)
      await onSaved()
      setSavedFlash(true)
      window.setTimeout(() => setSavedFlash(false), 1500)
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const status = mine ? '你' : person.user_id ? '已加入' : '尚未加入'

  return (
    <div className="rounded-lg bg-surface p-[14px] shadow-1">
      <div className="mb-2 flex items-center gap-2">
        <span
          className={`h-3 w-3 flex-none rounded-full ${mine ? 'bg-primary' : 'bg-pink'}`}
          aria-hidden="true"
        />
        <span className="text-[13px] font-bold text-ink-2">{person.sort === 0 ? '建立者' : '旅伴'}</span>
        <span
          className={`ml-auto rounded-full px-2 py-px text-[12px] font-bold ${
            person.user_id ? 'bg-ok-soft text-ok-ink' : 'bg-line text-ink-3'
          }`}
        >
          {status}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => void save()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          }}
          maxLength={20}
          aria-label={`${person.sort === 0 ? '建立者' : '旅伴'}的顯示名稱`}
          className="min-w-0 flex-1 rounded-[12px] border-[1.5px] border-line-strong bg-surface-2 px-3 py-[11px] text-[15px] font-bold outline-none focus:border-primary focus:bg-white"
        />
        {savedFlash && (
          <span className="flex flex-none items-center gap-1 text-[13px] font-bold text-ok-ink">
            <Icon name="check" size={13} /> 已儲存
          </span>
        )}
      </div>
      {!person.user_id && (
        <p className="mt-2 text-[12.5px] text-ink-3">旅伴加入時會選這個名稱，之後兩人都能再改。</p>
      )}
      {error && <p className="mt-2 rounded-md bg-warn-soft px-3 py-2 text-[12.5px] text-warn-ink">{error}</p>}
    </div>
  )
}
