import type { Checklist, ChecklistItem } from '../../lib/types'
import { cardBackground } from '../../lib/cardColors'
import { useBackLayer } from '../../lib/backLayers'
import { useTabActive } from '../../lib/tabActive'
import Icon from '../Icon'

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
  const checkable = items.filter((i) => i.kind === 'item')
  return (
    <div className="flex h-full flex-col" style={{ background: cardBackground(list.color) }}>
      <div className="flex flex-none items-center gap-2 px-3 pb-1 pt-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="返回清單列表"
          className="flex h-10 w-10 flex-none items-center justify-center rounded-md text-ink-2 active:bg-[rgba(35,29,51,0.06)]"
        >
          <Icon name="back" size={19} />
        </button>
        <span className="flex flex-1 items-center gap-[6px] text-sm font-bold text-ink-2">
          <Icon name="cloudoff" size={14} /> 離線中，只能看
        </span>
        {checkable.length > 0 && (
          <span className="num flex-none pr-2 text-sm font-extrabold text-primary-deep">
            {checkable.filter((i) => i.is_checked).length}/{checkable.length}
          </span>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6">
        {list.title.trim() && <h2 className="mb-[10px] py-1 text-xl font-extrabold leading-[1.3]">{list.title}</h2>}
        <ul className="flex flex-col gap-[2px]">
          {items.map((it) =>
            it.kind === 'heading' ? (
              <li key={it.id} className="mt-3 text-base font-extrabold first:mt-0">
                {it.text}
              </li>
            ) : (
              <li
                key={it.id}
                className="flex items-start gap-[10px] py-[7px] text-base leading-[1.5]"
                style={{ paddingLeft: it.indent === 1 ? 24 : 0 }}
              >
                <span
                  className={`mt-[2px] flex h-[18px] w-[18px] flex-none items-center justify-center rounded-[6px] ${
                    it.is_checked ? 'bg-primary text-white' : 'border-2 border-line-strong bg-white'
                  }`}
                  role="img"
                  aria-label={it.is_checked ? '已完成' : '未完成'}
                >
                  {it.is_checked && <Icon name="check" size={11} />}
                </span>
                <span className="min-w-0 break-words">{it.text}</span>
              </li>
            ),
          )}
        </ul>
      </div>
    </div>
  )
}
