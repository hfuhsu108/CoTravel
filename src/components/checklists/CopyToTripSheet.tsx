import { useEffect, useState } from 'react'
import { listMyTrips } from '../../lib/api'
import { errMessage } from '../../lib/errMessage'
import { formatRange } from '../../lib/date'
import type { TripWithMembers } from '../../lib/types'
import Sheet from '../ui/Sheet'
import Icon from '../Icon'

interface CopyToTripSheetProps {
  currentTripId: string
  listTitle: string
  onCopy: (targetTripId: string) => Promise<void>
  onClose: () => void
}

// 把清單複製到另一趟旅程（下一趟重用行李/伴手禮清單）。
// 只列自己是成員的旅程——RLS 也會擋掉其他旅程，這裡先過濾避免給出會失敗的選項。
export default function CopyToTripSheet({
  currentTripId,
  listTitle,
  onCopy,
  onClose,
}: CopyToTripSheetProps) {
  const [trips, setTrips] = useState<TripWithMembers[]>([])
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    listMyTrips()
      .then((rows) => {
        if (active) setTrips(rows.filter((t) => t.id !== currentTripId))
      })
      .catch((e) => {
        if (active) setError(errMessage(e))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [currentTripId])

  async function handlePick(tripId: string) {
    setBusyId(tripId)
    setError(null)
    try {
      await onCopy(tripId)
      onClose()
    } catch (e) {
      setError(errMessage(e))
      setBusyId(null)
    }
  }

  return (
    <Sheet onClose={onClose} className="pb-[34px]">
      <div className="flex flex-none items-center justify-between px-[22px] pt-[6px]">
        <h2 className="text-xl font-bold">複製到其他旅程</h2>
        <button type="button" onClick={onClose} aria-label="關閉" className="text-ink-2">
          <Icon name="x" size={20} />
        </button>
      </div>
      <p className="flex-none px-[22px] pt-2 text-[13px] text-ink-3">
        把「{listTitle}」複製過去（勾選狀態會重置）
      </p>
      <div className="min-h-0 flex-1 overflow-y-auto px-[22px] py-3">
        {loading ? (
          <p className="py-6 text-center text-[14px] text-ink-3">載入中…</p>
        ) : trips.length === 0 ? (
          <p className="py-6 text-center text-[14px] leading-[1.6] text-ink-3">
            沒有其他旅程可複製。
            <br />
            建立新旅程後就能把清單帶過去。
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {trips.map((t) => (
              <button
                key={t.id}
                type="button"
                disabled={busyId != null}
                onClick={() => void handlePick(t.id)}
                className="flex items-center gap-3 rounded-lg bg-surface-2 px-[14px] py-[12px] text-left active:scale-[0.99] disabled:opacity-50"
              >
                <span className="flex h-9 w-9 flex-none items-center justify-center rounded-[11px] bg-primary-soft text-primary-deep">
                  <Icon name="pin" size={17} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-bold">{t.name}</span>
                  <span className="block text-[12.5px] text-ink-3">
                    {formatRange(t.start_date, t.end_date) || t.destination || '未設定日期'}
                  </span>
                </span>
                {busyId === t.id && <span className="flex-none text-[12px] text-ink-3">複製中…</span>}
              </button>
            ))}
          </div>
        )}
        {error && <p className="pt-3 text-center text-[13px] text-danger-ink">{error}</p>}
      </div>
    </Sheet>
  )
}
