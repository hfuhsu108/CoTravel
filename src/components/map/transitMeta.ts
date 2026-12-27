import type { IconName } from '../Icon'
import type { Transport, TransitStep, TransportMode } from '../../lib/types'
import { parseHHMM } from '../../lib/schedule'
import { spanMinutes } from '../../lib/time'

// 搭乘步驟的車種圖示。vehicle 存的是 Google 在地化名稱（公車／バス／Bus…），只能比對關鍵字；
// 認不出的維持列車（大眾運輸的通用圖示）。
function vehicleIcon(vehicle: string | null): IconName {
  const v = vehicle ?? ''
  if (/公車|巴士|公交|客運|バス|버스|bus/i.test(v)) return 'bus'
  if (/渡輪|輪船|フェリー|ferry|boat/i.test(v)) return 'ferry'
  return 'train'
}

// 單一步驟的圖示：交通詳情的步驟列與行程上的交通列共用，同一筆資料到哪都畫同一種車
export function stepIcon(step: TransitStep): IconName {
  if (step.mode === 'walk') return 'walk'
  if (step.mode === 'drive') return 'car'
  return vehicleIcon(step.vehicle)
}

// 行程列的圖示：大眾運輸有步驟時看實際搭的車種——全程同一種就畫那一種，混搭才用通用列車
export function transportIcon(t: Transport): IconName {
  if (t.mode !== 'transit' || !t.steps) return modeIcon(t.mode)
  const rides = new Set(t.steps.filter((s) => s.mode === 'transit').map(stepIcon))
  return rides.size === 1 ? [...rides][0] : 'train'
}

// 交通模式的中文與圖示（交通列 / 交通詳情共用，對照設計稿 modeWord / ModeIco）。
export function modeWord(mode: TransportMode): string {
  switch (mode) {
    case 'walk':
      return '步行'
    case 'transit':
      return '大眾運輸'
    case 'drive':
      return '開車'
    case 'bike':
      return '騎車'
    case 'custom':
      return '自訂'
    case 'flight':
      return '航班'
  }
}

export function modeIcon(mode: TransportMode): IconName {
  switch (mode) {
    case 'walk':
      return 'walk'
    case 'transit':
      return 'train'
    case 'drive':
      return 'car'
    case 'bike':
      return 'bicycle'
    case 'custom':
      return 'route'
    case 'flight':
      return 'plane'
  }
}

// 從這站搭飛機離開時的起飛時刻（當天分鐘數）；不是航班或沒填時刻回 null
export function flightDepartMin(t: Transport | null): number | null {
  return t?.mode === 'flight' ? parseHHMM(t.depart_local?.slice(11, 16)) : null
}

export interface BoardingTimes {
  leave: number // 最晚幾點要出門（含走到車站）
  board: number // 第一班車幾點開
}

// 存下的班次要幾點出門、幾點開車（當天分鐘數）；沒存班次時刻回 null
export function boardingOf(t: Transport | null): BoardingTimes | null {
  if (t?.mode !== 'transit' || !t.steps) return null
  const board = parseHHMM(t.steps.find((s) => s.mode === 'transit')?.depart)
  const leave = parseHHMM(t.steps[0]?.depart)
  return board != null && leave != null ? { leave, board } : null
}

// 排定的離開時刻趕不趕得上存下的班次。班次只存時刻不存日期，跨午夜的靠兩者差距判斷：
// 23:50 離開搭 00:10 的車＝趕得上；00:10 離開搭 23:50 的車＝錯過
export function missesBoarding(departMin: number | null | undefined, ride: BoardingTimes): boolean {
  if (departMin == null) return false
  const late = (((departMin % 1440) + 1440) % 1440) - ride.leave
  return (late > 0 && late <= 720) || late < -1080
}

// 車程分鐘；航班沒存時數時用兩地時刻與時區推算（與機票卡同一套）
export function transportMinutes(t: Transport): number | null {
  if (t.duration_min != null) return t.duration_min
  return t.depart_local && t.depart_tz && t.arrive_local && t.arrive_tz
    ? spanMinutes(t.depart_local, t.depart_tz, t.arrive_local, t.arrive_tz)
    : null
}

// 交通列顯示標籤：航班用編號、自定義用 custom_label、大眾運輸有步驟時顯示路線（公車號），否則模式中文
export function transportLabel(t: Transport): string {
  if (t.mode === 'flight') return t.flight_no?.trim() || '航班'
  if (t.mode === 'custom') return t.custom_label?.trim() || '自訂交通'
  if (t.mode === 'transit' && t.steps) {
    const lines = t.steps
      .filter((s) => s.mode === 'transit')
      .map((s) => `${s.vehicle ?? ''}${s.line ?? ''}`.trim() || '搭乘')
    if (lines.length > 0) return lines.join('→')
  }
  return modeWord(t.mode)
}
