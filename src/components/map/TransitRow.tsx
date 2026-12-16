import type { Transport } from '../../lib/types'
import { formatMin } from '../../lib/schedule'
import Icon from '../Icon'
import { modeWord, transportIcon, transportLabel } from './transitMeta'

interface TransitRowProps {
  transport: Transport | null // null = 尚未設定這段交通
  latestDeparture?: number | null // 為趕上下一站手填抵達，前一站最晚出發時刻（功能 5）
  // 不傳＝唯讀（離線）：改成純文字列，不放箭頭、不可聚焦；沒設定的段落整列不顯示，
  // 免得看起來能點卻打不開（Codex 2026-12-16）
  onClick?: () => void
}

// 相鄰兩項目間的交通列（畫面 2，對照設計稿 TransitRow）。
// 左側虛線豎條銜接上下卡；已設定顯示模式＋時間，未設定顯示淡色「加交通」。
export default function TransitRow({ transport, latestDeparture, onClick }: TransitRowProps) {
  const configured = transport !== null
  const time = transport?.duration_min != null ? `${transport.duration_min} 分` : null
  // 大眾運輸首行只寫方式，串起來的路線名移到次行；其他方式的標籤本身就短（航班編號、自訂名稱）
  const label = transport ? transportLabel(transport) : ''
  const word = transport ? modeWord(transport.mode) : ''
  const head = transport?.mode === 'transit' ? word : label
  const route = transport?.mode === 'transit' && label !== word ? label : null
  const readOnly = !onClick
  if (readOnly && !configured) return null
  const Root = readOnly ? 'div' : 'button'

  return (
    <Root
      {...(readOnly ? {} : { type: 'button' as const, onClick })}
      className="relative ml-[19px] flex w-[calc(100%-19px)] items-center gap-[9px] bg-transparent px-3 py-[7px] text-left"
    >
      {/* 虛線豎條（銜接上下卡） */}
      <span
        className="absolute -bottom-[6px] -top-[6px] left-[-19px] w-[2px]"
        style={{
          backgroundImage: 'linear-gradient(var(--line-strong) 60%, transparent 0)',
          backgroundSize: '2px 8px',
        }}
      />
      {configured ? (
        <>
          <span className="flex flex-none text-ink-2">
            <Icon name={transportIcon(transport)} size={18} />
          </span>
          {/* 兩行：首行放趕車要看的（方式、車程、起飛、最晚出發），路線名與票價放次行並允許換行。
              原本全塞一列不換行，多段轉乘時「最晚出發」在手機上被擠出可視範圍（Codex 2026-12-16） */}
          <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
            <span className="flex flex-wrap items-baseline gap-x-[6px] whitespace-nowrap">
              <span className="text-[13px] font-semibold text-ink-2">{head}</span>
              {/* 航班：收合列直接顯示起飛時間，不必展開（功能 6） */}
              {transport.mode === 'flight' && transport.depart_local && (
                <span className="num text-[13px] font-bold text-primary-deep">
                  · 起飛 {transport.depart_local.slice(11, 16)}
                </span>
              )}
              {time && <span className="num text-[13px] font-bold text-ink-2">· {time}</span>}
              {latestDeparture != null && (
                <span className="num text-[12px] font-bold text-warn-ink">
                  · 最晚 {formatMin(latestDeparture)} 出發
                </span>
              )}
            </span>
            {(route || transport.cost_text) && (
              <span className="text-[12px] leading-[1.4] text-ink-3">
                {[route, transport.cost_text].filter(Boolean).join(' · ')}
              </span>
            )}
          </span>
        </>
      ) : (
        <>
          <span className="flex text-ink-3">
            <Icon name="plus" size={16} />
          </span>
          <span className="text-[13px] font-semibold text-ink-3">加交通</span>
        </>
      )}
      {!configured && <span className="flex-1" />}
      {!readOnly && (
        <span className="flex flex-none text-ink-3">
          <Icon name="chevR" size={15} />
        </span>
      )}
    </Root>
  )
}
