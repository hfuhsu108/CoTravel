import Icon from '../Icon'

// 搜尋結果與地圖地標卡共用：這個地點已收藏／已排入哪幾天，附「查看」直接跳過去
export default function SavedStatusLine({ text, onView }: { text: string; onView: () => void }) {
  return (
    <div className="mt-[6px] flex items-center gap-[6px] text-[12.5px] font-bold text-pink-deep">
      <Icon name="bookmark" size={12} fill className="flex-none" />
      <span className="min-w-0 truncate">{text}</span>
      <button
        type="button"
        onClick={onView}
        className="flex min-h-[32px] flex-none items-center px-1 text-primary-deep underline underline-offset-2"
      >
        查看
      </button>
    </div>
  )
}
