// 時間防呆（功能 8）：全部軟性警告（warning + allow），不擋存檔。依推算後的有效時間判斷。
// 含營業時間外／公休判斷——依 items.opening_hours 快照與「造訪那天」的星期判斷
// （早期版本在 PlaceDetail 用即時抓的「今日營業」判斷，看未來某天時會拿錯天）。
import type { Item, OpeningPeriod, StoredOpeningHours, Transport } from './types'
import { formatMin, type EffTime } from './schedule'
import { tzOffsetMinutes } from './time'
import { formatDateParen } from './date'

const WEEKDAY_ZH = ['日', '一', '二', '三', '四', '五', '六']

// 'YYYY-MM-DD' → 週幾（0=Sunday）。逐段拆解建構，避免 new Date('YYYY-MM-DD') 以 UTC 解析而差一天
function weekdayOf(date: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  if (!m) return null
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getDay()
}

// 某一天的營業區間（相對該日 00:00 的分鐘；跨夜營業結束值會 >1440，前一日跨夜進來則起始為負）
function intervalsForDay(periods: OpeningPeriod[], day: number): [number, number][] {
  const out: [number, number][] = []
  for (const p of periods) {
    const openMin = p.open.hour * 60 + p.open.minute
    if (p.close == null) {
      // 該段不打烊：僅當天有開才視為整天開放
      if (p.open.day === day) out.push([openMin, 1440])
      continue
    }
    const closeMin = p.close.hour * 60 + p.close.minute
    const dayDiff = (p.close.day - p.open.day + 7) % 7
    if (p.open.day === day) {
      out.push([openMin, closeMin + dayDiff * 1440])
    } else if (p.close.day === day && closeMin > 0) {
      // 前一天營業跨夜延伸到本日凌晨
      out.push([openMin - dayDiff * 1440, closeMin])
    }
  }
  return out
}

// 造訪日的營業狀況警告（快照為 null＝沒抓到/無資料 → 一律不警告，寧可少報不誤報）
export function openingWarning(
  hours: StoredOpeningHours | null,
  dayDate: string | null | undefined,
  arrivalMin: number | null,
): string | null {
  if (!hours || hours.periods.length === 0 || !dayDate) return null
  // 24 小時營業：單一 period 且無關店時刻
  if (hours.periods.length === 1 && hours.periods[0].close == null) return null
  const day = weekdayOf(dayDate)
  if (day == null) return null

  const intervals = intervalsForDay(hours.periods, day)
  if (intervals.length === 0) return `造訪日（週${WEEKDAY_ZH[day]}）可能公休`
  if (arrivalMin == null) return null

  const a = ((arrivalMin % 1440) + 1440) % 1440
  for (const [s, e] of intervals) {
    if (a >= s && a <= e) return null
    if (a + 1440 >= s && a + 1440 <= e) return null // 深夜抵達對應跨夜營業區間
  }
  return '造訪時間可能在營業時間外'
}

