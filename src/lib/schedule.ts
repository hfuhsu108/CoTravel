// 三時間排程推算（功能 4）：抵達(scheduled_time)／停留(stay_minutes)／離開(departure_time)。
// 原則：DB 只存使用者手填值；有效時間於此即時推算，故永不覆寫手填值。
// 單站內 離開 = 抵達 + 停留（補空欄）；跨站 下站抵達 = 上站離開 + 交通分鐘（補空欄）。
import type { Item, Transport } from './types'
import { tzOffsetMinutes } from './time'

export interface EffTime {
  arrival: number | null // 距 00:00 的分鐘（跨站串接後可能 >1440）
  stay: number | null // 停留分鐘
  departure: number | null
  arrivalManual: boolean // 抵達為手填（非推算）
  stayManual: boolean
  departureManual: boolean
  stayDefault: boolean // 停留用了「未設定→預設 1 小時」（功能：以 1 小時為預設計算）
  latestDeparture: number | null // 為趕上下一站手填抵達，本站最晚離開時刻（反推；無約束則 null）
  ride: Ride | null // 從本站去下一站要搭的班次；沒存班次時刻則 null
}

// 存下的那班車，換算成行程當天的分鐘數（可能 <0 或 >1440）。行程、詳情、離線與警示都用這一份
export interface Ride {
  leave: number // 最晚幾點要出門（含走到車站）
  board: number // 第一班車幾點開
  arrive: number // 幾點到下一站（下一站當地時間）
  missed: boolean // 排定的離開時刻趕不上這班車：不知道下一班幾點，抵達時間未知
  minutes: number | null // 從排定離開到抵達（含等車）；趕不上或沒排時間＝查詢當時存的車程
  early: number // 比查班次時早幾分鐘離開（多出來的都在等車）
}

// 'HH:MM[:SS]' → 分鐘；無效回 null
export function parseHHMM(s: string | null | undefined): number | null {
  if (!s) return null
  const m = /^(\d{1,2}):(\d{2})/.exec(s)
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}

