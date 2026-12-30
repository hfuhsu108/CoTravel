import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  DndContext,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import type { Checklist, ChecklistItem } from '../../lib/types'
import { useTabActive } from '../../lib/tabActive'
import { useBackLayer } from '../../lib/backLayers'
import {
  insertChecklistItemAt,
  insertChecklistRows,
  mergeChecklistItem,
  removeBlankItems,
  removeChecklistItem,
  removeIfUntouched,
  renameChecklist,
  reorderChecklistItems,
  restoreChecklistItem,
  revertText,
  splitChecklistItem,
  updateChecklistItem,
} from '../../lib/checklists'
import { sectionsOf, type ChecklistSection } from '../../lib/checklistSections'
import Sheet, { SheetCloseButton } from '../ui/Sheet'
import UndoBar from '../ui/UndoBar'
import { errMessage } from '../../lib/errMessage'
import { cardBackground } from '../../lib/cardColors'
import { useDebouncedSave } from '../../lib/useDebouncedSave'
import Icon from '../Icon'
import { CheckBox, CountChip } from './ChecklistCard'
import {
  clearDraft,
  getConfirmed,
  getDraft,
  isSaving,
  restoreDraft,
  saveWithDraft,
  setDraft as setDraftStore, // Row 內 setDraft 是輸入框 state，故取別名
  useDraftsVersion,
} from '../../lib/drafts'
import { isUncreated, setCreating, setDiscarding, setUncreated } from '../../lib/checklistPending'
import { splitPastedLines } from '../../lib/checklistPaste'
import { setTyping } from '../../lib/typingMode'

// 握把左右拖超過這個距離（px）才算縮排
const INDENT_DRAG_PX = 24
// 畫面一次長高超過這個值（px）視為鍵盤收起
const KEYBOARD_MIN_PX = 120

// 按下時不搶走輸入框的焦點：打到一半去勾選或按工具列，鍵盤不會收起又彈出
const keepFocus = { onMouseDown: (e: React.MouseEvent) => e.preventDefault() }

// 插入/合併後要把游標送到哪一列的哪個位置
interface FocusReq {
  id: string
  caret: number
}

// 正在編輯的那一列交給外層的控制：工具列在列的外面，動作前要先處理還沒送出的字
interface ActiveRow {
  id: string
  flush: () => void
  cancel: () => void
  setText: (text: string) => void
}

interface ChecklistDetailProps {
  list: Checklist
  items: ChecklistItem[] // 已依 sort_order 排好
  startAt: 'title' | { row: string } | null // 打開時游標停在標題，或捲到指定的項目
  onBack: () => void
  onItemsChange: (updater: (prev: ChecklistItem[]) => ChecklistItem[]) => void
  onListPatched: (patch: Partial<Checklist>) => void
  onMore: () => void // 整份清單的動作（底色、釘選、封存、複製、刪除）
  onEdited: () => void // 內容編輯計數（勾選、上色、釘選不算），離開時彙總寫一筆通知
}

