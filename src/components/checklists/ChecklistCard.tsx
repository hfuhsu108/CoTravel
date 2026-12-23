import type { Checklist, ChecklistItem } from '../../lib/types'
import { cardBackground } from '../../lib/cardColors'
import Icon from '../Icon'

// 卡片上最多列幾項；超出的收成「還有 N 項」
const PREVIEW_LIMIT = 8

interface ChecklistCardProps {
  list: Checklist
  items: ChecklistItem[] // 已依 sort_order 排好
  onOpen: () => void
  onTogglePin?: () => void // 離線唯讀時不給，釘選鈕不顯示
}

// 總覽的 Keep 式卡片：直接把內容攤在卡上（不再只有一條進度條），底色可換、右上角可釘選。
export default function ChecklistCard({ list, items, onOpen, onTogglePin }: ChecklistCardProps) {
  const checkable = items.filter((i) => i.kind === 'item')
  const done = checkable.filter((i) => i.is_checked).length

  // 一律照原順序（不把未勾選的挑到前面）：卡片與內頁看到的排列要一致，
  // 否則點進去會發現順序跟卡片上不一樣
  const preview = items.slice(0, PREVIEW_LIMIT)
  const rest = items.length - preview.length

  return (
    <div
      className="relative overflow-hidden rounded-lg shadow-1 ring-1 ring-[rgba(35,29,51,0.06)]"
      style={{ background: cardBackground(list.color) }}
    >
      {/* 釘選鈕獨立於可點開的區塊之外（button 不可巢狀），故用 absolute 疊在右上 */}
      {onTogglePin && (
        <button
          type="button"
          onClick={onTogglePin}
          aria-label={list.is_pinned ? '取消釘選' : '釘選'}
          aria-pressed={list.is_pinned}
          // 點擊範圍 44px（Codex 2026-12-17：原 28px 太小），看得見的圓仍是 28px、中心位置不變
          // 外框貼齊卡角（卡片 overflow-hidden，伸出去的部分點不到）
          className={`group absolute right-0 top-0 z-10 h-11 w-11 ${
            list.is_pinned ? 'text-primary-deep' : 'text-ink-4'
          }`}
        >
          <span className="absolute right-[4px] top-[4px] flex h-7 w-7 items-center justify-center rounded-full group-active:bg-[rgba(35,29,51,0.06)]">
            <Icon name="pinned" size={13} />
          </span>
        </button>
      )}

      <button
        type="button"
        onClick={onOpen}
        className="block w-full px-[13px] pb-[11px] pt-[9px] text-left active:opacity-80"
      >
        {list.title.trim() ? (
          <h3 className="mb-[7px] line-clamp-2 pr-[32px] text-base font-extrabold leading-[1.3]">
            {list.title}
          </h3>
        ) : (
          // 無標題時仍要把第一行內容讓開右上角的釘選鈕
          <div className="h-[15px]" aria-hidden="true" />
        )}

        {items.length === 0 ? (
          <p className="text-sm text-ink-4">（空白）</p>
        ) : (
          <div className="flex flex-col gap-[3px]">
            {preview.map((it) =>
              it.kind === 'heading' ? (
                <span
                  key={it.id}
                  className="mt-[5px] line-clamp-1 text-sm font-extrabold text-ink first:mt-0"
                >
                  {it.text}
                </span>
              ) : (
                <span
                  key={it.id}
                  className="flex items-start gap-[6px] text-sm leading-[1.45]"
                  style={{ paddingLeft: it.indent === 1 ? 13 : 0 }}
                >
                  {/* 預覽不可勾，所以不畫成空方框（看起來像能點）：完成＝勾號、未完成＝項目符號。
                      不加刪除線，與內頁一致只靠勾號區分（Codex 2026-12-16） */}
                  {it.is_checked ? (
                    <span className="mt-[3px] flex h-[11px] w-[11px] flex-none items-center justify-center rounded-[3px] bg-primary text-white">
                      <Icon name="check" size={7} />
                    </span>
                  ) : (
                    <span className="mt-[3px] flex h-[11px] w-[11px] flex-none items-center justify-center">
                      <span className="h-[4px] w-[4px] rounded-full bg-ink-3" />
                    </span>
                  )}
                  {/* 字色同未完成：ink-3 在彩色卡底只有 3.85–4.2:1，ink-2 在 11 色皆 ≥5.39 */}
                  <span className="line-clamp-1 text-ink-2">{it.text || '　'}</span>
                </span>
              ),
            )}
            {rest > 0 && <span className="mt-[2px] text-xs font-bold text-ink-3">＋還有 {rest} 項</span>}
          </div>
        )}

        {checkable.length > 0 && (
          <div className="mt-[9px] text-right">
            <span className="num text-xs font-extrabold text-primary-deep">
              {done}/{checkable.length}
            </span>
          </div>
        )}
      </button>
    </div>
  )
}