// 分鐘 → 'HH:MM'（取 24h 模，處理跨午夜/負值）
export function formatMin(min: number | null | undefined): string {
  if (min == null || !Number.isFinite(min)) return ''
  const v = ((Math.round(min) % 1440) + 1440) % 1440
  return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`
}

const clockMin = (n: number) => ((n % 1440) + 1440) % 1440
const SAME_NIGHT_MIN = 180

// 步驟只存時刻不存日期，要判斷那班車是哪一天的：抵達時刻減車程＝查班次時排定的離開時刻，
// 以它和現在排定的離開時刻相比。相差 3 小時內視為同一晚（跨午夜也算）；差更多就當作行程那天的時刻，
// 寧可說趕不上、請使用者重查，也不把早上已開走的車說成還趕得上（Codex 2026-12-29）
export function rideOf(t: Transport | null | undefined, departure: number | null, tzShift = 0): Ride | null {
  if (t?.mode !== 'transit' || !t.steps) return null
  const leave = parseHHMM(t.steps[0]?.depart)
  const board = parseHHMM(t.steps.find((s) => s.mode === 'transit')?.depart)
  const arrive = parseHHMM(t.steps[t.steps.length - 1]?.arrive)
  if (leave == null || board == null || arrive == null) return null

  const travel = clockMin(arrive - tzShift - leave)
  const asked = clockMin(arrive - tzShift - (t.duration_min ?? travel))
  // 車程四捨五入可能讓 asked 比 leave 晚 1 分，那不是隔天
  const leaveOnDay = asked > leave + 5 ? leave + 1440 : leave
  let day = 0
  if (departure != null) {
    for (const d of [-1, 0, 1, 2]) if (Math.abs(asked + d * 1440 - departure) <= SAME_NIGHT_MIN) day = d
  }
  const from = leaveOnDay + day * 1440
  const missed = departure != null && departure > from
  return {
    leave: from,
    board: from + clockMin(board - leave),
    arrive: from + travel + tzShift,
    missed,
    minutes: departure != null && !missed ? from + travel - departure : t.duration_min,
    early: departure != null && !missed ? Math.max(0, asked + day * 1440 - departure) : 0,
  }
}

export const DEFAULT_STAY_MIN = 60 // 未設定停留時的預設值（功能：以 1 小時為預設進行計算）

// 依當天排序後的項目 + 相鄰交通，算每項的有效抵達/停留/離開（含手填旗標）。
// dayDate（'YYYY-MM-DD'）供跨站時間串接的時差修正（功能 4：相鄰站時區不同時加上偏移差）。
// tripTz：旅程主時區，作為無座標項目（item.timezone 為 null）的時差退路，避免跨時區誤算。
export function computeDaySchedule(
  ordered: Item[],
  transportByPair: Map<string, Transport>,
  dayDate?: string | null,
  tripTz?: string | null,
): Map<string, EffTime> {
  const out = new Map<string, EffTime>()
  let prev: { id: string; departure: number | null; tz: string | null } | null = null
  const atISO = dayDate ? `${dayDate}T12:00` : undefined

  // 兩站時差（分鐘）：抵達站 − 出發站；任一站無時區則退回旅程主時區；無參考日/同區回 0
  const tzDiff = (fromTz: string | null, toTz: string | null): number => {
    const f = fromTz ?? tripTz ?? null
    const t = toTz ?? tripTz ?? null
    if (!atISO || !f || !t || f === t) return 0
    return tzOffsetMinutes(t, atISO) - tzOffsetMinutes(f, atISO)
  }

  for (const item of ordered) {
    const aManual = parseHHMM(item.scheduled_time)
    const sManual = item.stay_minutes ?? null
    const dManual = parseHHMM(item.departure_time)

    let arrival = aManual
    let stay = sManual
    let departure = dManual
    let stayDefault = false

    // 跨站串接：抵達空 → 上站離開 + 交通分鐘 +（下站時區 − 上站時區）的時差。
    // 有存班次就照那班車的抵達時刻：早點出門車不會早到，晚一點但趕得上也不會晚到；趕不上則不推測
    if (prev) {
      const t: Transport | undefined = transportByPair.get(`${prev.id}|${item.id}`)
      const shift = tzDiff(prev.tz, item.timezone)
      const ride = rideOf(t, prev.departure, shift)
      const prevEff = out.get(prev.id)
      if (prevEff) prevEff.ride = ride
      if (arrival == null && prev.departure != null) {
        if (ride) arrival = ride.missed ? null : ride.arrive
        else if (t?.duration_min != null) arrival = prev.departure + t.duration_min + shift
      }
    }

    // 跨午夜修正：串接後抵達可能已跨日（>=1440），手填離開/抵達只有 0–1439 的牆鐘值。
    // 把較小的手填值視為與跨日值同一天（加上跨日位移）再互補與串接，避免誤報「離開早於抵達」。
    // 抬升後仍早於抵達者（如抵達 01:00、離開填 00:30）屬真實矛盾，照常進入警告。
    if (departure != null && dManual != null && arrival != null && arrival >= 1440 && departure < arrival) {
      departure += Math.floor(arrival / 1440) * 1440
    }

    // 單站互補（含「未設定停留→預設 1 小時」）：
    // 有抵達無離開 → 離開 = 抵達 + (停留 ?? 60)；有離開無抵達 → 抵達 = 離開 − (停留 ?? 60)。
    if (arrival != null && departure == null) {
      if (stay == null) {
        stay = DEFAULT_STAY_MIN
        stayDefault = true
      }
      departure = arrival + stay
    } else if (arrival != null && departure != null && stay == null) {
      stay = departure - arrival
    } else if (arrival == null && departure != null) {
      if (stay == null) {
        stay = DEFAULT_STAY_MIN
        stayDefault = true
      }
      arrival = departure - stay
    }

    out.set(item.id, {
      arrival,
      stay,
      departure,
      arrivalManual: aManual != null,
      stayManual: sManual != null,
      departureManual: dManual != null,
      stayDefault,
      latestDeparture: null,
      ride: null,
    })
    prev = { id: item.id, departure, tz: item.timezone }
  }

  // 反推「前一站最晚離開」：下一站抵達為手填、且兩站間有交通分鐘時，
  // 本站最晚離開 = 下站抵達 − 交通分鐘 −（下站時區 − 本站時區）。給趕路提醒用。
  for (let i = 0; i < ordered.length - 1; i++) {
    const cur = ordered[i]
    const next = ordered[i + 1]
    const nextEff = out.get(next.id)
    if (!nextEff?.arrivalManual || nextEff.arrival == null) continue
    const curEff = out.get(cur.id)
    const dur = transportByPair.get(`${cur.id}|${next.id}`)?.duration_min
    // 有班次的最晚出發看那班車（ride.leave），用車程反推的時刻沒有車
    if (!curEff || curEff.ride || dur == null) continue
    curEff.latestDeparture = nextEff.arrival - dur - tzDiff(cur.timezone, next.timezone)
  }

  return out
}

// 一段交通的兩端時刻（交通詳情與離線明細共用）：下一站抵達是手填時，改用「最晚離開」反推實際會到的時刻
// （時差已算在內），否則會把使用者訂的時間誤寫成交通抵達時間
export function transitEnds(
  from: EffTime | undefined,
  to: EffTime | undefined,
): { depart: number | null; arrive: number | null } {
  const depart = from?.departure ?? null
  if (depart != null && from?.ride) return { depart, arrive: from.ride.missed ? null : from.ride.arrive }
  const arrive =
    depart != null && to?.arrivalManual && to.arrival != null && from?.latestDeparture != null
      ? depart + to.arrival - from.latestDeparture
      : (to?.arrival ?? null)
  return { depart, arrive }
}
