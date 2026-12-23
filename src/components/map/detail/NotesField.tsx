import { useEffect, useRef } from 'react'
import type { Item } from '../../../lib/types'
import type { ItemPatch } from '../../../lib/itinerary'
import { useSyncedText } from '../../../lib/useSyncedText'
import { Eyebrow } from './parts'
import DraftNote from './DraftNote'

// 地點、區域、書籤詳情共用的備註欄：離開欄位或關閉畫面時存檔，旅伴同時改過會先問用哪一份
export default function NotesField({
  item,
  onUpdate,
  placeholder,
  rows,
}: {
  item: Item
  onUpdate: (patch: ItemPatch, base?: ItemPatch) => Promise<void>
  placeholder: string
  rows: number
}) {
  const toNotes = (v: string) => v.trim() || null
  const saved = item.notes ?? ''
  const field = useSyncedText(`item:${item.id}:notes`, saved, (v, base) =>
    // base 用原字串比對，不可 trim：資料庫裡若有頭尾空白，修過的值會對不上
    onUpdate({ notes: toNotes(v) }, { notes: base || null }),
  )
  const flushRef = useRef(field.flush)
  flushRef.current = field.flush
  useEffect(() => () => flushRef.current(), [])

  return (
    <div className="my-4">
      <Eyebrow>備註</Eyebrow>
      <textarea
        value={field.value}
        onChange={(e) => field.setValue(e.target.value)}
        onBlur={() => field.commit(field.value)}
        placeholder={placeholder}
        rows={rows}
        aria-label="備註"
        className="mt-2 w-full resize-none rounded-lg border border-line bg-surface-2 px-[15px] py-[13px] text-base leading-[1.55] text-ink-2 outline-none focus:border-primary focus:bg-white"
      />
      {field.unsaved !== null &&
        (field.conflict ? (
          <DraftNote
            text={saved ? `旅伴剛把備註改成：\n${saved}` : '旅伴剛把備註清空了'}
            retryLabel="用我打的"
            discardLabel="用旅伴的"
            onRetry={() => field.retry(field.value)}
            onDiscard={field.discard}
          />
        ) : (
          <DraftNote
            text="備註尚未儲存，畫面上是你打的內容"
            onRetry={() => field.retry(field.value)}
            onDiscard={field.discard}
          />
        ))}
    </div>
  )
}
