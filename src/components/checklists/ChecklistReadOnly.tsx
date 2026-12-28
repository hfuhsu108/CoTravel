import type { Checklist, ChecklistItem } from '../../lib/types'
import { cardBackground } from '../../lib/cardColors'
import { useBackLayer } from '../../lib/backLayers'
import { useTabActive } from '../../lib/tabActive'
import Icon from '../Icon'
import { CheckBox, CountChip } from './ChecklistCard'

// 離線時看清單內容：只能看，不能勾選或改字（離線不寫資料，與行程、文件一致）
export default function ChecklistReadOnly({
  list,
  items,
  onBack,
}: {
  list: Checklist
  items: ChecklistItem[]
  onBack: () => void
}) {
  useBackLayer(useTabActive(), onBack)
  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-none items-start gap-1 pb-1 pl-2 pr-4 pt-2">
        <button
          type="button"
          onClick={onBack}
          aria-label="返回清單列表"
          className="flex h-11 w-11 flex-none items-center justify-center text-ink-2"
        >
          <Icon name="back" size={20} />
        </button>
        <h2 className="min-w-0 flex-1 break-words py-2 text-xl font-bold leading-[28px]">
          {list.title.trim() || '（無標題）'}
        </h2>
        <span className="flex h-11 flex-none items-center">
          <CountChip items={items} />
        </span>
      </div>
      <div className="flex flex-none items-center gap-[6px] px-4 pb-2 text-sm font-bold text-ink-2">
        <Icon name="cloudoff" size={14} /> 離線中，只能看
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6">
        <ul className="rounded-lg px-1 py-2 shadow-1" style={{ background: cardBackground(list.color) }}>
          {items.length === 0 && <li className="px-[10px] py-[10px] text-base text-ink-2">還沒有項目</li>}
          {items.map((it) =>
            it.kind === 'heading' ? (
              <li key={it.id} className="mt-2 break-words px-[10px] py-[10px] text-base font-bold first:mt-0">
                {it.text}
              </li>
            ) : (
              <li key={it.id} className="flex items-start pr-3 text-base" style={{ paddingLeft: it.indent * 24 }}>
                <span
                  className="flex h-11 w-11 flex-none items-center justify-center"
                  role="img"
                  aria-label={it.is_checked ? '已完成' : '未完成'}
                >
                  <CheckBox on={it.is_checked} />
                </span>
                <span className={`min-w-0 break-words py-[10px] leading-[24px] ${it.is_checked ? 'text-ink-2' : ''}`}>
                  {it.text}
                </span>
              </li>
            ),
          )}
        </ul>
      </div>
    </div>
  )
}
