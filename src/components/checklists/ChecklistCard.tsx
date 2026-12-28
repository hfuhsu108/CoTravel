import type { Checklist, ChecklistItem } from '../../lib/types'
import { cardBackground } from '../../lib/cardColors'
import { sectionsOf } from '../../lib/checklistSections'
import Icon from '../Icon'

// 卡片上最多列幾項（小標題不算）；超出的收成「還有 N 項」
export const PREVIEW_LIMIT = 6

interface ChecklistCardProps {
  list: Checklist
  items: ChecklistItem[] // 已依 sort_order 排好
  onOpen: (itemId?: string) => void // 帶項目 id＝打開後捲到那一項
  // 離線唯讀時不給：方框只顯示狀態、沒有「⋯」
  onToggle?: (item: ChecklistItem) => void
  onMore?: () => void
}

export function CheckBox({ on }: { on: boolean }) {
  return (
    <span
      className={`flex h-[22px] w-[22px] flex-none items-center justify-center rounded-[6px] border-2 ${
        on ? 'border-primary bg-primary text-white' : 'border-ink-3 bg-surface'
      }`}
    >
      {on && <Icon name="check" size={12} />}
    </span>
  )
}

export function CountChip({ items }: { items: ChecklistItem[] }) {
  const checkable = items.filter((i) => i.kind === 'item')
  if (checkable.length === 0) return null
  return (
    <span className="num flex-none rounded-sm bg-surface px-[6px] py-px text-sm font-bold text-primary-deep">
      {checkable.filter((i) => i.is_checked).length}/{checkable.length}
    </span>
  )
}

// 總覽的卡片：內容直接攤開、可以當場打勾；點標題、項目或空白處打開整份
export default function ChecklistCard({ list, items, onOpen, onToggle, onMore }: ChecklistCardProps) {
  const name = list.title.trim() || '（無標題）'
  const total = items.filter((i) => i.kind === 'item').length

  // 照原順序取前幾項（不把未勾選的挑到前面）：卡片與打開後看到的排列要一致
  let left = PREVIEW_LIMIT
  const parts = sectionsOf(items)
    .map((s) => {
      const rows = s.rows.slice(0, left)
      left -= rows.length
      return { head: s.head, rows }
    })
    .filter((s) => s.rows.length > 0)
  const hidden = Math.max(0, total - PREVIEW_LIMIT)

  return (
    <div
      data-checklist={list.id}
      onClick={(e) => {
        if (!(e.target as HTMLElement).closest('button')) onOpen()
      }}
      className="cursor-pointer rounded-lg shadow-1"
      style={{ background: cardBackground(list.color) }}
    >
      <div className="flex items-start">
        <button
          type="button"
          onClick={() => onOpen()}
          aria-label={`打開 ${name}`}
          className="min-h-[44px] min-w-0 flex-1 py-[11px] pl-3 text-left text-base font-bold leading-[22px]"
        >
          <span className="line-clamp-2 break-words">
            {list.is_pinned && <Icon name="pinned" size={12} className="mr-[6px] inline text-primary-deep" />}
            {name}
          </span>
        </button>
        {onMore ? (
          <button
            type="button"
            onClick={onMore}
            aria-label={`${name} 的選項`}
            className="flex h-11 w-10 flex-none items-center justify-center text-ink-2"
          >
            <Icon name="more" size={16} />
          </button>
        ) : (
          <span className="w-3 flex-none" />
        )}
      </div>

      {parts.map((s, n) => (
        <div key={s.head?.id ?? 'loose'} className={n > 0 ? 'mt-1' : ''}>
          {s.head && (
            <div className="truncate px-3 text-sm font-bold leading-[1.6] text-ink-2">{s.head.text || '小標題'}</div>
          )}
          {s.rows.map((it) => (
            <div key={it.id} className="flex min-w-0 items-center pr-2">
              {onToggle ? (
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={it.is_checked}
                  aria-label={it.text || '空白項目'}
                  onClick={() => onToggle(it)}
                  className="flex h-10 w-10 flex-none items-center justify-center"
                >
                  <CheckBox on={it.is_checked} />
                </button>
              ) : (
                <span
                  role="img"
                  aria-label={it.is_checked ? '已完成' : '未完成'}
                  className="flex h-10 w-10 flex-none items-center justify-center"
                >
                  <CheckBox on={it.is_checked} />
                </span>
              )}
              <button
                type="button"
                onClick={() => onOpen(it.id)}
                className={`min-h-[40px] min-w-0 flex-1 text-left text-base leading-[1.35] ${
                  it.is_checked ? 'text-ink-2' : ''
                }`}
              >
                <span className="line-clamp-2 break-words">{it.text}</span>
              </button>
            </div>
          ))}
        </div>
      ))}

      {total === 0 && <p className="px-3 text-base text-ink-2">還沒有項目</p>}
      <div className="flex min-h-[40px] items-center justify-between px-3">
        {hidden > 0 ? (
          <button type="button" onClick={() => onOpen()} className="min-h-[40px] text-sm font-bold text-primary-deep">
            還有 {hidden} 項
          </button>
        ) : (
          <span />
        )}
        <CountChip items={items} />
      </div>
    </div>
  )
}
