import Icon from '../Icon'

// 搜尋結果與地圖地標卡上「這個地點已收藏」的資訊。onManageTags 只在已收藏時有：
// 那時原本空心的「加入書籤」換成「管理標籤」，不會同時出現實心已收藏與空心加入（Codex 2026-12-17）
export interface SavedInfo {
  text: string
  onView: () => void
  onManageTags?: () => void
}

// 搜尋結果與地圖地標卡共用：這個地點已收藏／已排入哪幾天，附「查看」直接跳過去
export default function SavedStatusLine({ text, onView }: { text: string; onView: () => void }) {
  return (
    <div className="mt-[6px] flex items-center gap-[6px] text-sm font-bold text-pink-deep">
      <Icon name="bookmark" size={12} fill className="flex-none" />
      <span className="min-w-0 truncate">{text}</span>
      <button
        type="button"
        onClick={onView}
        className="tap flex min-h-[32px] flex-none items-center px-1 text-primary-deep underline underline-offset-2"
      >
        查看
      </button>
    </div>
  )
}
