import { useState } from 'react'
import { formatDateParen } from '../../lib/date'
import { errMessage } from '../../lib/errMessage'
import { placeFlight, unplacedAirports } from '../../lib/flightPlacement'
import type { FlightView } from '../../lib/transports'

interface UnplacedFlightProps {
  flight: FlightView
  tripStart: string | null
  tripEnd: string | null
  showFlightNo?: boolean // 不在航班卡裡時要說是哪一班
  onPlaced: () => void
}

// 「有機票、但沒排進行程」：文件頁的航班卡與設定頁改期後共用。
// 只提醒、不自動排回：也可能是使用者自己把機場移出行程（Codex 2026-12-29）
export default function UnplacedFlight({ flight, tripStart, tripEnd, showFlightNo, onPlaced }: UnplacedFlightProps) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ends = unplacedAirports(flight, tripStart, tripEnd)
  if (ends.length === 0) return null
  const dates = [...new Set(ends.map((e) => formatDateParen(e.date)))].join('、')

  async function place() {
    setBusy(true)
    setError(null)
    try {
      await placeFlight(flight)
      onPlaced()
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-3 rounded-md bg-warn-soft px-3 py-2 text-sm leading-[1.5] text-warn-ink">
      <div className="flex items-center gap-3">
        <span className="min-w-0 flex-1">
          {showFlightNo && <b className="num">{flight.transport.flight_no?.trim() || '航班'}　</b>}
          {ends.map((e) => e.item.name).join('、')}沒排進行程
        </span>
        <button
          type="button"
          disabled={busy}
          onClick={(e) => {
            e.stopPropagation() // 航班卡整張可點，會開編輯
            void place()
          }}
          className="num min-h-[40px] flex-none font-bold underline underline-offset-2 disabled:opacity-60"
        >
          {busy ? '排入中…' : `排回 ${dates}`}
        </button>
      </div>
      {error && <div className="text-danger-ink">{error}</div>}
    </div>
  )
}
