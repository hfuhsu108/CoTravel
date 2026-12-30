// 機場要排在票面日期那天。旅程改期只移動每日行程、不動票面日期，兩邊會對不上；
// 縮短旅程時機場還會退回書籤。航班表單、文件頁的航班卡、設定頁共用這一份規則。
import { listDays, listItems, moveItemToDay } from './itinerary'
import { isDateOutsideTrip } from './scheduleWarnings'
import type { AirportRef, FlightView } from './transports'

export interface FlightEnds {
  depId: string
  arrId: string
  depDate: string // 票面起飛日 'YYYY-MM-DD'
  arrDate: string
}

// 看「現在排在哪天」而不是「表單有沒有改日期」：旅程改期後票沒改，日期欄沒變、機場卻已經跟著
// 每日行程移走。已在正確那天就不動，保留使用者手排的順序；票面日期不在旅程範圍內就留在原位。
// placeUnscheduled：在書籤裡的那端要不要排回——可能是使用者自己移出的，由呼叫端決定。
// 出發機場接當天末位；抵達機場同一天就接在出發之後，隔天以後抵達才插在當天最前（一落地就是第一站）。
export async function alignAirportsToTicket(
  tripId: string,
  { depId, arrId, depDate, arrDate }: FlightEnds,
  placeUnscheduled: { dep: boolean; arr: boolean },
): Promise<void> {
  const [days, items] = await Promise.all([listDays(tripId), listItems(tripId)])
  const dayOf = (itemId: string) => items.find((i) => i.id === itemId)?.day_id ?? null
  const targetOf = (itemId: string, date: string, place: boolean): string | null => {
    const target = days.find((d) => d.date === date)?.id ?? null
    const current = dayOf(itemId)
    return !target || target === current || (current === null && !place) ? null : target
  }
  const depTarget = targetOf(depId, depDate, placeUnscheduled.dep)
  let arrTarget = targetOf(arrId, arrDate, placeUnscheduled.arr)
  // 同一天起降、只有出發機場要移：它會接在末位，抵達機場也要跟著往後，否則變成先降落才起飛
  if (depTarget && !arrTarget && arrDate === depDate && dayOf(arrId) === depTarget) arrTarget = depTarget
  if (depTarget) await moveItemToDay(depId, depTarget, 'end')
  if (arrTarget) await moveItemToDay(arrId, arrTarget, arrDate === depDate ? 'end' : 'head')
}

export interface UnplacedAirport {
  item: AirportRef
  date: string
}

// 有機票、但沒排進行程的機場。票面日期在旅程外的不列：沒有那一天可以排
export function unplacedAirports(
  { transport: t, fromItem, toItem }: FlightView,
  tripStart: string | null,
  tripEnd: string | null,
): UnplacedAirport[] {
  return [
    { item: fromItem, date: t.depart_local?.slice(0, 10) },
    { item: toItem, date: t.arrive_local?.slice(0, 10) },
  ].flatMap(({ item, date }) =>
    item && item.day_id === null && date && !isDateOutsideTrip(date, tripStart, tripEnd) ? [{ item, date }] : [],
  )
}

export async function placeFlight({ transport: t }: FlightView): Promise<void> {
  if (!t.depart_local || !t.arrive_local) throw new Error('這個航班沒有完整的起降日期，請先打開航班補上')
  await alignAirportsToTicket(
    t.trip_id,
    {
      depId: t.from_item_id,
      arrId: t.to_item_id,
      depDate: t.depart_local.slice(0, 10),
      arrDate: t.arrive_local.slice(0, 10),
    },
    { dep: true, arr: true },
  )
}
