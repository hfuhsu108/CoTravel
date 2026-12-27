// 日本大眾運輸班次（Transit API，https://api.transit.ls8h.com）。
// Google 不開放日本的大眾運輸給第三方 App（查無或只回步行），日本境內改查這裡。
// 個人維運的非官方服務，隨時可能中斷：呼叫端必須有退路（內嵌 Google 地圖），畫面要標明非官方。
import { DateTime } from 'luxon'
import type { RouteOption } from './directions'
import { formatMin } from './schedule'
import { tzForCoords } from './time'
import type { TransitStep } from './types'

const ENDPOINT = 'https://api.transit.ls8h.com/api/v1/guidance/plan'
export const JAPAN_TRANSIT_SITE = 'https://transit.ls8h.com/terms'
const JAPAN_TZ = 'Asia/Tokyo'
const TIMEOUT_MS = 15_000
// 長途路線有上千個座標點，畫線用不到這麼細，也會撐大離線快照
const MAX_PATH_POINTS = 400

interface ApiPlace {
  name: string
}
interface ApiLeg {
  kind: string // transit | walk
  routeName?: string
  trainType?: string
  mode?: string
  headsign?: string
  feedIds?: string[]
  from: ApiPlace
  to: ApiPlace
  departureSecs: number // 服務日 00:00 起算的秒數，跨日會超過 86400
  arrivalSecs: number
}
interface ApiOption {
  journey: {
    arrivalSecs: number
    legs: ApiLeg[]
    accessWalkSecs?: number
    egressWalkSecs?: number
    fare?: { currency: string; ticket?: number; ic?: number }
  }
  map: { segments: { polyline: { lat: number; lon: number }[] }[] }
}

export function isWithinJapan(from: google.maps.LatLngLiteral, to: google.maps.LatLngLiteral): boolean {
  return tzForCoords(from.lat, from.lng) === JAPAN_TZ && tzForCoords(to.lat, to.lng) === JAPAN_TZ
}

function vehicleOf(leg: ApiLeg): string | null {
  if (leg.feedIds?.some((id) => id.includes('shinkansen'))) return '新幹線'
  switch (leg.mode) {
    case 'rail':
      return '電車'
    case 'subway':
      return '地鐵'
    case 'bus':
      return '巴士'
    case 'tram':
      return '路面電車'
    case 'monorail':
      return '單軌電車'
    case 'funicular':
    case 'aerialLift':
      return '纜車'
    case 'ferry':
      return '渡輪'
    default:
      return null
  }
}

// 部分站名是日英並列（「日暮里 Nippori」），只留日文，才對得上車站看板
function localName(name: string): string {
  return /[぀-ヿ一-鿿]/.test(name) ? name.replace(/\s+[A-Za-z].*$/, '').trim() : name
}

// 有編號的列車寫列車名（のぞみ23号）；其餘寫路線名，加上會影響停靠站的車種（快速、急行）
function lineOf(leg: ApiLeg): string | null {
  const train = leg.headsign?.match(/[^\s　]+\d+号/)?.[0]
  if (train) return train
  // 路線名後面的括號是方向或別名，太長；方向另外由 headsign 顯示
  const route = leg.routeName?.replace(/（.*$/, '').normalize('NFKC').trim() || null // 公車號有全形數字
  const type = leg.trainType
  if (!type || /^(普通|各駅停車)$/.test(type) || route?.includes(type)) return route
  return `${route ?? ''} ${type}`.trim()
}

function headsignOf(leg: ApiLeg): string | null {
  const words = localName((leg.headsign ?? '').replace(/\([^)]*\)/g, '').trim()).split(/[\s　]+/)
  const last = words[words.length - 1].replace(/行き?$/, '')
  return last && last !== leg.trainType && !/号$/.test(last) ? last : null
}

const clock = (secs: number) => formatMin(secs / 60)

// 走路會被拆成「出站、月台間、到目的地」好幾段，相連的合成一段；不到半分鐘的不列
function stepsOf({ journey }: ApiOption, startSecs: number): TransitStep[] {
  const steps: TransitStep[] = []
  let walkFrom = startSecs
  let walkSecs = journey.accessWalkSecs ?? 0
  const step = (s: Partial<TransitStep> & Pick<TransitStep, 'mode'>, from: number, to: number, secs = to - from) =>
    steps.push({
      line: null,
      vehicle: null,
      from: null,
      to: null,
      num_stops: null,
      ...s,
      duration_min: Math.max(1, Math.round(secs / 60)),
      depart: clock(from),
      arrive: clock(to),
    })
  const flushWalk = () => {
    if (walkSecs >= 30) step({ mode: 'walk' }, walkFrom, walkFrom + walkSecs, walkSecs)
    walkSecs = 0
  }
  for (const leg of journey.legs) {
    if (leg.kind !== 'transit') {
      walkSecs += leg.arrivalSecs - leg.departureSecs
      continue
    }
    flushWalk()
    step(
      {
        mode: 'transit',
        line: lineOf(leg),
        vehicle: vehicleOf(leg),
        from: localName(leg.from.name),
        to: localName(leg.to.name),
        headsign: headsignOf(leg),
      },
      leg.departureSecs,
      leg.arrivalSecs,
    )
    walkFrom = leg.arrivalSecs
  }
  walkSecs += journey.egressWalkSecs ?? 0
  flushWalk()
  return steps
}

