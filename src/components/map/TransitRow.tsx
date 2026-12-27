import type { Transport } from '../../lib/types'
import { formatMin } from '../../lib/schedule'
import Icon from '../Icon'
import { formatDurationZh } from '../../lib/time'
import { daysBetween } from '../../lib/date'
import { boardingOf, missesBoarding, modeWord, transportIcon, transportLabel, transportMinutes } from './transitMeta'

interface TransitRowProps {
  transport: Transport | null // null = 尚未設定這段交通
  departMin?: number | null // 前一站排定的離開時刻：判斷趕不趕得上存下的班次
  latestDeparture?: number | null // 為趕上下一站手填抵達，前一站最晚出發時刻（功能 5）
  // 不傳＝唯讀（離線）：改成純文字列，不放箭頭、不可聚焦；沒設定的段落整列不顯示，
  // 免得看起來能點卻打不開（Codex 2026-12-16）
  onClick?: () => void
  // 離線才傳：點了在原地展開班次明細，不開詳情頁
  expanded?: boolean
}

function FlightTimes({ transport: t }: { transport: Transport }) {
  const dep = t.depart_local
  const arr = t.arrive_local
  if (!dep && !arr) return null
  const shift = dep && arr ? daysBetween(dep.slice(0, 10), arr.slice(0, 10)) : 0
  return (
    <span className="num text-sm font-bold text-ink">
      {[dep ? `${dep.slice(11, 16)} 起飛` : null, arr ? `${arr.slice(11, 16)} 抵達${shift > 0 ? `（+${shift} 天）` : ''}` : null]
        .filter(Boolean)
        .join(' → ')}
    </span>
  )
}

// 相鄰兩項目間的交通列（畫面 2，對照設計稿 TransitRow）。
// 左側虛線豎條銜接上下卡；已設定顯示模式＋時間，未設定顯示淡色「加交通」。
export default function TransitRow({ transport, departMin, latestDeparture, onClick, expanded }: TransitRowProps) {
  const configured = transport !== null
  const minutes = transport ? transportMinutes(transport) : null
  const time = minutes != null ? formatDurationZh(minutes) : null
  // 大眾運輸首行只寫方式，串起來的路線名移到次行；其他方式的標籤本身就短（航班編號、自訂名稱）
  const label = transport ? transportLabel(transport) : ''
  const word = transport ? modeWord(transport.mode) : ''
  const head = transport?.mode === 'transit' ? word : label
  const route = transport?.mode === 'transit' && label !== word ? label : null
  const isFlight = transport?.mode === 'flight'
  // 有班次就以那班車為準：用下一站時間反推的「最晚」不知道車已經開走（Codex 2026-12-28）
  const ride = boardingOf(transport)
  const readOnly = !onClick
  if (readOnly && !configured) return null
  const Root = readOnly ? 'div' : 'button'

  return (
    <Root
      {...(readOnly ? {} : { type: 'button' as const, onClick, 'aria-expanded': expanded })}
      className="relative ml-[19px] flex w-[calc(100%-19px)] items-center gap-[30px] bg-transparent px-3 py-[7px] text-left"
    >
      {/* 虛線豎條：對齊上下兩張卡的縮圖中心，從交通圖示後面穿過 */}
      <span
        className="absolute -bottom-[6px] -top-[6px] left-[20px] w-[2px]"
        style={{
          backgroundImage: 'linear-gradient(var(--line-strong) 60%, transparent 0)',
          backgroundSize: '2px 8px',
        }}
      />
      {configured ? (
        <>
          <span className="relative flex w-[18px] flex-none justify-center bg-bg py-1 text-ink-2">
            <Icon name={transportIcon(transport)} size={18} />
          </span>
          {/* 兩行：首行放趕車要看的（方式、車程、起飛、最晚出發），路線名與票價放次行並允許換行。
              原本全塞一列不換行，多段轉乘時「最晚出發」在手機上被擠出可視範圍（Codex 2026-12-16） */}
          <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
            <span className="flex flex-wrap items-baseline gap-x-2 whitespace-nowrap">
              <span className="text-sm font-semibold text-ink-2">{head}</span>
              {/* 航班：收合列直接看得到起飛與抵達，不必展開 */}
              {isFlight && <FlightTimes transport={transport} />}
              {time && !isFlight && <span className="num text-sm font-bold text-ink-2">{time}</span>}
              {/* 航班的最晚出發就是起飛時間，再寫一次只會讓人以為有兩個時間 */}
              {ride ? (
                <span className="num text-xs font-bold text-warn-ink">
                  最晚 {formatMin(ride.leave)} 出發，{formatMin(ride.board)} 開車
                </span>
              ) : (
                latestDeparture != null &&
                !isFlight && (
                  <span className="num text-xs font-bold text-warn-ink">
                    {/* 沒存班次的大眾運輸只能用車程估，那個時刻不一定有車 */}
                    最晚{transport?.mode === 'transit' ? '約' : ''} {formatMin(latestDeparture)} 出發
                  </span>
                )
              )}
            </span>
            {ride && missesBoarding(departMin, ride) && (
              <span className="num text-xs font-bold leading-[1.4] text-danger-ink">
                {formatMin(departMin)} 才離開，趕不上這班車，{expanded === undefined ? '請重查' : '連線後請重查'}
              </span>
            )}
            {(route || (isFlight && time) || transport.cost_text) && (
              // 各段分開放：用「·」串接時，換行會讓點落單在行首
              <span className="flex flex-wrap gap-x-2 text-xs leading-[1.4] text-ink-3">
                {route && <span className="min-w-0 break-words">{route}</span>}
                {isFlight && time && <span>{time}</span>}
                {transport.cost_text && <span>{transport.cost_text}</span>}
              </span>
            )}
          </span>
        </>
      ) : (
        <>
          <span className="relative flex w-[18px] flex-none justify-center bg-bg py-1 text-ink-3">
            <Icon name="plus" size={16} />
          </span>
          <span className="text-sm font-semibold text-ink-3">加交通</span>
        </>
      )}
      {!configured && <span className="flex-1" />}
      {!readOnly && (
        <span className="flex flex-none text-ink-3">
          <Icon
            name={expanded === undefined ? 'chevR' : 'chevD'}
            size={15}
            className={expanded ? 'rotate-180' : undefined}
          />
        </span>
      )}
    </Root>
  )
}
