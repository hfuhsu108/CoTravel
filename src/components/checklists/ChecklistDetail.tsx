import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  DndContext,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import type { Checklist, ChecklistItem, ChecklistItemKind } from '../../lib/types'
import {
  addChecklistItem,
  removeChecklistItem,
  renameChecklist,
  reorderChecklistItems,
  updateChecklistItem,
} from '../../lib/checklists'
import { errMessage } from '../../lib/errMessage'
import Icon from '../Icon'

interface ChecklistDetailProps {
  list: Checklist
  items: ChecklistItem[] // 已依 sort_order 排好
  onBack: () => void
  onItemsChange: (updater: (prev: ChecklistItem[]) => ChecklistItem[]) => void
  onListRenamed: (title: string) => void
  onRemoveList: () => void
  onCopy: () => void
  onCopyToTrip: () => void
  onEdited: () => void // 內容編輯計數（勾選不算），離開清單時彙總寫一筆通知
}

// 清單內頁：可勾選項目、小標題、一層縮排、行內改名、拖曳排序。
// 拖曳用專屬握把（非整列），避免與 checkbox 點擊、行內編輯輸入框搶事件。
export default function ChecklistDetail({
  list,
  items,
  onBack,
  onItemsChange,
  onListRenamed,
  onRemoveList,
  onCopy,
  onCopyToTrip,
  onEdited,
}: ChecklistDetailProps) {
  const [error, setError] = useState<string | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [editingTitle, setEditingTitle] = useState(false)
  const [titleDraft, setTitleDraft] = useState(list.title)
  const [draft, setDraft] = useState('')
  const [draftKind, setDraftKind] = useState<ChecklistItemKind>('item')

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
  )

  const done = useMemo(() => items.filter((i) => i.kind === 'item' && i.is_checked).length, [items])
  const total = useMemo(() => items.filter((i) => i.kind === 'item').length, [items])
  const pct = total === 0 ? 0 : Math.round((done / total) * 100)

  async function handleToggle(item: ChecklistItem) {
    const next = !item.is_checked
    onItemsChange((prev) => prev.map((p) => (p.id === item.id ? { ...p, is_checked: next } : p)))
    try {
      await updateChecklistItem(item.id, { is_checked: next })
    } catch (e) {
      onItemsChange((prev) =>
        prev.map((p) => (p.id === item.id ? { ...p, is_checked: !next } : p)),
      )
      setError(errMessage(e))
    }
  }

  async function handleSaveText(item: ChecklistItem, text: string) {
    const trimmed = text.trim()
    if (!trimmed || trimmed === item.text) return
    onItemsChange((prev) => prev.map((p) => (p.id === item.id ? { ...p, text: trimmed } : p)))
    onEdited()
    try {
      await updateChecklistItem(item.id, { text: trimmed })
    } catch (e) {
      onItemsChange((prev) => prev.map((p) => (p.id === item.id ? { ...p, text: item.text } : p)))
      setError(errMessage(e))
    }
  }

  async function handleIndent(item: ChecklistItem) {
    const next = item.indent === 0 ? 1 : 0
    onItemsChange((prev) => prev.map((p) => (p.id === item.id ? { ...p, indent: next } : p)))
    onEdited()
    try {
      await updateChecklistItem(item.id, { indent: next })
    } catch (e) {
      onItemsChange((prev) =>
        prev.map((p) => (p.id === item.id ? { ...p, indent: item.indent } : p)),
      )
      setError(errMessage(e))
    }
  }

  async function handleRemove(item: ChecklistItem) {
    onItemsChange((prev) => prev.filter((p) => p.id !== item.id))
    onEdited()
    try {
      await removeChecklistItem(item.id)
    } catch (e) {
      onItemsChange((prev) => [...prev, item].sort((a, b) => a.sort_order - b.sort_order))
      setError(errMessage(e))
    }
  }

  async function handleAdd(e: FormEvent) {
    e.preventDefault()
    const text = draft.trim()
    if (!text) return
    setDraft('')
    setError(null)
    try {
      const created = await addChecklistItem({
        checklist_id: list.id,
        trip_id: list.trip_id,
        kind: draftKind,
        text,
        sort_order: items.length > 0 ? Math.max(...items.map((i) => i.sort_order)) + 1 : 0,
      })
      onItemsChange((prev) => [...prev, created])
      onEdited()
    } catch (err) {
      setDraft(text) // 失敗把字還給使用者，不要默默吞掉
      setError(errMessage(err))
    }
  }

  async function handleDragEnd(e: DragEndEvent) {
    const { active, over } = e
    if (!over || active.id === over.id) return
    const from = items.findIndex((i) => i.id === active.id)
    const to = items.findIndex((i) => i.id === over.id)
    if (from < 0 || to < 0) return
    const next = [...items]
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    const reindexed = next.map((it, i) => ({ ...it, sort_order: i }))
    const byId = new Map(reindexed.map((it) => [it.id, it]))
    onItemsChange((prev) => prev.map((p) => byId.get(p.id) ?? p))
    onEdited()
    try {
      await reorderChecklistItems(reindexed.map((it) => it.id))
    } catch (err) {
      setError(errMessage(err))
    }
  }

  function saveTitle() {
    setEditingTitle(false)
    const next = titleDraft.trim()
    if (!next || next === list.title) {
      setTitleDraft(list.title)
      return
    }
    onListRenamed(next)
    onEdited()
    void renameChecklist(list.id, next).catch((e) => setError(errMessage(e)))
  }

  return (
    <div className="flex h-full flex-col">
      {/* 標題列：返回、標題（點筆可改名）、更多選單 */}
      <div className="flex flex-none items-center gap-2 px-4 pb-2 pt-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="返回清單列表"
          className="flex h-9 w-9 flex-none items-center justify-center rounded-[12px] text-ink-2 active:bg-surface-2"
        >
          <Icon name="back" size={19} />
        </button>
        {editingTitle ? (
          <input
            autoFocus
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={saveTitle}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') {
                setTitleDraft(list.title)
                setEditingTitle(false)
              }
            }}
            className="min-w-0 flex-1 rounded-md border border-line-strong bg-surface-2 px-2 py-1 text-[19px] font-bold outline-none focus:border-primary"
          />
        ) : (
          <button
            type="button"
            onClick={() => {
              setTitleDraft(list.title)
              setEditingTitle(true)
            }}
            className="flex min-w-0 flex-1 items-center gap-2 text-left"
          >
            <span className="truncate text-[19px] font-bold">{list.title}</span>
            <span className="flex-none text-ink-4">
              <Icon name="edit" size={14} />
            </span>
          </button>
        )}
        <div className="relative flex-none">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="清單選項"
            className="flex h-9 w-9 items-center justify-center rounded-[12px] text-ink-2 active:bg-surface-2"
          >
            <Icon name="more" size={19} />
          </button>
          {menuOpen && (
            <>
              <div className="fixed inset-0 z-20" onClick={() => setMenuOpen(false)} aria-hidden="true" />
              <div className="absolute right-0 top-[38px] z-30 w-[190px] overflow-hidden rounded-[14px] bg-surface shadow-3">
                <MenuRow
                  icon="copy"
                  label="複製這張清單"
                  onClick={() => {
                    setMenuOpen(false)
                    onCopy()
                  }}
                />
                <MenuRow
                  icon="plane"
                  label="複製到其他旅程"
                  onClick={() => {
                    setMenuOpen(false)
                    onCopyToTrip()
                  }}
                />
                <MenuRow
                  icon="trash"
                  label="刪除清單"
                  danger
                  last
                  onClick={() => {
                    setMenuOpen(false)
                    onRemoveList()
                  }}
                />
              </div>
            </>
          )}
        </div>
      </div>

      {/* 進度 */}
      {total > 0 && (
        <div className="flex-none px-4 pb-2">
          <div className="mb-[6px] flex items-center justify-between text-[12.5px] font-bold text-ink-3">
            <span>完成度</span>
            <span className="num text-primary-deep">
              {done}/{total}
            </span>
          </div>
          <div className="h-[7px] overflow-hidden rounded-full bg-line">
            <div
              className="h-full rounded-full transition-[width] duration-[400ms]"
              style={{ width: `${pct}%`, background: 'linear-gradient(90deg, var(--primary), #9b8cf6)' }}
            />
          </div>
        </div>
      )}

      {error && (
        <div className="flex-none px-4 pb-2 text-center text-[13px] text-danger">{error}</div>
      )}

      {/* 項目列表 */}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-2 pt-1">
        {items.length === 0 ? (
          <div className="px-5 py-10 text-center text-[14px] leading-[1.6] text-ink-3">
            還沒有項目，
            <br />
            用下方輸入框加入第一項。
          </div>
        ) : (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
              <div className="overflow-hidden rounded-lg bg-surface px-[10px] shadow-1">
                {items.map((it, idx) => (
                  <Row
                    key={it.id}
                    item={it}
                    last={idx === items.length - 1}
                    onToggle={() => handleToggle(it)}
                    onSaveText={(t) => handleSaveText(it, t)}
                    onIndent={() => handleIndent(it)}
                    onRemove={() => handleRemove(it)}
                  />
                ))}
              </div>
            </SortableContext>
          </DndContext>
        )}
      </div>

      {/* 底部輸入：型別切換 + Enter 連續新增 */}
      <form onSubmit={handleAdd} className="flex-none border-t border-line bg-surface px-4 py-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setDraftKind((k) => (k === 'item' ? 'heading' : 'item'))}
            aria-label={draftKind === 'item' ? '切換為小標題' : '切換為項目'}
            title={draftKind === 'item' ? '目前新增：項目（點擊改為小標題）' : '目前新增：小標題（點擊改為項目）'}
            className={`flex h-10 w-10 flex-none items-center justify-center rounded-[12px] ${
              draftKind === 'heading' ? 'bg-primary text-white' : 'bg-surface-2 text-ink-2'
            }`}
          >
            <Icon name={draftKind === 'heading' ? 'heading' : 'check'} size={17} />
          </button>
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={draftKind === 'heading' ? '新增小標題…' : '新增項目…'}
            className="min-w-0 flex-1 rounded-[12px] border-[1.5px] border-line-strong bg-surface-2 px-[14px] py-[10px] text-[15px] outline-none focus:border-primary focus:bg-white"
          />
          <button
            type="submit"
            disabled={!draft.trim()}
            aria-label="加入"
            className="flex h-10 w-10 flex-none items-center justify-center rounded-[12px] bg-primary text-white disabled:opacity-40"
          >
            <Icon name="plus" size={19} />
          </button>
        </div>
      </form>
    </div>
  )
}

