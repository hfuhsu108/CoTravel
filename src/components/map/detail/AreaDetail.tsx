import { useState } from 'react'
import type { AreaCandidate, Day, Document, Item } from '../../../lib/types'
import type { ItemPatch } from '../../../lib/itinerary'
import Icon from '../../Icon'
import LinkedDocs from '../../docs/LinkedDocs'
import { DetailHead, Eyebrow } from './parts'
import MoveRemoveActions from './MoveRemoveActions'
import { TagsRow } from './rows'
import NotesField from './NotesField'

interface AreaDetailProps {
  item: Item
  candidates: AreaCandidate[]
  days: Day[]
  linkedDocs: Document[]
  onManageDocs: () => void
  onUpdate: (patch: ItemPatch, base?: ItemPatch) => Promise<void>
  onRemove: () => Promise<void>
  onUnschedule: () => Promise<void>
  onMoveDay: (dayId: string) => Promise<void>
  onToggleCandidate: (c: AreaCandidate) => Promise<void>
  onRemoveCandidate: (id: string) => Promise<void>
  onAddCandidate: () => void
}

export default function AreaDetail({
  item,
  candidates,
  days,
  linkedDocs,
  onManageDocs,
  onUpdate,
  onRemove,
  onUnschedule,
  onMoveDay,
  onToggleCandidate,
  onRemoveCandidate,
  onAddCandidate,
}: AreaDetailProps) {
  const [busy, setBusy] = useState(false)
  const [menuId, setMenuId] = useState<string | null>(null) // 展開「…」動作的候選

  // 防重入：存檔中鎖住所有寫入操作（比照 PlaceDetail 的 busy）
  async function run(fn: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    try {
      await fn()
    } catch {
      // 失敗已由 MapTab 錯誤浮層顯示
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <DetailHead
        title={item.name}
        badge={
          <span className="inline-flex items-center gap-[6px] rounded-sm bg-primary-soft px-[11px] py-[5px] text-sm font-bold text-primary-deep">
            <Icon name="area" size={13} /> 區域{item.time_slot ? ` · ${item.time_slot}` : ''}
          </span>
        }
      />

      <div className="mb-[10px] flex items-center justify-between">
        <Eyebrow>候選店家（{candidates.length}）</Eyebrow>
        <span className="text-sm font-bold text-ink-3">勾選＝這天要去這間</span>
      </div>

      <div className="flex flex-col gap-[9px]">
        {candidates.length === 0 && (
          <div className="rounded-lg border border-line bg-surface-2 py-5 text-center text-sm text-ink-3">
            還沒有候選店家
          </div>
        )}
        {candidates.map((c) => (
          <div
            key={c.id}
            className="flex flex-wrap items-center gap-x-[11px] rounded-lg bg-surface py-[4px] pl-[12px] pr-1 shadow-1"
          >
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => onToggleCandidate(c))}
              aria-label={c.chosen ? '取消選定' : '選定這天要去'}
              className="flex h-[26px] w-[26px] flex-none items-center justify-center rounded-[6px] border-2 transition-colors disabled:opacity-60"
              style={{
                background: c.chosen ? 'var(--primary)' : 'var(--surface)',
                borderColor: c.chosen ? 'var(--primary)' : 'var(--line-strong)',
                color: '#fff',
              }}
            >
              {c.chosen && <Icon name="check" size={15} />}
            </button>
            <span className={`min-w-0 flex-1 break-words text-base ${c.chosen ? 'font-bold' : 'font-medium'}`}>
              {c.name}
            </span>
            {/* 移除收進「…」：垃圾桶原本緊鄰勾選，走路單手操作容易誤觸 */}
            <button
              type="button"
              onClick={() => setMenuId((id) => (id === c.id ? null : c.id))}
              aria-label={`候選「${c.name}」的更多動作`}
              aria-expanded={menuId === c.id}
              className="flex h-11 w-11 flex-none items-center justify-center text-ink-2 active:scale-90"
            >
              <Icon name="more" size={17} />
            </button>
            {menuId === c.id && (
              <div className="basis-full border-t border-line pr-[10px]">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm(`移除候選「${c.name}」？這間店會從這個區域刪除。`))
                      void run(() => onRemoveCandidate(c.id))
                  }}
                  className="flex min-h-[44px] w-full items-center gap-2 text-base font-bold text-danger-ink disabled:opacity-60"
                >
                  <Icon name="trash" size={15} /> 移除這間候選
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      <button
        type="button"
        onClick={onAddCandidate}
        className="mt-[14px] flex w-full items-center justify-center gap-2 rounded-md bg-primary-soft py-[14px] font-bold text-primary-deep active:scale-[0.99]"
        style={{ border: '1.5px dashed var(--primary)' }}
      >
        <Icon name="plus" size={17} /> 新增候選店家
      </button>

      <div className="mt-4 border-t border-line">
        <TagsRow tags={item.tags} busy={busy} onChange={(tags) => void run(() => onUpdate({ tags }))} />
        <LinkedDocs row docs={linkedDocs} onManage={onManageDocs} />
      </div>

      <NotesField item={item} onUpdate={onUpdate} placeholder="例如：逛街＋找午餐，看哪間人少就進" rows={2} />

      <MoveRemoveActions
        itemName={item.name}
        days={days}
        currentDayId={item.day_id}
        bookmarked={item.is_bookmarked}
        candidateCount={candidates.length}
        onMoveDay={onMoveDay}
        onUnschedule={onUnschedule}
        onRemove={onRemove}
      />
    </>
  )
}
