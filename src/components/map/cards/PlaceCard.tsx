import type { Item } from '../../../lib/types'
import { displayName } from '../../../lib/itinerary'
import { DEFAULT_STAY_MIN, formatMin, type EffTime } from '../../../lib/schedule'
import { formatDurationZh } from '../../../lib/time'
import Icon from '../../Icon'
import PlacePhoto from '../PlacePhoto'
import CategoryBadge, { CategoryPlaceholder } from '../CategoryBadge'
import { tagLabel } from '../../../lib/bookmarkLists'

interface PlaceCardProps {
  item: Item
  n: number // 站序（當天定點編號）
  selected: boolean
  eff?: EffTime // 有效時間（抵達/離開；推算值以淡色顯示）
  warnings?: string[] // 時間防呆提醒（含營業時間外/公休）；卡片直接顯示第一則
  allWarnings?: boolean // 離線打不開詳情頁：全部列出，不收成「+N」
  flightDepart?: number | null // 從這站起飛的時刻（分鐘）：改寫成「幾點前要到機場」
  onSelect?: () => void // 離線唯讀不傳：不顯示可點游標
}

// 定點卡（畫面 2 PlaceCard）：縮圖＋編號徽章、名稱、造訪時間 chip、清單 chip。
// 時間顯示有效「抵達–離開」（功能 4）；推算值（非手填）以淡色區隔。
export default function PlaceCard({
  item,
  n,
  selected,
  eff,
  warnings = [],
  allWarnings = false,
  flightDepart = null,
  onSelect,
}: PlaceCardProps) {
  const shownWarnings = allWarnings ? warnings : warnings.slice(0, 1)
  const hiddenCount = warnings.length - shownWarnings.length
  // 時間 chip：依「使用者實際手填了什麼」決定格式——抵達+離開→「10:00-11:00」；
  // 僅抵達→「10:00 抵達」；僅離開→「11:00 離開」。推算值（純串接、非手填）以淡色區隔。
  const A = eff?.arrival ?? null
  const D = eff?.departure ?? null
  const aMan = !!eff?.arrivalManual && A != null
  const dMan = !!eff?.departureManual && D != null
  const sMan = !!eff?.stayManual
  const showRange = A != null && D != null && ((aMan && (dMan || sMan)) || (dMan && sMan))
  let timeLabel: string | null = null
  let timeDerived = false
  if (showRange) timeLabel = `${formatMin(A)}-${formatMin(D)}`
  else if (aMan) timeLabel = `${formatMin(A)} 抵達`
  else if (dMan) timeLabel = `${formatMin(D)} 離開`
  else if (A != null) {
    timeLabel = `${formatMin(A)} 抵達`
    timeDerived = true
  } else if (D != null) {
    timeLabel = `${formatMin(D)} 離開`
    timeDerived = true
  } else if (item.scheduled_time) timeLabel = item.scheduled_time.slice(0, 5)
  // 停留一律顯示（功能：未設定以 1 小時預設計算，stayDefault 時淡色標示）
  let stay = eff?.stay ?? null
  // 出發機場：要趕的是「幾點前到」。起飛時刻寫在下面那段航班，這裡不重複。
  // 自己填了抵達就用那個時刻；沒填則從起飛往回推停留時間，不可用前一段推來的抵達（那是預估、不是期限）
  if (flightDepart != null) {
    if (aMan && A <= flightDepart) stay = flightDepart - A
    else if (!aMan) stay = sMan && stay != null ? stay : DEFAULT_STAY_MIN
    timeLabel = `${formatMin(aMan ? A : flightDepart - (stay ?? DEFAULT_STAY_MIN))} 前抵達`
    timeDerived = !aMan && !sMan
  }
  const stayLabel = stay != null ? `停留 ${formatDurationZh(stay)}` : null
  return (
    <div
      onClick={onSelect}
      className={`flex items-center gap-[11px] rounded-lg bg-surface p-[10px] transition-shadow ${onSelect ? 'cursor-pointer' : ''}`}
      style={{ boxShadow: selected ? '0 0 0 2px var(--primary), var(--sh-2)' : 'var(--sh-1)' }}
    >
      <div className="relative flex-none">
        <PlacePhoto
          item={item}
          alt={displayName(item)}
          className="h-[58px] w-[58px] rounded-md object-cover"
          fallback={<CategoryPlaceholder item={item} className="h-[58px] w-[58px] rounded-md" />}
          overlay={<CategoryBadge item={item} className="absolute -bottom-[5px] -right-[5px]" />}
        />
        <span
          className="num absolute -left-[7px] -top-[7px] flex h-6 w-6 items-center justify-center rounded-full border-[1.5px] border-primary-deep bg-white text-sm font-extrabold text-primary-deep"
        >
          {n}
        </span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="line-clamp-2 break-words text-base font-extrabold leading-[1.35]">{displayName(item)}</div>
        <div className="mt-[3px] flex flex-wrap items-center gap-2">
          {timeLabel && (
            <span
              className={`num flex items-center gap-1 rounded-sm px-2 py-[2px] text-xs font-bold ${
                timeDerived ? 'bg-surface-2 text-ink-3 ring-1 ring-inset ring-line' : 'bg-primary-soft text-primary-deep'
              }`}
              title={timeDerived ? '系統推算時間' : undefined}
            >
              <Icon name="clock" size={12} />
              {timeLabel}
            </span>
          )}
          {stayLabel && (
            <span
              className={`num flex items-center gap-1 rounded-sm px-2 py-[2px] text-xs font-bold ${
                eff?.stayDefault ? 'bg-surface-2 text-ink-3 ring-1 ring-inset ring-line' : 'bg-line text-ink-2'
              }`}
              title={eff?.stayDefault ? '未設定停留，預設以 1 小時計算' : undefined}
            >
              {stayLabel}
            </span>
          )}
          {/* 提醒直接顯示內容（不只一顆 chip），多則加「+N」；完整清單在詳情頁 */}
          {shownWarnings.map((w) => (
            <span
              key={w}
              className="flex items-center gap-1 rounded-sm bg-warn-soft px-[8px] py-[2px] text-xs font-bold text-warn-ink"
              title={warnings.join('\n')}
            >
              <Icon name="warn" size={11} />
              {w}
              {hiddenCount > 0 ? ` +${hiddenCount}` : ''}
            </span>
          ))}
          {item.tags.map((t) => (
            <span
              key={t}
              className="rounded-sm bg-line px-2 py-[2px] text-xs font-bold text-ink-2"
            >
              {tagLabel(t)}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}
