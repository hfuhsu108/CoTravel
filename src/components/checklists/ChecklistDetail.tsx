import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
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
import type { Checklist, ChecklistItem } from '../../lib/types'
import {
  insertChecklistItemAt,
  removeCheckedItems,
  removeChecklistItem,
  renameChecklist,
  reorderChecklistItems,
  setChecklistFlags,
  uncheckAllItems,
  updateChecklistItem,
} from '../../lib/checklists'
import { errMessage } from '../../lib/errMessage'
import { cardBackground } from '../../lib/cardColors'
import { useDebouncedSave } from '../../lib/useDebouncedSave'
import Icon, { type IconName } from '../Icon'
import ColorPicker from './ColorPicker'
import { useUnsavedGuard } from '../../lib/unsavedGuard'

// 插入/合併後要把游標送到哪一列的哪個位置
interface FocusReq {
  id: string
  caret: number
}

interface ChecklistDetailProps {
  list: Checklist
  items: ChecklistItem[] // 已依 sort_order 排好
  onBack: () => void
  onItemsChange: (updater: (prev: ChecklistItem[]) => ChecklistItem[]) => void
  onListPatched: (patch: Partial<Checklist>) => void
  onRemoveList: () => void
  onArchive: () => void
  onCopy: () => void
  onCopyToTrip: () => void
  onEdited: () => void // 內容編輯計數（勾選、上色、釘選不算），離開時彙總寫一筆通知
}

