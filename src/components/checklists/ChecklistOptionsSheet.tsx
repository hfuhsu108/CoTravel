import type { Checklist } from '../../lib/types'
import Icon, { type IconName } from '../Icon'
import Sheet, { SheetCloseButton } from '../ui/Sheet'
import ColorPicker from './ColorPicker'

interface ChecklistOptionsSheetProps {
  list: Checklist
  checkedCount: number
  onColor: (color: string | null) => void
  onPin: () => void
  onArchive: () => void
  onCopy: () => void
  onCopyToTrip: () => void
  onUncheckAll: () => void
  onRemoveChecked: () => void
  onRemove: () => void
  onClose: () => void
}

// 整份清單的動作。總覽卡片與打開後右上角的「⋯」共用這一個
export default function ChecklistOptionsSheet({
  list,
  checkedCount,
  onColor,
  onPin,
  onArchive,
  onCopy,
  onCopyToTrip,
  onUncheckAll,
  onRemoveChecked,
  onRemove,
  onClose,
}: ChecklistOptionsSheetProps) {
  const line = (icon: IconName, label: string, run: () => void, danger = false) => (
    <button
      type="button"
      onClick={() => {
        onClose()
        run()
      }}
      className={`flex min-h-[52px] w-full items-center gap-3 rounded-md text-left text-base font-bold active:bg-surface-2 ${
        danger ? 'text-danger-ink' : ''
      }`}
    >
      <span
        className={`flex h-9 w-9 flex-none items-center justify-center rounded-md bg-primary-soft ${
          danger ? '' : 'text-primary-deep'
        }`}
      >
        <Icon name={icon} size={16} />
      </span>
      {label}
    </button>
  )
  return (
    <Sheet onClose={onClose}>
      <div className="flex flex-none items-start justify-between gap-3 px-[22px] pb-2">
        <h2 className="min-w-0 break-words text-xl font-bold">{list.title.trim() || '（無標題）'}</h2>
        <SheetCloseButton onClick={onClose} />
      </div>
      <div className="min-h-0 overflow-y-auto px-[22px] pb-[34px]">
        {line('pinned', list.is_pinned ? '取消釘選' : '釘選在最上面', onPin)}
        {line(list.is_archived ? 'unarchive' : 'archive', list.is_archived ? '取消封存' : '封存', onArchive)}
        <div className="mb-2 mt-3 text-sm font-bold text-ink-2">底色</div>
        <ColorPicker value={list.color} onChange={onColor} />
        <div className="mt-3 border-t border-line pt-2">
          {line('copy', '複製這份清單', onCopy)}
          {line('bag', '複製到其他旅程', onCopyToTrip)}
          {checkedCount > 0 && line('uncheck', '取消勾選所有項目', onUncheckAll)}
          {checkedCount > 0 && line('trash', '刪除已勾選項目', onRemoveChecked, true)}
          {line('trash', '刪除清單', onRemove, true)}
        </div>
      </div>
    </Sheet>
  )
}