export function computeDayWarnings(
  ordered: Item[],
  transportByPair: Map<string, Transport>,
  schedule: Map<string, EffTime>,
  flightArrivalItemIds: Set<string>, // 當天「航班抵達機場」item（flight 交通的 to_item）
  dayDate?: string | null, // 跨站時間比較的時差修正參考日（處理 DST；同 computeDaySchedule）
  tripTz?: string | null, // 無座標項目的時差退路（同 computeDaySchedule）
  flights: Transport[] = [], // 本趟航班：機場不在票面日期那天時提醒
): Map<string, string[]> {
  const warn = new Map<string, string[]>()
  const atISO = dayDate ? `${dayDate}T12:00` : undefined
  const add = (id: string, msg: string) => {
    const arr = warn.get(id) ?? []
    arr.push(msg)
    warn.set(id, arr)
  }

  // 旅程改期只移動每日行程，票面日期不動：不提醒的話，行程看起來像機票也改好了
  const inDay = new Set(ordered.map((i) => i.id))
  for (const f of dayDate ? flights : []) {
    const no = f.flight_no?.trim() || '航班'
    const depDate = f.depart_local?.slice(0, 10)
    const arrDate = f.arrive_local?.slice(0, 10)
    const depOff = !!depDate && depDate !== dayDate && inDay.has(f.from_item_id)
    if (depOff) add(f.from_item_id, `${no} 票面是 ${formatDateParen(depDate)} 起飛，請到文件匣核對`)
    // 起降都在這天時只說一次
    if (!depOff && arrDate && arrDate !== dayDate && inDay.has(f.to_item_id)) {
      add(f.to_item_id, `${no} 票面是 ${formatDateParen(arrDate)} 抵達，請到文件匣核對`)
    }
  }

  // 當天最後一個「航班抵達機場」的位置與其落地時刻。
  // 只有排在它之後（目的地側）的項目才該被「落地前」判斷：起飛機場與所有 origin 側
  // 項目本就在落地前、且與目的地分屬不同時區，牆鐘相比無意義，不該誤報（功能 1 修正）。
  let lastArrivalIdx = -1
  let landing: number | null = null
  for (let i = 0; i < ordered.length; i++) {
    if (!flightArrivalItemIds.has(ordered[i].id)) continue
    lastArrivalIdx = i
    landing = schedule.get(ordered[i].id)?.arrival ?? null
  }

  for (let i = 0; i < ordered.length; i++) {
    const it = ordered[i]
    const eff = schedule.get(it.id)

    // 營業時間外／公休：依造訪那天的星期判斷（公休不需抵達時間也要報）
    const oWarn = openingWarning(it.opening_hours, dayDate, eff?.arrival ?? null)
    if (oWarn) add(it.id, oWarn)

    if (!eff) continue

    // 同站矛盾
    if (eff.arrival != null && eff.departure != null && eff.departure < eff.arrival) {
      add(it.id, '離開時間早於抵達時間')
    }
    if (eff.stay != null && eff.stay <= 0) {
      add(it.id, '停留時間為 0 或負值')
    }

    // 站間衝突：只在本站抵達為「手填」時判斷（推算值不會自相矛盾）。
    // 跨時區關鍵：上一站離開是「上一站當地時間」、本站抵達是「本站當地時間」，直接相比會錯；
    // 須把上一站離開換算到本站時區（加兩站時差）再比，與 computeDaySchedule 的串接同規則。
    if (i > 0 && eff.arrivalManual && eff.arrival != null) {
      const prev = ordered[i - 1]
      const pEff = schedule.get(prev.id)
      if (pEff?.departure != null) {
        let tzAdjust = 0
        const ptz = prev.timezone ?? tripTz ?? null
        const itz = it.timezone ?? tripTz ?? null
        if (atISO && ptz && itz && ptz !== itz) {
          tzAdjust = tzOffsetMinutes(itz, atISO) - tzOffsetMinutes(ptz, atISO)
        }
        const prevDepHere = pEff.departure + tzAdjust // 上一站離開，換算到本站時區的牆鐘
        // 跨午夜修正：上一站離開可能已跨日（>=1440），手填抵達只有 0–1439 的牆鐘值，
        // 視為同一天（加上跨日位移）再比，避免誤報時間倒流（同 computeDaySchedule 規則）
        let arrivalCmp = eff.arrival
        if (arrivalCmp < prevDepHere && prevDepHere >= 1440) {
          arrivalCmp += Math.floor(prevDepHere / 1440) * 1440
        }
        if (arrivalCmp < prevDepHere) {
          add(it.id, `抵達早於上一站離開（${formatMin(prevDepHere)}），時間倒流`)
        } else {
          const ride = pEff.ride
          const dur = transportByPair.get(`${prev.id}|${it.id}`)?.duration_min
          const earliest = ride ? ride.arrive : dur != null ? prevDepHere + dur : null
          if (ride?.missed) {
            add(it.id, `趕不上 ${formatMin(ride.board)} 的車，抵達時間要重查班次`)
          } else if (earliest != null && arrivalCmp < earliest) {
            add(it.id, `交通可能趕不上（最快約 ${formatMin(earliest)} 才到）`)
          }
        }
      }
    }

    // 排在當日航班落地之前（只查落地之後的目的地側項目；origin 側不誤報）
    if (
      landing != null &&
      i > lastArrivalIdx &&
      eff.arrival != null &&
      eff.arrival < landing
    ) {
      add(it.id, `排在航班落地（${formatMin(landing)}）之前`)
    }
  }
  return warn
}

// 日期是否落在旅程日期範圍外（航班/住宿卡用；start/end 為 'YYYY-MM-DD' 或 null）
export function isDateOutsideTrip(
  date: string | null,
  tripStart: string | null,
  tripEnd: string | null,
): boolean {
  if (!date) return false
  if (tripStart && date < tripStart) return true
  if (tripEnd && date > tripEnd) return true
  return false
}