// 清單內頁（Keep 式）：常駐輸入框、打字即存、Enter 開新列、行首 Backspace 併回上一列。
// 沒有「儲存」按鈕——全頁任何改動都即時寫回，共編的另一端靠 Realtime 立刻看到。
export default function ChecklistDetail({
  list,
  items,
  onBack,
  onItemsChange,
  onListPatched,
  onRemoveList,
  onArchive,
  onCopy,
  onCopyToTrip,
  onEdited,
}: ChecklistDetailProps) {
  const [error, setError] = useState<string | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [focusReq, setFocusReq] = useState<FocusReq | null>(null)

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
  )

  const bg = cardBackground(list.color)

  // 勾選後項目留在原地（不沉底、不集中）：使用者要的是「掃一眼就知道這一段做到哪」，
  // 把已勾選的抽走會讓清單跳動、也看不出它原本屬於哪個小標題底下。
  const checked = useMemo(() => items.filter((i) => i.kind === 'item' && i.is_checked), [items])
  const checkable = useMemo(() => items.filter((i) => i.kind === 'item'), [items])

  const clearFocusReq = useCallback(() => setFocusReq(null), [])

  // ---- 標題：打字即存 ----
  const [titleDraft, setTitleDraft] = useState(list.title)
  const titleFocused = useRef(false)
  // 存檔失敗的標題：資料層退回舊值（列表不可顯示假成功），輸入框保留新字讓使用者重試
  const [titleUnsaved, setTitleUnsaved] = useState<string | null>(null)
  useEffect(() => {
    if (!titleFocused.current && titleUnsaved === null) setTitleDraft(list.title)
  }, [list.title, titleUnsaved])
  function saveTitle(v: string) {
    const next = v.trim()
    const prevTitle = list.title
    if (next === prevTitle) {
      setTitleUnsaved(null)
      return
    }
    onListPatched({ title: next })
    onEdited()
    renameChecklist(list.id, next)
      .then(() => setTitleUnsaved(null))
      .catch((e) => {
        onListPatched({ title: prevTitle })
        setTitleUnsaved(next)
        setError(errMessage(e))
      })
  }
  const titleSave = useDebouncedSave<string>(saveTitle)

  // 存檔失敗的列：id → 使用者打的字。Row 優先顯示它，不讓 refetch 把字蓋回舊值。
  const [unsaved, setUnsaved] = useState<Record<string, string>>({})
  const unsavedCount = Object.keys(unsaved).length + (titleUnsaved !== null ? 1 : 0)
  // 返回鍵自己會問；切分頁、瀏覽器返回、推播跳轉、套用更新交給全域攔截
  useUnsavedGuard(unsavedCount > 0)

  function handleBack() {
    if (unsavedCount > 0 && !window.confirm(`有 ${unsavedCount} 處尚未儲存，離開後這些文字會遺失。確定離開？`))
      return
    onBack()
  }

  // ---- 項目操作 ----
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
    const clearUnsaved = () =>
      setUnsaved((u) => {
        if (!(item.id in u)) return u
        const rest = { ...u }
        delete rest[item.id]
        return rest
      })
    if (text === item.text) {
      clearUnsaved()
      return
    }
    onItemsChange((prev) => prev.map((p) => (p.id === item.id ? { ...p, text } : p)))
    onEdited()
    try {
      await updateChecklistItem(item.id, { text })
      clearUnsaved()
    } catch (e) {
      onItemsChange((prev) => prev.map((p) => (p.id === item.id ? { ...p, text: item.text } : p)))
      setUnsaved((u) => ({ ...u, [item.id]: text }))
      setError(errMessage(e))
    }
  }

  // Enter：游標處切開，後半段成為下一列。id 由前端產生，樂觀插入的列從一開始就是最終 id，
  // React key 不會變 → 剛開的那一列不會 remount，游標與正在打的字都留得住。
  async function handleEnter(item: ChecklistItem, caret: number, draft: string) {
    const before = draft.slice(0, caret)
    const after = draft.slice(caret)
    const idx = items.findIndex((i) => i.id === item.id)
    if (idx < 0) return
    const insertAt = idx + 1
    const atEnd = insertAt >= items.length
    const newId = crypto.randomUUID()
    const optimistic: ChecklistItem = {
      id: newId,
      checklist_id: list.id,
      trip_id: list.trip_id,
      kind: 'item',
      text: after,
      indent: item.kind === 'item' ? item.indent : 0,
      is_checked: false,
      // 插在中間時先用小數卡進兩列之間，DB 端的重排會把序號補正
      sort_order: atEnd ? item.sort_order + 1 : (item.sort_order + items[insertAt].sort_order) / 2,
      created_at: new Date().toISOString(),
    }
    onItemsChange((prev) =>
      [...prev.map((p) => (p.id === item.id ? { ...p, text: before } : p)), optimistic].sort(
        (a, b) => a.sort_order - b.sort_order,
      ),
    )
    setFocusReq({ id: newId, caret: 0 })
    onEdited()
    try {
      if (before !== item.text) await updateChecklistItem(item.id, { text: before })
      await insertChecklistItemAt(list, items, insertAt, {
        id: newId,
        text: after,
        indent: optimistic.indent,
      })
    } catch (e) {
      setError(errMessage(e))
    }
  }

  // 行首 Backspace：空列就刪掉並回到上一列末端；有字就把字併回上一列
  async function handleMergeBack(item: ChecklistItem, draft: string) {
    const idx = items.findIndex((i) => i.id === item.id)
    if (idx <= 0) return
    const prev = items[idx - 1]
    const merged = prev.text + draft
    onItemsChange((p) =>
      p
        .filter((x) => x.id !== item.id)
        .map((x) => (x.id === prev.id ? { ...x, text: merged } : x)),
    )
    setFocusReq({ id: prev.id, caret: prev.text.length })
    onEdited()
    try {
      await removeChecklistItem(item.id)
      if (merged !== prev.text) await updateChecklistItem(prev.id, { text: merged })
    } catch (e) {
      // 列已在本地移除、回滾會讓游標再跳一次，改以錯誤訊息告知；下次 refetch 會校正
      setError(errMessage(e))
    }
  }

  async function handleIndent(item: ChecklistItem, next: number) {
    if (item.kind !== 'item' || item.indent === next) return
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

  // 項目 ↔ 小標題（小標題取代舊的行李分類，仍需要能就地新增與取消）
  async function handleKindToggle(item: ChecklistItem) {
    const next = item.kind === 'item' ? 'heading' : 'item'
    onItemsChange((prev) =>
      prev.map((p) => (p.id === item.id ? { ...p, kind: next, indent: 0, is_checked: false } : p)),
    )
    onEdited()
    try {
      await updateChecklistItem(item.id, { kind: next, indent: 0, is_checked: false })
    } catch (e) {
      onItemsChange((prev) => prev.map((p) => (p.id === item.id ? item : p)))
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

  async function handleAddAtEnd() {
    const newId = crypto.randomUUID()
    const maxOrder = items.length > 0 ? Math.max(...items.map((i) => i.sort_order)) : -1
    const optimistic: ChecklistItem = {
      id: newId,
      checklist_id: list.id,
      trip_id: list.trip_id,
      kind: 'item',
      text: '',
      indent: 0,
      is_checked: false,
      sort_order: maxOrder + 1,
      created_at: new Date().toISOString(),
    }
    onItemsChange((prev) => [...prev, optimistic])
    setFocusReq({ id: newId, caret: 0 })
    try {
      await insertChecklistItemAt(list, items, items.length, { id: newId, text: '', indent: 0 })
      onEdited()
    } catch (e) {
      onItemsChange((prev) => prev.filter((p) => p.id !== newId))
      setError(errMessage(e))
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

  // ---- 清單層級動作 ----
  async function handleUncheckAll() {
    const snapshot = items
    onItemsChange((p) => p.map((x) => (x.is_checked ? { ...x, is_checked: false } : x)))
    onEdited()
    try {
      await uncheckAllItems(list.id)
    } catch (e) {
      onItemsChange(() => snapshot)
      setError(errMessage(e))
    }
  }

  async function handleRemoveChecked() {
    if (!window.confirm(`刪除已勾選的 ${checked.length} 個項目？無法復原。`)) return
    const snapshot = items
    onItemsChange((p) => p.filter((x) => !x.is_checked))
    onEdited()
    try {
      await removeCheckedItems(list.id)
    } catch (e) {
      onItemsChange(() => snapshot)
      setError(errMessage(e))
    }
  }

  function handleColor(color: string | null) {
    onListPatched({ color })
    void setChecklistFlags(list.id, { color }).catch((e) => setError(errMessage(e)))
  }

  function handlePin() {
    const next = !list.is_pinned
    onListPatched({ is_pinned: next })
    void setChecklistFlags(list.id, { is_pinned: next }).catch((e) => setError(errMessage(e)))
  }

  const rowProps = {
    unsaved,
    focusReq,
    onFocusHandled: clearFocusReq,
    onToggle: handleToggle,
    onSaveText: handleSaveText,
    onEnter: handleEnter,
    onMergeBack: handleMergeBack,
    onIndent: handleIndent,
    onKindToggle: handleKindToggle,
    onRemove: handleRemove,
  }

  return (
    <div className="flex h-full flex-col" style={{ background: bg }}>
      {/* 頂列：返回 + 完成度。標題改在內容區第一行（同 Keep），長清單捲動時會一起捲走。 */}
      <div className="flex flex-none items-center gap-2 px-3 pb-1 pt-3">
        <button
          type="button"
          onClick={handleBack}
          aria-label="返回清單列表"
          className="flex h-9 w-9 flex-none items-center justify-center rounded-[12px] text-ink-2 active:bg-[rgba(35,29,51,0.06)]"
        >
          <Icon name="back" size={19} />
        </button>
        <div className="flex-1" />
        {checkable.length > 0 && (
          <span className="num flex-none pr-2 text-[13px] font-extrabold text-primary-deep">
            {checked.length}/{checkable.length}
          </span>
        )}
      </div>

      {error && (
        <div className="flex-none px-4 pb-2 text-center text-[13px] text-danger-ink">{error}</div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        <input
          value={titleDraft}
          placeholder="標題"
          onChange={(e) => {
            setTitleDraft(e.target.value)
            titleSave.schedule(e.target.value)
          }}
          onFocus={() => {
            titleFocused.current = true
          }}
          onBlur={() => {
            titleFocused.current = false
            titleSave.flush()
          }}
          className="mb-[10px] w-full bg-transparent py-1 text-[23px] font-extrabold leading-[1.3] outline-none placeholder:text-ink-4"
        />
        {titleUnsaved !== null && (
          <UnsavedNote onRetry={() => saveTitle(titleUnsaved)} />
        )}

        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
            {items.map((it) => (
              <SortableRow key={it.id} item={it} {...rowProps} />
            ))}
          </SortableContext>
        </DndContext>

        <button
          type="button"
          onClick={() => void handleAddAtEnd()}
          className="flex w-full items-center gap-[10px] py-[9px] pl-[26px] text-left text-[15px] text-ink-3 active:text-primary-deep"
        >
          <Icon name="plus" size={15} /> 清單項目
        </button>
      </div>

      {/* 底部工具列：上色、釘選、封存、更多 */}
      <div
        className="relative flex-none border-t border-[rgba(35,29,51,0.09)] px-3 py-2"
        style={{ background: bg }}
      >
        <div className="flex items-center gap-1">
          <ToolButton
            icon="palette"
            label="更換底色"
            active={paletteOpen}
            onClick={() => setPaletteOpen((v) => !v)}
          />
          <ToolButton
            icon="pinned"
            label={list.is_pinned ? '取消釘選' : '釘選'}
            active={list.is_pinned}
            onClick={handlePin}
          />
          <ToolButton
            icon={list.is_archived ? 'unarchive' : 'archive'}
            label={list.is_archived ? '取消封存' : '封存'}
            onClick={onArchive}
          />
          <div className="flex-1" />
          <ToolButton icon="more" label="更多選項" onClick={() => setMenuOpen(true)} />
        </div>

        {paletteOpen && (
          <div className="pt-3">
            <ColorPicker value={list.color} onChange={handleColor} />
          </div>
        )}

        {menuOpen && (
          <>
            <div
              className="fixed inset-0 z-20"
              onClick={() => setMenuOpen(false)}
              aria-hidden="true"
            />
            <div className="absolute bottom-[52px] right-3 z-30 w-[212px] overflow-hidden rounded-[14px] bg-surface shadow-3">
              <MenuRow
                icon="copy"
                label="複製這份清單"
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
              {checked.length > 0 && (
                <>
                  <MenuRow
                    icon="check"
                    label="取消勾選所有項目"
                    onClick={() => {
                      setMenuOpen(false)
                      void handleUncheckAll()
                    }}
                  />
                  <MenuRow
                    icon="trash"
                    label="刪除已勾選項目"
                    onClick={() => {
                      setMenuOpen(false)
                      void handleRemoveChecked()
                    }}
                  />
                </>
              )}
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
  )
}

function ToolButton({
  icon,
  label,
  onClick,
  active,
}: {
  icon: IconName
  label: string
  onClick: () => void
  active?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={active}
      className={`flex h-10 w-10 items-center justify-center rounded-full active:bg-[rgba(35,29,51,0.08)] ${
        active ? 'text-primary-deep' : 'text-ink-2'
      }`}
    >
      <Icon name={icon} size={17} />
    </button>
  )
}

function MenuRow({
  icon,
  label,
  onClick,
  danger,
  last,
}: {
  icon: IconName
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
      } ${danger ? 'text-danger-ink' : 'text-ink-2'}`}
    >
      <Icon name={icon} size={16} /> {label}
    </button>
  )
}

interface RowProps {
  item: ChecklistItem
  unsaved: Record<string, string>
  focusReq: FocusReq | null
  onFocusHandled: () => void
  onToggle: (item: ChecklistItem) => void
  onSaveText: (item: ChecklistItem, text: string) => void
  onEnter: (item: ChecklistItem, caret: number, draft: string) => void
  onMergeBack: (item: ChecklistItem, draft: string) => void
  onIndent: (item: ChecklistItem, next: number) => void
  onKindToggle: (item: ChecklistItem) => void
  onRemove: (item: ChecklistItem) => void
}

// 未勾選區才可拖曳（已勾選區沉在底部、不參與排序），故把 useSortable 收在這層，
// Row 本身只吃一個現成的握把節點。
function SortableRow(props: RowProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: props.item.id,
  })
  return (
    <Row
      {...props}
      nodeRef={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.5 : 1,
        zIndex: isDragging ? 30 : undefined,
        position: 'relative',
      }}
      handle={
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label="拖曳排序"
          style={{ touchAction: isDragging ? 'none' : undefined }}
          className="w-[22px] flex-none cursor-grab p-1 text-ink-4 active:cursor-grabbing"
        >
          <Icon name="move" size={13} />
        </button>
      }
    />
  )
}

// 單列：常駐輸入框（Keep 式），focus 時才在下方浮出縮排/小標題等次要操作，
// 讓平時的版面只剩「勾選框 + 文字」。
function Row({
  item,
  unsaved,
  focusReq,
  onFocusHandled,
  onToggle,
  onSaveText,
  onEnter,
  onMergeBack,
  onIndent,
  onKindToggle,
  onRemove,
  handle,
  nodeRef,
  style,
}: RowProps & {
  handle: ReactNode
  nodeRef?: (node: HTMLElement | null) => void
  style?: React.CSSProperties
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState(item.text)
  const [focused, setFocused] = useState(false)

  // 共編關鍵：對方的改動會讓整包 items 被 refetch 換掉，但**正在編輯的這一列不能被蓋**，
  // 否則打到一半的字會被拉回舊值。其餘列照常即時更新。
  // 存檔失敗的字同理：失焦後也不能被舊值蓋掉，直到重試成功
  const unsavedText = unsaved[item.id] as string | undefined
  useEffect(() => {
    if (!focused) setDraft(unsavedText ?? item.text)
  }, [item.text, focused, unsavedText])

  const { schedule, flush, cancel } = useDebouncedSave<string>((v) => onSaveText(item, v))

  // 插入/合併後把游標送到定位。放進 rAF 等這一輪 render 落地，
  // 否則受控值稍後更新會把游標頂到最後面。
  useEffect(() => {
    if (focusReq?.id !== item.id) return
    const raf = requestAnimationFrame(() => {
      const el = inputRef.current
      if (!el) return
      el.focus()
      const pos = Math.min(focusReq.caret, el.value.length)
      el.setSelectionRange(pos, pos)
      onFocusHandled()
    })
    return () => cancelAnimationFrame(raf)
  }, [focusReq, item.id, onFocusHandled])

  const heading = item.kind === 'heading'

  return (
    <div
      ref={nodeRef}
      style={style}
      // 小標題自成一段：上方留白 + 分隔線，且不佔勾選框的位置而向左突出，
      // 讓它在一串項目裡一眼就看得出是「段落標題」而不是另一個項目
      className={
        heading
          ? 'mt-3 border-t border-[rgba(35,29,51,0.10)] pt-3 first:mt-0 first:border-t-0 first:pt-0'
          : undefined
      }
    >
      <div className="flex items-center gap-[8px] py-[3px]">
        {handle}

        {heading ? null : (
          <button
            type="button"
            onClick={() => onToggle(item)}
            aria-label={item.is_checked ? '取消勾選' : '標記完成'}
            // after 偽元素把觸控區撐到約 30×44，外觀維持 22px 方框
            className={`relative flex h-[22px] w-[22px] flex-none items-center justify-center rounded-[7px] border-2 transition after:absolute after:-inset-x-[4px] after:-inset-y-[11px] after:content-[''] ${
              item.is_checked
                ? 'border-primary bg-primary text-white'
                : 'border-line-strong bg-[rgba(255,255,255,0.55)]'
            }`}
            style={{ marginLeft: item.indent === 1 ? 20 : 0 }}
          >
            {item.is_checked && <Icon name="check" size={12} />}
          </button>
        )}

        <input
          ref={inputRef}
          value={draft}
          placeholder={heading ? '小標題' : ''}
          onChange={(e) => {
            setDraft(e.target.value)
            schedule(e.target.value)
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false)
            flush()
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              // 注音選字的 Enter 不能當成換列；Safari 不支援 isComposing，要靠 keyCode 229 補
              if (e.nativeEvent.isComposing || e.keyCode === 229) return
              e.preventDefault()
              const caret = e.currentTarget.selectionStart ?? draft.length
              // 本列的新內容改由 onEnter 寫，排程中的舊值留著會把它蓋回去
              cancel()
              setDraft(draft.slice(0, caret))
              onEnter(item, caret, draft)
              return
            }
            if (
              e.key === 'Backspace' &&
              e.currentTarget.selectionStart === 0 &&
              e.currentTarget.selectionEnd === 0
            ) {
              e.preventDefault()
              cancel()
              onMergeBack(item, draft)
              return
            }
            if (e.key === 'Tab' && !heading) {
              e.preventDefault()
              onIndent(item, e.shiftKey ? 0 : 1)
            }
          }}
          className={`min-w-0 flex-1 bg-transparent py-[6px] outline-none ${
            heading
              ? 'text-[17px] font-extrabold text-ink placeholder:text-ink-4'
              : // 彩色卡底上 ink-3 對比不足 4.5，已完成改用 ink-2（勾選框已標示完成）
                `text-[15px] ${item.is_checked ? 'text-ink-2' : 'text-ink'}`
          }`}
        />

        <button
          type="button"
          onClick={() => onRemove(item)}
          aria-label={`刪除 ${item.text || '這一列'}`}
          // 負 margin 撐大觸控區（約 38×38）而不推動版面
          className="-my-[8px] -mr-[8px] ml-[-4px] flex-none p-[12px] text-ink-4 active:text-danger"
        >
          <Icon name="x" size={14} />
        </button>
      </div>

      {unsavedText !== undefined && (
        <div className="pl-[30px]">
          <UnsavedNote onRetry={() => onSaveText(item, draft)} />
        </div>
      )}

      {/* 次要操作只在該列有焦點時出現。onMouseDown 擋掉預設行為，
          否則按下去會先讓輸入框失焦、這排按鈕當場消失就點不到了。 */}
      {focused && (
        <div
          className="flex items-center gap-1 pb-1 pl-[30px]"
          onMouseDown={(e) => e.preventDefault()}
        >
          {!heading && (
            <>
              <MiniButton
                icon="indent"
                label="縮排"
                disabled={item.indent === 1}
                onClick={() => onIndent(item, 1)}
              />
              <MiniButton
                icon="outdent"
                label="取消縮排"
                disabled={item.indent === 0}
                onClick={() => onIndent(item, 0)}
              />
            </>
          )}
          <MiniButton
            icon="heading"
            label={heading ? '轉為項目' : '轉為小標題'}
            active={heading}
            onClick={() => onKindToggle(item)}
          />
        </div>
      )}
    </div>
  )
}

function UnsavedNote({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="mb-1 flex items-center gap-2 text-[12.5px] font-bold text-danger-ink" role="alert">
      <Icon name="warn" size={12} className="text-danger-ink" /> 未儲存
      <button
        type="button"
        onClick={onRetry}
        className="rounded-[8px] px-2 py-[2px] text-primary-deep underline underline-offset-2"
      >
        重試
      </button>
    </div>
  )
}

function MiniButton({
  icon,
  label,
  onClick,
  disabled,
  active,
}: {
  icon: IconName
  label: string
  onClick: () => void
  disabled?: boolean
  active?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={`flex h-7 w-7 items-center justify-center rounded-[9px] disabled:opacity-30 ${
        active ? 'bg-primary text-white' : 'bg-[rgba(35,29,51,0.06)] text-ink-2'
      }`}
    >
      <Icon name={icon} size={13} />
    </button>
  )
}