// 清單內頁：一頁列完整份，常駐輸入框、打字即存、Enter 開新列、行首 Backspace 併回上一列。
// 沒有「儲存」按鈕——全頁任何改動都即時寫回，共編的另一端靠 Realtime 立刻看到。
export default function ChecklistDetail({
  list,
  items,
  startAt,
  onBack,
  onItemsChange,
  onListPatched,
  onMore,
  onEdited,
}: ChecklistDetailProps) {
  // 錯誤記下來源欄位（草稿 key）：自動儲存的失敗可能在較新輸入還沒送出前就回來，
  // 之後同一欄位存成功、改回或捨棄時要能只清掉它自己的那則，不誤清其他列的錯誤
  const [errorState, setErrorState] = useState<{ msg: string; key: string | null } | null>(null)
  const error = errorState?.msg ?? null
  function setError(msg: string | null, key: string | null = null) {
    setErrorState(msg === null ? null : { msg, key })
  }
  function clearErrorFor(key: string) {
    setErrorState((prev) => (prev?.key === key ? null : prev))
  }
  const [movingId, setMovingId] = useState<string | null>(null) // 正在選「移到」哪裡的項目
  const [focusReq, setFocusReq] = useState<FocusReq | null>(null)

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
  )

  const clearFocusReq = useCallback(() => setFocusReq(null), [])

  // 非同步流程（等建立結果、按復原）要拿最新的項目，不能用發動當下的那份
  const itemsRef = useRef(items)
  itemsRef.current = items

  // ---- 正在打字的欄位 ----
  // 'title' 或項目 id；在外層統一收焦點事件，從一列點到另一列時不會先變成「沒在打字」，
  // 底部工具列與分頁列就不會閃一下、把畫面推動而讓點擊落空
  const [editId, setEditId] = useState<string | null>(null)
  const activeRow = useRef<ActiveRow | null>(null)
  const tabActive = useTabActive()
  const editing = editId !== null
  const editItem = items.find((i) => i.id === editId) ?? null
  function handleFocusIn(e: React.FocusEvent) {
    const id = (e.target as HTMLElement).dataset.edit
    if (!id) return
    setEditId(id)
    void discardBlankRows(id)
  }
  function handleFocusOut(e: React.FocusEvent) {
    if ((e.relatedTarget as HTMLElement | null)?.dataset?.edit) return
    setEditId(null)
    void discardBlankRows()
  }
  // 編輯中的列不見了（旅伴刪掉）：瀏覽器不會補發失焦事件，要自己收掉
  useEffect(() => {
    if (editId !== null && editId !== 'title' && !focusReq && !editItem) setEditId(null)
  }, [editId, editItem, focusReq])
  useEffect(() => {
    setTyping(editing && tabActive)
    return () => setTyping(false)
  }, [editing, tabActive])
  // Android 用返回手勢收鍵盤時輸入框仍有焦點，分頁列會一直收著：畫面變高就當作打完了
  useEffect(() => {
    if (!editing) return
    let height = window.innerHeight
    function onResize() {
      if (window.innerHeight - height > KEYBOARD_MIN_PX) (document.activeElement as HTMLElement | null)?.blur()
      height = window.innerHeight
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [editing])

  // ---- 復原 ----
  // 刪除、移動、貼上都先生效，底部給幾秒反悔；不彈確認框（連續整理時太煩）
  const [undo, setUndo] = useState<{ n: number; message: string; run?: () => void } | null>(null)
  const undoSeq = useRef(0)
  const dismissUndo = useCallback(() => setUndo(null), [])
  function showUndo(message: string, run: () => void) {
    setUndo({ n: ++undoSeq.current, message, run })
  }
  function showNotice(message: string) {
    setUndo({ n: ++undoSeq.current, message })
  }

  // ---- 標題：打字即存 ----
  // 草稿生命週期（lib/drafts）：打字當下就寫進本機草稿，寫入成功才清。
  // 停手前、傳送中、失敗後切頁或返回都不會掉字——回到這份清單時草稿仍在，可重試或捨棄。
  useDraftsVersion()
  const titleKey = `cl-title:${list.id}`
  const [titleDraft, setTitleDraft] = useState(() => getDraft(titleKey) ?? list.title)
  const titleFocused = useRef(false)
  const titleRef = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => fitHeight(titleRef.current), [titleDraft])
  const titleUnsaved = (() => {
    const d = getDraft(titleKey)
    return d !== null && !isSaving(titleKey) && d.trim() !== list.title ? d : null
  })()
  useEffect(() => {
    if (!titleFocused.current && getDraft(titleKey) === null) setTitleDraft(list.title)
  }, [list.title, titleKey])
  // 伺服器確認過的標題：失敗時退回這個，而不是「上一次樂觀顯示」的值（那筆可能也沒存成）
  const savedTitleRef = useRef(list.title)
  if (!isSaving(titleKey) && getDraft(titleKey) === null) savedTitleRef.current = list.title
  else {
    const c = getConfirmed(titleKey)
    if (c !== null) savedTitleRef.current = c.trim()
  }
  const titleSeq = useRef(0)
  function saveTitle(v: string) {
    const next = v.trim()
    // 改回原值也要送：前一筆可能還在路上，不補送的話伺服器最後會留著那筆。
    // 比對基準用「最後確認成功的值」，list.title 是樂觀顯示，未必已存
    const saved = getConfirmed(titleKey)?.trim() ?? savedTitleRef.current
    if (next === saved && !isSaving(titleKey)) {
      clearDraft(titleKey)
      clearErrorFor(titleKey)
      if (list.title !== saved) onListPatched({ title: saved })
      return
    }
    const seq = ++titleSeq.current
    onListPatched({ title: next })
    onEdited()
    saveWithDraft(titleKey, v, () => renameChecklist(list.id, next))
      .then(() => {
        if (titleSeq.current === seq) savedTitleRef.current = next
        clearErrorFor(titleKey)
      })
      .catch((e) => {
        // 後面已有較新的一筆就交給它：不退回畫面、也不報錯——新的那筆成功時這個錯誤已無需處理，
        // 失敗時會自己報。輸入框靠草稿保留新字
        if (titleSeq.current !== seq) return
        onListPatched({ title: getConfirmed(titleKey)?.trim() ?? savedTitleRef.current })
        setError(errMessage(e), titleKey)
      })
  }
  const titleSave = useDebouncedSave<string>(saveTitle)

  // 回應順序可能顛倒：只讓每列最後一次送出的結果改動畫面
  const saveSeq = useRef(new Map<string, number>())

  // 新列（Enter 拆出或加在末尾）在建立請求落地前只存在畫面上：這段時間對它的寫入若直接送，
  // 會命中 0 列而無聲遺失（Codex 2026-12-17 實測慢網路下打的字消失）。一律等建立結果再送；
  // 建立失敗時那一列已被拿掉，寫入就不必送了。
  const creating = useRef(new Map<string, Promise<boolean>>())
  function trackCreate(id: string): (ok: boolean) => void {
    let settle: (ok: boolean) => void = () => {}
    const result = new Promise<boolean>((r) => (settle = r))
    creating.current.set(id, result)
    setCreating(id, result)
    return (ok) => {
      creating.current.delete(id)
      setCreating(id, null)
      settle(ok)
    }
  }
  function whenCreated(id: string): Promise<boolean> {
    return creating.current.get(id) ?? Promise.resolve(true)
  }
  async function updateItem(
    id: string,
    patch: Parameters<typeof updateChecklistItem>[1],
  ): Promise<void> {
    // 建立失敗的列只在本機：改動留在畫面，重試建立時一併帶上
    if (isUncreated(id)) return
    if (await whenCreated(id)) await updateChecklistItem(id, patch)
  }
  async function removeItem(id: string): Promise<void> {
    if (isUncreated(id)) {
      markUncreated(id, false)
      return
    }
    if (await whenCreated(id)) await removeChecklistItem(id)
  }

  // ---- 建立失敗的新列 ----
  // 連按 Enter 時新列一列接一列等前一列建立；前一列失敗就把整串併回原列，後面那列
  // 失敗時要退回的列已不存在，字就丟了（Codex 2026-12-17 晚間覆核）。改成失敗的新列
  // 原地留著、標「尚未儲存」，重試時依當下位置建立，每列各自保留。
  const [, bumpPending] = useReducer((x: number) => x + 1, 0)
  function markUncreated(id: string, on: boolean) {
    setUncreated(id, on)
    bumpPending()
  }
  async function handleRetryCreate(item: ChecklistItem) {
    if (creating.current.has(item.id)) return
    const key = itemDraftKey(item.id)
    const text = getDraft(key) ?? item.text
    // 位置只拿伺服器上已有的列算；排在前面、還沒建立的列之後重試時會插回兩者之間
    const live = items.filter((i) => i.id === item.id || !isUncreated(i.id))
    const index = live.findIndex((i) => i.id === item.id)
    const done = trackCreate(item.id)
    try {
      await insertChecklistItemAt(
        list,
        live.filter((i) => i.id !== item.id),
        index,
        { id: item.id, kind: item.kind, text, indent: item.kind === 'item' ? item.indent : 0 },
      )
      markUncreated(item.id, false)
      // 重試期間又打了字：建好後照一般改字流程補送
      const latest = getDraft(key)
      clearDraft(key)
      clearErrorFor(key)
      onItemsChange((prev) => prev.map((p) => (p.id === item.id ? { ...p, text } : p)))
      done(true)
      onEdited()
      if (latest !== null && latest !== text) void handleSaveText({ ...item, text }, latest, text)
    } catch (e) {
      setError(errMessage(e), key)
      done(false)
    }
  }
  // 本機剛刪掉的列：晚到的存檔失敗不必再報錯
  const removedIds = useRef(new Set<string>())

  function handleDiscardNew(item: ChecklistItem) {
    const key = itemDraftKey(item.id)
    markUncreated(item.id, false)
    clearDraft(key)
    clearErrorFor(key)
    onItemsChange((prev) => prev.filter((p) => p.id !== item.id))
  }

  // ---- 項目操作 ----
  async function handleToggle(item: ChecklistItem) {
    const next = !item.is_checked
    onItemsChange((prev) => prev.map((p) => (p.id === item.id ? { ...p, is_checked: next } : p)))
    try {
      await updateItem(item.id, { is_checked: next })
    } catch (e) {
      onItemsChange((prev) =>
        prev.map((p) => (p.id === item.id ? { ...p, is_checked: !next } : p)),
      )
      setError(errMessage(e))
    }
  }

  async function handleSaveText(item: ChecklistItem, text: string, savedText: string) {
    const key = itemDraftKey(item.id)
    // 還沒建立的列：字已在本機草稿，只更新畫面，重試建立時用最新的字
    if (isUncreated(item.id)) {
      onItemsChange((prev) => prev.map((p) => (p.id === item.id ? { ...p, text } : p)))
      return
    }
    // 改回已存值時若前一筆還在送／排隊，仍要補送原值，否則伺服器最後留下的是那筆
    const saved = getConfirmed(key) ?? savedText
    if (text === saved && !isSaving(key)) {
      clearDraft(key)
      clearErrorFor(key)
      if (item.text !== saved)
        onItemsChange((prev) => prev.map((p) => (p.id === item.id ? { ...p, text: saved } : p)))
      return
    }
    const seq = (saveSeq.current.get(item.id) ?? 0) + 1
    saveSeq.current.set(item.id, seq)
    onItemsChange((prev) => prev.map((p) => (p.id === item.id ? { ...p, text } : p)))
    onEdited()
    try {
      await saveWithDraft(key, text, () => updateItem(item.id, { text }))
      clearErrorFor(key)
    } catch (e) {
      // 較新的一次已送出就交給它：不退回（免得蓋回更舊的字）、也不報錯（新的成功時此錯已無需處理）
      if (saveSeq.current.get(item.id) !== seq || removedIds.current.has(item.id)) return
      const back = getConfirmed(key) ?? savedText
      onItemsChange((prev) => prev.map((p) => (p.id === item.id ? { ...p, text: back } : p)))
      setError(errMessage(e), key)
    }
  }

  // Enter：游標處切開，後半段成為下一列。id 由前端產生，樂觀插入的列從一開始就是最終 id，
  // React key 不會變 → 剛開的那一列不會 remount，游標與正在打的字都留得住。
  async function handleEnter(item: ChecklistItem, caret: number, draft: string, savedText: string) {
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
    const created = trackCreate(newId)
    blankIds.current.add(newId)
    setFocusReq({ id: newId, caret: 0 })
    onEdited()
    const key = itemDraftKey(item.id)
    try {
      // 排進原列的寫入佇列：先前還在送的那筆打字存檔一定先落地，不會晚到蓋掉拆行結果
      await saveWithDraft(key, before, async () => {
        // 連按 Enter 時，被拆的這列可能自己還在建立中
        if (!(await whenCreated(item.id))) throw new Error('上一列沒有建立成功，這一行尚未儲存')
        await splitChecklistItem({ itemId: item.id, before, newId, after, indent: optimistic.indent })
      })
      created(true)
    } catch (e) {
      // 交易沒成立＝伺服器上原列沒變、新列不存在。新列原地留著標「尚未儲存」（字在它自己的草稿），
      // 不併回原列：連按 Enter 時後面還有列在等這一列，併掉它後面那列就沒地方退回
      const newKey = itemDraftKey(newId)
      const dropped = removedIds.current.has(newId) // 沒打字、已經收掉的不必再留
      if (!dropped) {
        const newText = getDraft(newKey) ?? after
        if (getDraft(newKey) === null) setDraftStore(newKey, newText)
        markUncreated(newId, true)
        onItemsChange((prev) => prev.map((p) => (p.id === newId ? { ...p, text: newText } : p)))
      }
      // 原列在伺服器上仍是切開前的字：前半段留成草稿，該列會出現「尚未儲存　重試／改回已存」
      if (!isUncreated(item.id)) restoreDraft(key, before, getConfirmed(key) ?? savedText)
      setError(errMessage(e), dropped ? key : newKey)
      // 新列已標成本機列之後才放行：排隊中對它的寫入會留在本機
      created(false)
    }
  }

  // 行首 Backspace：空列就刪掉並回到上一列末端；有字就把字併回上一列
  async function handleMergeBack(item: ChecklistItem, draft: string, savedText: string) {
    const idx = items.findIndex((i) => i.id === item.id)
    if (idx <= 0) return
    const prev = items[idx - 1]
    const merged = prev.text + draft
    const prevKey = itemDraftKey(prev.id)
    // 本列還沒建立：伺服器上沒有它可刪，直接把字併給上一列、照一般改字流程存
    if (isUncreated(item.id)) {
      handleDiscardNew(item)
      setFocusReq({ id: prev.id, caret: prev.text.length })
      setDraftStore(prevKey, merged)
      void handleSaveText(prev, merged, getConfirmed(prevKey) ?? prev.text)
      return
    }
    const prevDraftBefore = getDraft(prevKey)
    onItemsChange((p) =>
      p
        .filter((x) => x.id !== item.id)
        .map((x) => (x.id === prev.id ? { ...x, text: merged } : x)),
    )
    setFocusReq({ id: prev.id, caret: prev.text.length })
    onEdited()
    try {
      await saveWithDraft(prevKey, merged, async () => {
        // 兩列都要已在伺服器上，否則刪不到還在建立中的那列，之後它又冒出來
        const ok = (await whenCreated(item.id)) && (await whenCreated(prev.id))
        if (ok) await mergeChecklistItem(item.id, prev.id, merged)
      })
      clearDraft(itemDraftKey(item.id))
    } catch (e) {
      // 交易沒成立＝兩列在伺服器上都還是原樣：本列放回原位並保留它的字，上一列退回合併前
      onItemsChange((p) =>
        [
          ...p.filter((x) => x.id !== item.id).map((x) => (x.id === prev.id ? { ...x, text: prev.text } : x)),
          { ...item, text: draft },
        ].sort((a, b) => a.sort_order - b.sort_order),
      )
      if (prevDraftBefore !== null) setDraftStore(prevKey, prevDraftBefore)
      else if (getDraft(prevKey) === merged) clearDraft(prevKey)
      if (draft !== savedText) restoreDraft(itemDraftKey(item.id), draft, savedText)
      setFocusReq({ id: item.id, caret: 0 })
      setError(errMessage(e), itemDraftKey(item.id))
    }
  }

  // 改縮排（文字另走 handleSaveText）；失敗只退回縮排，不動正在打的字。
  // 只送縮排：連勾選一起送會蓋掉旅伴同時打的勾
  async function handleIndent(item: ChecklistItem, next: number) {
    if (item.kind !== 'item' || item.indent === next) return
    const set = (indent: number) =>
      onItemsChange((prev) => prev.map((p) => (p.id === item.id ? { ...p, indent } : p)))
    set(next)
    onEdited()
    try {
      await updateItem(item.id, { indent: next })
    } catch (e) {
      set(item.indent)
      setError(errMessage(e))
    }
  }

  function handleRemoveActive(row: ChecklistItem) {
    if (activeRow.current?.id === row.id) activeRow.current.cancel()
    // 還沒存的字也算在這一列裡，復原時才會完整回來
    const text = getDraft(itemDraftKey(row.id)) ?? row.text
    blurField()
    // 剛加、沒打字的列失焦時就會自己收掉
    if (!removedIds.current.has(row.id)) void handleRemove({ ...row, text })
  }

  async function handleRemove(item: ChecklistItem) {
    removedIds.current.add(item.id)
    onItemsChange((prev) => prev.filter((p) => p.id !== item.id))
    onEdited()
    try {
      await removeItem(item.id)
      // 刪除確定成功才清草稿：失敗時這列會回來，未存的字與重試入口要跟著回來
      clearDraft(itemDraftKey(item.id))
      const name = item.text || (item.kind === 'heading' ? '空白小標題' : '空白項目')
      showUndo(
        item.kind === 'heading' ? `已刪除小標題「${name}」，項目留著` : `已刪除「${name}」`,
        () => void handleUndoRemove(item),
      )
    } catch (e) {
      removedIds.current.delete(item.id)
      onItemsChange((prev) => [...prev, item].sort((a, b) => a.sort_order - b.sort_order))
      setError(errMessage(e))
    }
  }

  async function handleUndoRemove(item: ChecklistItem) {
    removedIds.current.delete(item.id)
    onItemsChange((prev) =>
      prev.some((p) => p.id === item.id)
        ? prev
        : [...prev, item].sort((a, b) => a.sort_order - b.sort_order),
    )
    try {
      await restoreChecklistItem(item)
      onEdited()
    } catch (e) {
      onItemsChange((prev) => prev.filter((p) => p.id !== item.id))
      setError(errMessage(e))
    }
  }

  // ---- 新增列 ----
  // 這次新增的列：離開時還空著的就清掉
  const blankIds = useRef(new Set<string>())
  function isBlankRow(item: ChecklistItem | undefined): boolean {
    return !!item && !(getDraft(itemDraftKey(item.id)) ?? item.text).trim()
  }
  function newRow(text = '', indent = 0, kind: ChecklistItem['kind'] = 'item'): ChecklistItem {
    return {
      id: crypto.randomUUID(),
      checklist_id: list.id,
      trip_id: list.trip_id,
      kind,
      text,
      indent,
      is_checked: false,
      sort_order: 0, // 由 createRows 依插入位置決定
      created_at: new Date().toISOString(),
    }
  }

  async function createRows(rows: ChecklistItem[], index: number) {
    const cur = itemsRef.current
    const atEnd = index >= cur.length
    const first = atEnd ? Math.max(-1, ...cur.map((i) => i.sort_order)) + 1 : index
    const placed = rows.map((r, i) => ({ ...r, sort_order: first + i }))
    // 插在中間要整份重排，得等其他建立中的列先落地，才排得到它們
    const others = [...creating.current.values()]
    onItemsChange((prev) => {
      if (atEnd) return [...prev, ...placed]
      const next = [...prev].sort((a, b) => a.sort_order - b.sort_order)
      next.splice(index, 0, ...placed)
      return next.map((it, i) => ({ ...it, sort_order: i }))
    })
    const settle = placed.map((r) => trackCreate(r.id))
    for (const r of placed) blankIds.current.add(r.id)
    const last = placed[placed.length - 1]
    setFocusReq({ id: last.id, caret: last.text.length })
    try {
      if (!atEnd) await Promise.all(others)
      await insertChecklistRows(placed)
    } catch (e) {
      // 沒建立成功的列留在畫面上標「尚未儲存」，打的字不會不見
      const kept = placed.filter((r) => !removedIds.current.has(r.id)) // 沒打字、已經收掉的不必再留
      for (const r of kept) {
        const key = itemDraftKey(r.id)
        const text = getDraft(key) ?? r.text
        if (getDraft(key) === null) setDraftStore(key, text)
        markUncreated(r.id, true)
        onItemsChange((prev) => prev.map((p) => (p.id === r.id ? { ...p, text } : p)))
      }
      if (kept.length > 0) setError(errMessage(e), itemDraftKey(last.id))
      settle.forEach((done) => done(false))
      return
    }
    settle.forEach((done) => done(true))
    if (placed.some((r) => r.text)) onEdited()
    if (atEnd) return
    try {
      await reorderChecklistItems(itemsRef.current.filter((i) => !isUncreated(i.id)).map((i) => i.id))
    } catch (e) {
      setError(errMessage(e))
    }
  }

  // 加在這一段的最後。已經有空列就直接用它，不再多長一列
  function handleAddTo(s: ChecklistSection) {
    const last = s.rows[s.rows.length - 1]
    if (isBlankRow(last)) return setFocusReq({ id: last.id, caret: 0 })
    const after = last ?? s.head
    void createRows([newRow()], after ? items.findIndex((i) => i.id === after.id) + 1 : 0)
  }

  function handleAddHeading() {
    const last = items[items.length - 1]
    if (last?.kind === 'heading' && isBlankRow(last)) setFocusReq({ id: last.id, caret: 0 })
    else void createRows([newRow('', 0, 'heading')], items.length)
  }

  // 標題按 Enter：新清單接著打第一項，已有內容的就是改完名稱
  function handleTitleEnter() {
    if (items.length === 0) void createRows([newRow()], 0)
    else if (items.length === 1 && isBlankRow(items[0])) setFocusReq({ id: items[0].id, caret: 0 })
    else blurField()
  }

  // 貼上多行：第一行留在這一列，其餘各成一項
  function handlePaste(item: ChecklistItem, lines: string[], before: string, savedText: string) {
    const rows = lines.slice(1).map((t) => newRow(t, item.kind === 'item' ? item.indent : 0))
    void handleSaveText(item, lines[0], savedText)
    if (rows.length === 0) return
    void createRows(rows, items.findIndex((i) => i.id === item.id) + 1)
    showUndo(`已貼上 ${lines.length} 項`, () => void handleUndoPaste(item, rows, lines[0], before, savedText))
  }
  // 只收回貼上後沒人動過的列。旅伴（或自己）改過字、勾選、縮排的留著並告知，不跟著一起消失
  async function handleUndoPaste(
    item: ChecklistItem,
    rows: ChecklistItem[],
    first: string,
    before: string,
    savedText: string,
  ) {
    const pasted = new Map(rows.map((r) => [r.id, r]))
    const here = itemsRef.current.filter((i) => pasted.has(i.id))
    const gone = here.filter((i) => {
      const r = pasted.get(i.id)
      const text = getDraft(itemDraftKey(i.id)) ?? i.text
      return text === r?.text && i.indent === r.indent && i.kind === r.kind && i.is_checked === r.is_checked
    })
    const ids = new Set(gone.map((g) => g.id))
    const active = activeRow.current
    if (active && ids.has(active.id)) active.cancel()
    for (const g of gone) removedIds.current.add(g.id)
    onItemsChange((prev) => prev.filter((p) => !ids.has(p.id)))
    const bringBack = (back: ChecklistItem[]) => {
      for (const b of back) removedIds.current.delete(b.id)
      onItemsChange((prev) =>
        [...prev.filter((p) => !back.some((b) => b.id === p.id)), ...back].sort((a, b) => a.sort_order - b.sort_order),
      )
    }
    const [firstKept, left] = await Promise.all([
      revertFirstLine(item.id, first, before, savedText),
      Promise.all(
        gone.map(async (g) => {
          try {
            if (isUncreated(g.id)) markUncreated(g.id, false)
            else if (await whenCreated(g.id)) {
              const changed = await removeIfUntouched({ ...g, text: pasted.get(g.id)?.text ?? g.text })
              if (changed) return changed
            }
            clearDraft(itemDraftKey(g.id))
            return null
          } catch (e) {
            bringBack([g])
            setError(errMessage(e))
            return null
          }
        }),
      ),
    ])
    const changed = left.filter((r) => r !== null)
    if (changed.length > 0) bringBack(changed)
    const kept = here.length - gone.length + changed.length + (firstKept ? 1 : 0)
    if (kept > 0) showNotice(`有 ${kept} 項貼上後改過，保留下來`)
  }

  // 貼上時第一行蓋在原本那一列上，復原要改回原字；旅伴改過那一列就不蓋。回傳 true＝保留旅伴的字
  async function revertFirstLine(id: string, first: string, before: string, savedText: string): Promise<boolean> {
    const base = itemsRef.current.find((i) => i.id === id)
    if (!base) return false
    const key = itemDraftKey(id)
    if ((getDraft(key) ?? base.text) !== first) return first !== before
    const show = (text: string) => {
      // 游標還在這一列時，列不會自己換成新的字，要直接改它
      if (activeRow.current?.id === id) {
        activeRow.current.cancel()
        activeRow.current.setText(text)
      }
      onItemsChange((prev) => prev.map((p) => (p.id === id ? { ...p, text } : p)))
    }
    setFocusReq({ id, caret: before.length })
    if (isUncreated(id)) {
      setDraftStore(key, before)
      show(before)
      return false
    }
    const seq = (saveSeq.current.get(id) ?? 0) + 1
    saveSeq.current.set(id, seq)
    show(before)
    let theirs: string | null = null
    try {
      // 排進這一列的寫入佇列：貼上時那筆存檔先落地，比對才準；它若沒送成，資料庫還是貼上前的字
      await saveWithDraft(key, before, async () => {
        if (await whenCreated(id)) theirs = await revertText(id, [first, savedText], before)
      })
      if (saveSeq.current.get(id) !== seq) return false
      clearErrorFor(key)
      if (theirs === null) return false
      show(theirs)
      return true
    } catch (e) {
      if (saveSeq.current.get(id) === seq && !removedIds.current.has(id)) {
        show(getConfirmed(key) ?? first)
        setError(errMessage(e), key)
      }
      return false
    }
  }

  // 這次新增、沒打字就離開的列直接收掉，不留空行要人自己刪。底下還有項目的小標題除外
  async function discardBlankRows(keepId?: string) {
    const drop: ChecklistItem[] = []
    let next: ChecklistItem | undefined
    for (const it of [...itemsRef.current].reverse()) {
      const mine = it.id !== keepId && blankIds.current.has(it.id) && !removedIds.current.has(it.id)
      if (mine && isBlankRow(it) && !(it.kind === 'heading' && next?.kind === 'item')) drop.push(it)
      else next = it
    }
    if (drop.length === 0) return
    const ids = drop.map((i) => i.id)
    for (const id of ids) removedIds.current.add(id)
    onItemsChange((prev) => prev.filter((p) => !ids.includes(p.id)))
    const local = ids.filter(isUncreated)
    for (const id of local) {
      markUncreated(id, false)
      clearDraft(itemDraftKey(id))
      clearErrorFor(itemDraftKey(id))
    }
    const remote = ids.filter((id) => !local.includes(id))
    if (remote.length === 0) return
    setDiscarding(remote, true)
    // 從空列按 Enter 拆出的下一列，要等拆完才能刪前一列
    await Promise.all(creating.current.values())
    // 清不掉最多留下一列空白，不打擾已經離開的人
    await removeBlankItems(remote).catch((e) => console.warn('[checklists] 清理空白列失敗', e))
    setDiscarding(remote, false)
  }

  const scrollRef = useRef<HTMLDivElement>(null)
  // 新清單停在標題；從總覽點某一項進來就捲到那一項
  const started = useRef(false)
  useEffect(() => {
    if (started.current || !startAt) return
    started.current = true
    if (startAt === 'title') titleRef.current?.focus()
    else scrollRef.current?.querySelector(`[data-row="${startAt.row}"]`)?.scrollIntoView({ block: 'center' })
    // 只在打開的那一刻做一次
  }, [])

  // ---- 換位置 ----
  async function handleDragEnd(e: DragEndEvent) {
    const { active, over, delta } = e
    const from = items.findIndex((i) => i.id === active.id)
    if (from < 0) return
    const to = over ? items.findIndex((i) => i.id === over.id) : from
    const moved = items[from]
    if (to < 0 || to === from) {
      // 沒換位置、只往旁邊拖：右縮排、左取消。上下排序時不看左右，免得手滑順便縮排
      if (Math.abs(delta.x) > INDENT_DRAG_PX) void handleIndent(moved, delta.x > 0 ? 1 : 0)
      return
    }
    if (moved.kind === 'item') return moveRows(moved, arrayMove(items, from, to))
    // 拖小標題＝底下的項目一起走；沒有小標題的那區永遠在最上面
    const parts = sectionsOf(items)
    const a = parts.findIndex((s) => s.head?.id === moved.id)
    const b = parts.findIndex((s) => s.head?.id === items[to].id || s.rows.includes(items[to]))
    moveRows(moved, arrayMove(parts, a, Math.max(1, b)).flatMap((s) => (s.head ? [s.head, ...s.rows] : s.rows)))
  }

  // 「移到」：放在那一段的最後
  function handleMoveTo(item: ChecklistItem, s: ChecklistSection) {
    setMovingId(null)
    const after = s.rows[s.rows.length - 1] ?? s.head
    const next = items.filter((i) => i.id !== item.id)
    next.splice(after ? next.findIndex((i) => i.id === after.id) + 1 : 0, 0, item)
    moveRows(item, next)
  }

  function moveRows(moved: ChecklistItem, next: ChecklistItem[]) {
    const before = items.map((i) => i.id)
    if (next.every((it, i) => it.id === before[i])) return
    const headOf = (its: ChecklistItem[]) => sectionsOf(its).find((s) => s.rows.some((i) => i.id === moved.id))?.head
    const head = headOf(next)
    const crossed = moved.kind === 'item' && head?.id !== headOf(items)?.id
    // 換到別段後，原本縮排所屬的上一項已經不在了
    const outdent = crossed && moved.indent > 0
    showUndo(crossed ? `已移到${head ? `「${head.text || '小標題'}」` : '最上面'}` : '已移動', () => {
      // 期間新加的列跟著它現在的上一列，其餘照原順序
      const cur = itemsRef.current
      const known = new Set(before)
      const back = before.flatMap((id) => cur.find((i) => i.id === id) ?? [])
      cur.forEach((it, i) => {
        if (!known.has(it.id)) back.splice(i > 0 ? back.findIndex((b) => b.id === cur[i - 1].id) + 1 : 0, 0, it)
      })
      void applyOrder(back)
      const now = cur.find((i) => i.id === moved.id)
      if (outdent && now) void handleIndent(now, moved.indent)
    })
    void applyOrder(next)
    if (outdent) void handleIndent(moved, 0)
  }

  async function applyOrder(next: ChecklistItem[]) {
    const place = new Map(next.map((it, i) => [it.id, i]))
    onItemsChange((prev) => prev.map((p) => ({ ...p, sort_order: place.get(p.id) ?? p.sort_order })))
    onEdited()
    let order = next
    // 剛加的列還沒建立就改順序會漏掉它：等落地後照當下的順序寫
    if (creating.current.size > 0) {
      await Promise.all(creating.current.values())
      order = itemsRef.current
    }
    try {
      await reorderChecklistItems(order.filter((it) => !isUncreated(it.id)).map((it) => it.id))
    } catch (err) {
      setError(errMessage(err))
    }
  }

  const rowProps = {
    focusReq,
    onFocusHandled: clearFocusReq,
    onToggle: handleToggle,
    onSaveText: handleSaveText,
    onDiscardText: (item: ChecklistItem, savedText: string) => {
      clearErrorFor(itemDraftKey(item.id))
      onItemsChange((prev) => prev.map((p) => (p.id === item.id ? { ...p, text: savedText } : p)))
    },
    onEnter: handleEnter,
    onMergeBack: handleMergeBack,
    onIndent: (item: ChecklistItem, next: number) => void handleIndent(item, next),
    onPaste: handlePaste,
    onActive: (row: ActiveRow) => {
      activeRow.current = row
    },
    onRetryCreate: (item: ChecklistItem) => void handleRetryCreate(item),
    onDiscardNew: handleDiscardNew,
  }

  function leave() {
    // 離開前把停手未滿 600ms 的標題送出（草稿已在本機，失敗回來仍找得到）
    titleSave.flush()
    void discardBlankRows()
    onBack()
  }
  useBackLayer(tabActive, leave)

  const parts = sectionsOf(items)
  const moving = items.find((i) => i.id === movingId) ?? null

  return (
    <>
      <div className="relative flex h-full flex-col" onFocus={handleFocusIn} onBlur={handleFocusOut}>
        <div className="flex flex-none items-start gap-1 px-2 pb-1 pt-2">
          <button
            type="button"
            onClick={leave}
            aria-label="返回清單列表"
            className="flex h-11 w-11 flex-none items-center justify-center text-ink-2"
          >
            <Icon name="back" size={20} />
          </button>
          <textarea
            ref={titleRef}
            data-edit="title"
            rows={1}
            aria-label="清單名稱"
            enterKeyHint="next"
            onKeyDown={(e) => {
              // 注音選字的 Enter 不算（同項目列）
              if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.keyCode === 229) return
              e.preventDefault()
              titleSave.flush()
              handleTitleEnter()
            }}
            value={titleDraft}
            placeholder="清單名稱"
            onChange={(e) => {
              const type = (e.nativeEvent as InputEvent).inputType
              // 有些手機輸入法的 Enter 直接送進一個換行（同項目列）
              if (type === 'insertLineBreak' || type === 'insertParagraph') {
                titleSave.flush()
                handleTitleEnter()
                return
              }
              const v = e.target.value.replace(/\r?\n/g, ' ')
              setTitleDraft(v)
              setDraftStore(titleKey, v)
              titleSave.schedule(v)
            }}
            onFocus={() => {
              titleFocused.current = true
            }}
            onBlur={() => {
              titleFocused.current = false
              titleSave.flush()
            }}
            className="min-w-0 flex-1 resize-none overflow-hidden bg-transparent py-2 text-xl font-bold leading-[28px] outline-none placeholder:text-ink-3"
          />
          <span className="flex h-11 flex-none items-center">
            <CountChip items={items} />
          </span>
          <button
            type="button"
            onClick={() => {
              blurField()
              onMore()
            }}
            aria-label="清單選項"
            className="flex h-11 w-11 flex-none items-center justify-center text-ink-2"
          >
            <Icon name="more" size={18} />
          </button>
        </div>

        {/* 打字中不顯示：打完馬上點下面時，這行剛好消失會讓整頁往上跳、點擊落空 */}
        {titleUnsaved !== null && editId !== 'title' && (
          <div className="flex-none px-4">
            <UnsavedNote
              onRetry={() => saveTitle(titleUnsaved)}
              onDiscard={() => {
                // 先取確認值再清草稿（clearDraft 會一併丟掉確認值）
                const saved = savedTitleRef.current
                clearDraft(titleKey)
                clearErrorFor(titleKey)
                setTitleDraft(saved)
                if (list.title !== saved) onListPatched({ title: saved })
              }}
            />
          </div>
        )}

        <div className="flex-none px-4 pb-2">
          <button
            type="button"
            onClick={handleAddHeading}
            {...keepFocus}
            className="inline-flex h-10 items-center gap-2 rounded-md bg-primary-soft px-[14px] text-sm font-bold text-primary-deep"
          >
            <Icon name="plus" size={13} /> 新增小標題
          </button>
        </div>

        {error && <div className="flex-none px-4 pb-2 text-center text-sm text-danger-ink">{error}</div>}

        {/* 底下留白：復原提示浮出時不蓋住最後一列 */}
        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-4 pb-[80px]">
          <div
            data-paper
            className="rounded-lg px-1 py-2 shadow-1"
            style={{ background: cardBackground(list.color) }}
          >
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={(e) => void handleDragEnd(e)}>
              <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
                {parts.map((s, n) => (
                  <div key={s.head?.id ?? 'loose'} className={n > 0 ? 'mt-2' : ''}>
                    {s.head && <SortableRow item={s.head} {...rowProps} />}
                    {s.rows.map((it) => (
                      <SortableRow key={it.id} item={it} {...rowProps} />
                    ))}
                    <button
                      type="button"
                      onClick={() => handleAddTo(s)}
                      {...keepFocus}
                      aria-label={s.head ? `在「${s.head.text || '小標題'}」新增項目` : '新增項目'}
                      className="flex h-11 w-full items-center text-left text-base text-ink-2"
                    >
                      <span className="flex w-11 flex-none justify-center">
                        <Icon name="plus" size={15} />
                      </span>
                      新增項目
                    </button>
                  </div>
                ))}
              </SortableContext>
            </DndContext>
          </div>
        </div>

        {undo && (
          <div
            className={`pointer-events-none absolute inset-x-0 z-40 ${editing ? 'bottom-[64px]' : 'bottom-3'}`}
            {...keepFocus}
          >
            <UndoBar
              key={undo.n}
              message={undo.message}
              onUndo={
                undo.run &&
                (() => {
                  setUndo(null)
                  undo.run?.()
                })
              }
              onDismiss={dismissUndo}
            />
          </div>
        )}

        {/* 打字時貼在鍵盤上方，是對這一列的動作 */}
        {editing && (
          <div
            className="flex flex-none items-center justify-between border-t border-line bg-surface px-1 py-1"
            {...keepFocus}
          >
            <div className="flex min-w-0">
              {editItem && <BarButton icon="trash" label="刪除" onClick={() => handleRemoveActive(editItem)} />}
              {editItem?.kind === 'item' && parts.length > 1 && (
                <BarButton
                  icon="move"
                  label="移到"
                  onClick={() => {
                    setMovingId(editItem.id)
                    blurField()
                  }}
                />
              )}
              {editItem?.kind === 'item' && (
                <BarButton
                  icon={editItem.indent ? 'outdent' : 'indent'}
                  label={editItem.indent ? '取消縮排' : '縮排'}
                  onClick={() => void handleIndent(editItem, editItem.indent ? 0 : 1)}
                />
              )}
            </div>
            <button
              type="button"
              onClick={blurField}
              className="h-11 flex-none rounded-md px-3 text-base font-bold text-primary-deep"
            >
              完成
            </button>
          </div>
        )}
      </div>

      {moving && (
        <Sheet onClose={() => setMovingId(null)}>
          <div className="flex flex-none items-start justify-between gap-3 px-[22px] pb-2">
            <h2 className="min-w-0 truncate text-lg font-bold">移動「{moving.text || '空白項目'}」</h2>
            <SheetCloseButton onClick={() => setMovingId(null)} />
          </div>
          <div className="min-h-0 overflow-y-auto px-[22px] pb-[34px]">
            {parts.map((s) => {
              const here = s.rows.some((i) => i.id === moving.id)
              return (
                <button
                  key={s.head?.id ?? 'loose'}
                  type="button"
                  disabled={here}
                  onClick={() => handleMoveTo(moving, s)}
                  className="flex min-h-[52px] w-full items-center justify-between gap-3 border-b border-line text-left text-base font-bold last:border-0 disabled:text-ink-3"
                >
                  <span className="min-w-0 break-words">{s.head ? s.head.text || '小標題' : '最上面（沒有小標題）'}</span>
                  {here && <span className="flex-none text-sm">目前在這裡</span>}
                </button>
              )
            })}
          </div>
        </Sheet>
      )}
    </>
  )
}