function pathOf(option: ApiOption): google.maps.LatLngLiteral[] {
  const points = option.map.segments.flatMap((s) => s.polyline.map((p) => ({ lat: p.lat, lng: p.lon })))
  const every = Math.ceil(points.length / MAX_PATH_POINTS)
  return points.filter((_, i) => i % every === 0 || i === points.length - 1)
}

// 同一段反覆切換方式時不重複打擾對方的服務（服務條款要求使用端自備快取）
const cache = new Map<string, ApiOption[]>()

async function queryOptions(params: URLSearchParams): Promise<ApiOption[]> {
  const key = params.toString()
  const hit = cache.get(key)
  if (hit) return hit
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(`${ENDPOINT}?${key}`, { signal: abort.signal })
    if (!res.ok) throw new Error(`日本班次服務異常（${res.status}）`)
    const body = (await res.json()) as { options?: ApiOption[] }
    if (!Array.isArray(body.options)) throw new Error('日本班次服務回傳的格式不對')
    cache.set(key, body.options)
    return body.options
  } finally {
    clearTimeout(timer)
  }
}

// 查班次；沒有任何要搭車的路線時回 []，連不上或服務異常 throw。
// scheduled：departAt 是行程排定的離開時刻——車程從那時起算（含等第一班車），行程上的抵達時間才對得上班次；
// 沒排時間的行程只存車程，不存班次時刻。
export async function fetchJapanTransit(
  geometryLib: google.maps.GeometryLibrary,
  from: google.maps.LatLngLiteral,
  to: google.maps.LatLngLiteral,
  departAt: Date | null,
  scheduled: boolean,
): Promise<RouteOption[]> {
  const at = (departAt ? DateTime.fromJSDate(departAt) : DateTime.now()).setZone(JAPAN_TZ)
  const params = new URLSearchParams({
    from: `geo:${from.lat},${from.lng}`,
    to: `geo:${to.lat},${to.lng}`,
    date: at.toFormat('yyyyMMdd'),
    time: at.toFormat('HH:mm'),
    numItineraries: '4',
    avoidModes: 'air', // 航班走機票那一套
  })
  const startOf = ({ journey }: ApiOption) => journey.legs[0].departureSecs - (journey.accessWalkSecs ?? 0)
  const askedSecs = (at.hour * 60 + at.minute) * 60
  // 只差幾秒或中途換車早晚的路線，列出來是兩張一樣的卡
  const seen = new Set<string>()
  const isNew = (o: ApiOption) => {
    const rides = o.journey.legs.filter((l) => l.kind === 'transit').map((l) => `${lineOf(l)}@${l.to.name}`)
    const key = [clock(startOf(o)), clock(o.journey.arrivalSecs), ...rides].join('|')
    return !seen.has(key) && !!seen.add(key)
  }
  return (await queryOptions(params))
    .filter((o) => o.journey.legs.some((l) => l.kind === 'transit') && isNew(o))
    .sort((a, b) => startOf(a) - startOf(b) || a.journey.arrivalSecs - b.journey.arrivalSecs)
    .map((o) => {
      const { journey } = o
      const startSecs = startOf(o)
      const steps = stepsOf(o, startSecs)
      const path = pathOf(o)
      const fare = journey.fare?.ticket ?? journey.fare?.ic
      const countFrom = scheduled ? Math.min(askedSecs, startSecs) : startSecs
      return {
        duration_min: Math.max(1, Math.round((journey.arrivalSecs - countFrom) / 60)),
        distance_m: Math.round(geometryLib.spherical.computeLength(path)),
        cost_text: fare != null ? `¥${fare.toLocaleString('en-US')}` : null,
        encodedPath: geometryLib.encoding.encodePath(path),
        steps: scheduled ? steps : steps.map((s) => ({ ...s, depart: undefined, arrive: undefined })),
        transfers: Math.max(0, steps.filter((s) => s.mode === 'transit').length - 1),
        clock: { depart: clock(startSecs), arrive: clock(journey.arrivalSecs) },
        walk_min: steps.reduce((n, s) => n + (s.mode === 'walk' ? s.duration_min : 0), 0),
      }
    })
}