function MenuRow({
  icon,
  label,
  onClick,
  danger,
  last,
}: {
  icon: 'copy' | 'plane' | 'trash'
  label: string
  onClick: () => void
  danger?: boolean
  last?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center gap-[10px] px-[14px] py-[12px] text-left text-[14px] font-bold active:bg-surface-2 ${
        last ? '' : 'border-b border-line'
      } ${danger ? 'text-danger' : 'text-ink-2'}`}
    >
      <Icon name={icon} size={16} /> {label}
    </button>
  )
}

// 單列：小標題（不可勾）或項目（可勾、可縮排一層）
function Row({
  item,
  last,
  onToggle,
  onSaveText,
  onIndent,
  onRemove,
}: {
  item: ChecklistItem
  last: boolean
  onToggle: () => void
  onSaveText: (text: string) => void
  onIndent: () => void
  onRemove: () => void
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
  })
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(item.text)

  // 靠 onBlur 存檔，切走造成 unmount 不觸發 blur → cleanup 補存（同 PlaceDetail 的備註處理）
  const flushRef = useRef<() => void>(() => {})
  flushRef.current = () => {
    if (editing) onSaveText(draft)
  }
  useEffect(() => () => flushRef.current(), [])

  const heading = item.kind === 'heading'

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.5 : 1,
        zIndex: isDragging ? 30 : undefined,
        position: 'relative',
      }}
      className={`flex items-center gap-[10px] py-[11px] ${last ? '' : 'border-b border-line'}`}
    >
      {/* 拖曳握把：只有握把可拖，列上的 checkbox 與文字輸入才不會被搶走事件 */}
      <button
        type="button"
        {...attributes}
        {...listeners}
        aria-label="拖曳排序"
        style={{ touchAction: isDragging ? 'none' : undefined }}
        className="flex-none cursor-grab p-1 text-ink-4 active:cursor-grabbing"
      >
        <Icon name="move" size={14} />
      </button>

      {heading ? (
        <span className="h-[18px] w-[18px] flex-none" aria-hidden="true" />
      ) : (
        <button
          type="button"
          onClick={onToggle}
          aria-label={item.is_checked ? '取消勾選' : '標記完成'}
          className={`flex h-[24px] w-[24px] flex-none items-center justify-center rounded-[8px] border-2 transition ${
            item.is_checked
              ? 'border-primary bg-primary text-white'
              : 'border-line-strong bg-surface'
          }`}
          style={{ marginLeft: item.indent === 1 ? 18 : 0 }}
        >
          {item.is_checked && <Icon name="check" size={14} />}
        </button>
      )}

      {editing ? (
        <input
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            setEditing(false)
            onSaveText(draft)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
            if (e.key === 'Escape') {
              setDraft(item.text)
              setEditing(false)
            }
          }}
          className="min-w-0 flex-1 rounded-md border border-line-strong bg-surface-2 px-2 py-1 text-[15px] outline-none focus:border-primary"
        />
      ) : (
        <button
          type="button"
          onClick={() => {
            setDraft(item.text)
            setEditing(true)
          }}
          className={`min-w-0 flex-1 truncate text-left ${
            heading
              ? 'font-round text-xs font-bold uppercase tracking-[0.14em] text-ink-3'
              : `text-[15px] font-semibold ${
                  item.is_checked
                    ? 'text-ink-3 line-through [text-decoration-color:var(--ink-4)]'
                    : 'text-ink'
                }`
          }`}
        >
          {item.text}
        </button>
      )}

      {!heading && (
        <button
          type="button"
          onClick={onIndent}
          aria-label={item.indent === 1 ? '取消縮排' : '縮排'}
          className="flex-none p-1 text-ink-4 active:text-primary-deep"
        >
          <Icon name={item.indent === 1 ? 'outdent' : 'indent'} size={15} />
        </button>
      )}
      <button
        type="button"
        onClick={onRemove}
        aria-label={`刪除 ${item.text}`}
        className="flex-none p-1 text-ink-4 active:text-danger"
      >
        <Icon name="trash" size={15} />
      </button>
    </div>
  )
}