function blurField() {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
}

// textarea 依內容長高，長名稱與長項目才讀得完
function fitHeight(el: HTMLTextAreaElement | null) {
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${el.scrollHeight}px`
}

function BarButton({
  icon,
  label,
  onClick,
}: {
  icon: 'trash' | 'move' | 'indent' | 'outdent'
  label: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-11 flex-none items-center gap-[6px] rounded-md px-2 text-base font-bold text-ink-2 min-[380px]:px-3"
    >
      <Icon name={icon} size={16} /> {label}
    </button>
  )
}

interface RowProps {
  item: ChecklistItem
  focusReq: FocusReq | null
  onFocusHandled: () => void
  onToggle: (item: ChecklistItem) => void
  onSaveText: (item: ChecklistItem, text: string, savedText: string) => void
  onDiscardText: (item: ChecklistItem, savedText: string) => void
  onEnter: (item: ChecklistItem, caret: number, draft: string, savedText: string) => void
  onMergeBack: (item: ChecklistItem, draft: string, savedText: string) => void
  onIndent: (item: ChecklistItem, next: number) => void
  onPaste: (item: ChecklistItem, lines: string[], before: string, savedText: string) => void
  onActive: (row: ActiveRow) => void
  onRetryCreate: (item: ChecklistItem) => void
  onDiscardNew: (item: ChecklistItem) => void
}

function SortableRow(props: RowProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: props.item.id,
  })
  return (
    <Row
      {...props}
      nodeRef={setNodeRef}
      style={{
        transform: CSS.Translate.toString(transform),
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
          aria-label={`拖曳 ${props.item.text || '空白項目'}`}
          style={{ touchAction: isDragging ? 'none' : undefined }}
          className="flex h-11 w-10 flex-none cursor-grab items-center justify-center text-ink-3 active:cursor-grabbing"
        >
          <Icon name="grip" size={14} />
        </button>
      }
    />
  )
}

// 單列：勾選框＋常駐輸入框＋握把。
// 刪除、移到、縮排在底部工具列：放在列的下方會隨焦點出現又消失，把下面的列推來推去、點擊落空。
function Row({
  item,
  focusReq,
  onFocusHandled,
  onToggle,
  onSaveText,
  onDiscardText,
  onEnter,
  onMergeBack,
  onIndent,
  onPaste,
  onActive,
  onRetryCreate,
  onDiscardNew,
  handle,
  nodeRef,
  style,
}: RowProps & {
  handle: ReactNode
  nodeRef?: (node: HTMLElement | null) => void
  style?: React.CSSProperties
}) {
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const key = itemDraftKey(item.id)
  useDraftsVersion()
  const stored = getDraft(key)
  const [draft, setDraft] = useState(() => stored ?? item.text)
  const [focused, setFocused] = useState(false)
  // 「已存的字」以第一次掛載時的 item.text 為基準、成功後跟著更新：
  // 樂觀更新會先把 item.text 改成新字，不能拿它判斷有沒有改
  const savedTextRef = useRef(item.text)
  if (stored === null && !isSaving(key)) savedTextRef.current = item.text
  else {
    const c = getConfirmed(key)
    if (c !== null) savedTextRef.current = c
  }

  // 共編關鍵：對方的改動會讓整包 items 被 refetch 換掉，但**正在編輯的這一列不能被蓋**，
  // 否則打到一半的字會被拉回舊值。其餘列照常即時更新。
  // 本機草稿同理：寫入成功前一律顯示使用者打的字
  useEffect(() => {
    if (!focused) setDraft(stored ?? item.text)
  }, [item.text, focused, stored])
  const unsavedText = stored !== null && !isSaving(key) && stored !== savedTextRef.current ? stored : null

  const { schedule, flush, cancel } = useDebouncedSave<string>((v) =>
    onSaveText(item, v, savedTextRef.current),
  )

  // 插入/合併後把游標送到定位。焦點當下就移過去：晚一格畫面的話，
  // Enter 後緊接著打的字會落在上一列。
  // 游標位置在下一格再放一次，因為受控值稍後更新會把它頂到最後面；已經又打了字就不動。
  useLayoutEffect(() => {
    if (focusReq?.id !== item.id) return
    const place = () => {
      const el = inputRef.current
      if (!el) return
      const pos = Math.min(focusReq.caret, el.value.length)
      el.setSelectionRange(pos, pos)
    }
    const text = item.text
    inputRef.current?.focus()
    place()
    const raf = requestAnimationFrame(() => {
      if (inputRef.current?.value === text) place()
      onFocusHandled()
    })
    return () => cancelAnimationFrame(raf)
    // 不放 item.text：打字後存檔會改它，不該因此再搶一次焦點
  }, [focusReq, item.id, onFocusHandled])

  const heading = item.kind === 'heading'

  function enterAt(text: string, caret: number) {
    // 空列再按 Enter 就是打完了；縮排的先退回外層
    if (!heading && !text.trim()) {
      if (item.indent) onIndent(item, 0)
      else blurField()
      return
    }
    const saved = savedTextRef.current
    // 本列的新內容改由 onEnter 寫，排程中的舊值與草稿留著會把它蓋回去
    cancel()
    clearDraft(key)
    setDraft(text.slice(0, caret))
    onEnter(item, caret, text, saved)
  }

  // 長項目要能直接讀完（兩人的待辦常只差名字，藏在單行框右邊就分不出來）：
  // 用 textarea 依內容長高；Enter 仍是開新列，所以內容本身不會有換行字元
  useLayoutEffect(() => fitHeight(inputRef.current), [draft])

  return (
    <div ref={nodeRef} data-row={item.id} style={style}>
      <div
        className={`flex items-start rounded-md ${focused ? 'bg-[rgba(35,29,51,0.05)]' : ''}`}
        style={{ paddingLeft: heading ? 10 : item.indent * 24 }}
      >
        {!heading && (
          <button
            type="button"
            onClick={() => onToggle(item)}
            {...keepFocus}
            // 報讀念出是哪一項與目前狀態，例如「護照，未勾選」
            role="checkbox"
            aria-checked={item.is_checked}
            aria-label={item.text || '空白項目'}
            className="flex h-11 w-11 flex-none items-center justify-center"
          >
            <CheckBox on={item.is_checked} />
          </button>
        )}

        <textarea
          ref={inputRef}
          data-edit={item.id}
          rows={1}
          value={draft}
          placeholder={heading ? '小標題' : '輸入項目'}
          aria-label={heading ? '小標題' : '清單項目'}
          onChange={(e) => {
            const v = e.target.value
            const breakAt = v.indexOf('\n')
            if (breakAt >= 0) {
              const type = (e.nativeEvent as InputEvent).inputType
              if (type === 'insertLineBreak' || type === 'insertParagraph') {
                // 有些手機輸入法的 Enter 認不出按鍵、直接送進一個換行：照 Enter 處理
                enterAt(v.slice(0, breakAt) + v.slice(breakAt + 1), breakAt)
                return
              }
              const lines = splitPastedLines(v, !draft.trim())
              if (lines.length === 0) return
              const saved = savedTextRef.current
              cancel()
              setDraft(lines[0])
              setDraftStore(key, lines[0])
              onPaste(item, lines, draft, saved)
              return
            }
            setDraft(v)
            setDraftStore(key, v)
            schedule(v)
          }}
          onFocus={() => {
            setFocused(true)
            onActive({ id: item.id, flush, cancel, setText: setDraft })
          }}
          onBlur={() => {
            setFocused(false)
            flush()
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              // 注音選字的 Enter 不能當成換列；Safari 不支援 isComposing，要靠 keyCode 229 補
              if (e.nativeEvent.isComposing || e.keyCode === 229) return
              e.preventDefault()
              enterAt(draft, e.currentTarget.selectionStart ?? draft.length)
              return
            }
            if (
              e.key === 'Backspace' &&
              e.currentTarget.selectionStart === 0 &&
              e.currentTarget.selectionEnd === 0
            ) {
              e.preventDefault()
              const saved = savedTextRef.current
              cancel()
              // 草稿等合併確定成功才清（失敗時本列要帶著字回來）
              onMergeBack(item, draft, saved)
              return
            }
            if (e.key === 'Tab' && !heading) {
              e.preventDefault()
              onIndent(item, e.shiftKey ? 0 : 1)
            }
          }}
          className={`min-w-0 flex-1 resize-none overflow-hidden bg-transparent py-[10px] text-base leading-[24px] outline-none placeholder:text-ink-3 ${
            heading ? 'font-bold' : item.is_checked ? 'text-ink-2' : ''
          }`}
        />
        {handle}
      </div>

      {isUncreated(item.id) ? (
        <div className="pl-[11px]">
          <UnsavedNote
            onRetry={() => onRetryCreate(item)}
            discardLabel="捨棄這一列"
            onDiscard={() => onDiscardNew(item)}
          />
        </div>
      ) : unsavedText !== null && !focused && (
        <div className="pl-[11px]">
          <UnsavedNote
            onRetry={() => onSaveText(item, unsavedText, savedTextRef.current)}
            onDiscard={() => {
              clearDraft(key)
              setDraft(savedTextRef.current)
              onDiscardText(item, savedTextRef.current)
            }}
          />
        </div>
      )}
    </div>
  )
}

function itemDraftKey(id: string) {
  return `cl-item:${id}`
}

function UnsavedNote({
  onRetry,
  onDiscard,
  discardLabel = '改回已存',
}: {
  onRetry: () => void
  onDiscard: () => void
  discardLabel?: string
}) {
  return (
    <div className="mb-1 flex items-center gap-2 text-sm font-bold text-danger-ink" role="alert">
      <Icon name="warn" size={12} className="text-danger" /> 尚未儲存
      <button
        type="button"
        onClick={onRetry}
        className="rounded-sm px-2 py-[2px] text-primary-deep underline underline-offset-2"
      >
        重試
      </button>
      <button
        type="button"
        onClick={onDiscard}
        className="rounded-sm px-2 py-[2px] text-ink-2 underline underline-offset-2"
      >
        {discardLabel}
      </button>
    </div>
  )
}
