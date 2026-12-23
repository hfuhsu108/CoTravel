import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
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
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import type { Checklist, ChecklistItem } from '../../lib/types'
import { useTabActive } from '../../lib/tabActive'
import { useBackLayer } from '../../lib/backLayers'
import {
  insertChecklistItemAt,
  mergeChecklistItem,
  removeCheckedItems,
  removeChecklistItem,
  renameChecklist,
  reorderChecklistItems,
  restoreChecklistItem,
  setChecklistFlags,
  splitChecklistItem,
  uncheckAllItems,
  updateChecklistItem,
} from '../../lib/checklists'
import UndoBar from '../ui/UndoBar'
import { errMessage } from '../../lib/errMessage'
import { cardBackground } from '../../lib/cardColors'
import { useDebouncedSave } from '../../lib/useDebouncedSave'
import Icon, { type IconName } from '../Icon'
import ColorPicker from './ColorPicker'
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
import { isUncreated, setUncreated } from '../../lib/checklistPending'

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
  // 草稿生命週期（lib/drafts）：打字當下就寫進本機草稿，寫入成功才清。
  // 停手前、傳送中、失敗後切頁或返回都不會掉字——回到這份清單時草稿仍在，可重試或捨棄。
  useDraftsVersion()
  const titleKey = `cl-title:${list.id}`
  const [titleDraft, setTitleDraft] = useState(() => getDraft(titleKey) ?? list.title)
  const titleFocused = useRef(false)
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
    creating.current.set(id, new Promise<boolean>((r) => (settle = r)))
    return (ok) => {
      creating.current.delete(id)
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
        { id: item.id, text, indent: item.kind === 'item' ? item.indent : 0 },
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
      if (saveSeq.current.get(item.id) !== seq) return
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
      const newText = getDraft(newKey) ?? after
      if (getDraft(newKey) === null) setDraftStore(newKey, newText)
      markUncreated(newId, true)
      onItemsChange((prev) => prev.map((p) => (p.id === newId ? { ...p, text: newText } : p)))
      // 原列在伺服器上仍是切開前的字：前半段留成草稿，該列會出現「尚未儲存　重試／改回已存」
      if (!isUncreated(item.id)) restoreDraft(key, before, getConfirmed(key) ?? savedText)
      setError(errMessage(e), newKey)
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

  async function handleIndent(item: ChecklistItem, next: number) {
    if (item.kind !== 'item' || item.indent === next) return
    onItemsChange((prev) => prev.map((p) => (p.id === item.id ? { ...p, indent: next } : p)))
    onEdited()
    try {
      await updateItem(item.id, { indent: next })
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
      await updateItem(item.id, { kind: next, indent: 0, is_checked: false })
    } catch (e) {
      onItemsChange((prev) => prev.map((p) => (p.id === item.id ? item : p)))
      setError(errMessage(e))
    }
  }

  async function handleRemove(item: ChecklistItem) {
    onItemsChange((prev) => prev.filter((p) => p.id !== item.id))
    onEdited()
    try {
      await removeItem(item.id)
      // 刪除確定成功才清草稿：失敗時這列會回來，未存的字與重試入口要跟著回來
      clearDraft(itemDraftKey(item.id))
      setUndoItem(item)
    } catch (e) {
      onItemsChange((prev) => [...prev, item].sort((a, b) => a.sort_order - b.sort_order))
      setError(errMessage(e))
    }
  }

  // 刪除不彈確認框（連續整理時太煩），改成刪了先生效、底部給幾秒「復原」
  const [undoItem, setUndoItem] = useState<ChecklistItem | null>(null)
  const dismissUndo = useCallback(() => setUndoItem(null), [])
  async function handleUndoRemove(item: ChecklistItem) {
    setUndoItem(null)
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

  // 更多選項：Esc 關閉並把焦點還給「更多選項」鈕（比照其他浮層）
  const moreBtnRef = useRef<HTMLButtonElement>(null)
  // 清單分頁切到背景時不攔 Esc，否則會吃掉眼前那頁的 Esc
  const tabActive = useTabActive()
  useEffect(() => {
    if (!menuOpen || !tabActive) return
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      setMenuOpen(false)
      moreBtnRef.current?.focus()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [menuOpen, tabActive])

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
    const created = trackCreate(newId)
    setFocusReq({ id: newId, caret: 0 })
    try {
      await insertChecklistItemAt(list, items, items.length, { id: newId, text: '', indent: 0 })
      created(true)
      onEdited()
    } catch (e) {
      onItemsChange((prev) => prev.filter((p) => p.id !== newId))
      setError(errMessage(e))
      created(false)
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
      await reorderChecklistItems(reindexed.filter((it) => !isUncreated(it.id)).map((it) => it.id))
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
    onIndent: handleIndent,
    onKindToggle: handleKindToggle,
    onRemove: handleRemove,
    onRetryCreate: (item: ChecklistItem) => void handleRetryCreate(item),
    onDiscardNew: handleDiscardNew,
  }

  function leave() {
    // 離開前把停手未滿 600ms 的標題送出（草稿已在本機，失敗回來仍找得到）
    titleSave.flush()
    onBack()
  }
  useBackLayer(tabActive, leave)

  return (
    <div className="relative flex h-full flex-col" style={{ background: bg }}>
      {/* 頂列：返回 + 完成度。標題改在內容區第一行（同 Keep），長清單捲動時會一起捲走。 */}
      <div className="flex flex-none items-center gap-2 px-3 pb-1 pt-3">
        <button
          type="button"
          onClick={leave}
          aria-label="返回清單列表"
          className="tap flex h-9 w-9 flex-none items-center justify-center rounded-md text-ink-2 active:bg-[rgba(35,29,51,0.06)]"
        >
          <Icon name="back" size={19} />
        </button>
        <div className="flex-1" />
        {checkable.length > 0 && (
          <span className="num flex-none pr-2 text-sm font-extrabold text-primary-deep">
            {checked.length}/{checkable.length}
          </span>
        )}
      </div>

      {error && (
        <div className="flex-none px-4 pb-2 text-center text-sm text-danger-ink">{error}</div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        <input
          value={titleDraft}
          placeholder="標題"
          onChange={(e) => {
            setTitleDraft(e.target.value)
            setDraftStore(titleKey, e.target.value)
            titleSave.schedule(e.target.value)
          }}
          onFocus={() => {
            titleFocused.current = true
          }}
          onBlur={() => {
            titleFocused.current = false
            titleSave.flush()
          }}
          className="mb-[10px] w-full bg-transparent py-1 text-xl font-extrabold leading-[1.3] outline-none placeholder:text-ink-4"
        />
        {titleUnsaved !== null && (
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
          className="flex w-full items-center gap-[10px] py-[9px] pl-[26px] text-left text-base text-ink-3 active:text-primary-deep"
        >
          <Icon name="plus" size={15} /> 清單項目
        </button>
      </div>

      {undoItem && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[64px] z-40">
          <UndoBar
            message={`已移除「${undoItem.text || '空白項目'}」`}
            onUndo={() => void handleUndoRemove(undoItem)}
            onDismiss={dismissUndo}
          />
        </div>
      )}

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
          <ToolButton
            icon="more"
            label="更多選項"
            btnRef={moreBtnRef}
            onClick={() => setMenuOpen(true)}
          />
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
            <div className="absolute bottom-[52px] right-3 z-30 w-[212px] overflow-hidden rounded-md bg-surface shadow-3">
              <MenuRow
                icon="copy"
                label="複製這份清單"
                onClick={() => {
                  setMenuOpen(false)
                  onCopy()
                }}
              />
              <MenuRow
                icon="bag"
                label="複製到其他旅程"
                onClick={() => {
                  setMenuOpen(false)
                  onCopyToTrip()
                }}
              />
              {checked.length > 0 && (
                <>
                  <MenuRow
                    icon="uncheck"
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
  btnRef,
}: {
  icon: IconName
  label: string
  onClick: () => void
  active?: boolean
  btnRef?: React.Ref<HTMLButtonElement>
}) {
  return (
    <button
      ref={btnRef}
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
      className={`flex w-full items-center gap-[10px] px-[14px] py-[12px] text-left text-base font-bold active:bg-surface-2 ${
        last ? '' : 'border-b border-line'
      } ${danger ? 'text-danger-ink' : 'text-ink-2'}`}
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
  onKindToggle: (item: ChecklistItem) => void
  onRemove: (item: ChecklistItem) => void
  onRetryCreate: (item: ChecklistItem) => void
  onDiscardNew: (item: ChecklistItem) => void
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
          // 36px 寬、撐滿列高；-mx-[7px] 抵銷多出的寬度，列內文字位置不變
          className="-mx-[7px] flex w-9 flex-none cursor-grab items-center justify-center self-stretch text-ink-4 active:cursor-grabbing"
        >
          <Icon name="grip" size={13} />
        </button>
      }
    />
  )
}

// 單列：常駐輸入框（Keep 式），focus 時才在下方浮出縮排/小標題等次要操作，
// 讓平時的版面只剩「勾選框 + 文字」。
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
  onKindToggle,
  onRemove,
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

  // 長項目要能直接讀完（兩人的待辦常只差名字，藏在單行框右邊就分不出來）：
  // 用 textarea 依內容長高；Enter 仍是開新列，所以內容本身不會有換行字元
  useLayoutEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [draft])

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
      {/* items-start：長項目換成多行時，勾選框與垃圾桶對齊第一行 */}
      <div className="flex items-start gap-[8px] py-[3px]">
        {handle}

        {heading ? null : (
          <button
            type="button"
            onClick={() => onToggle(item)}
            // 報讀念出是哪一項與目前狀態，例如「護照，未勾選」
            role="checkbox"
            aria-checked={item.is_checked}
            aria-label={item.text || '空白項目'}
            // after 偽元素把觸控區撐到約 30×34，外觀維持 22px 方框。高度不可超過列高（約 40px）：
            // 原本撐到 44px 會跨進下一列，點這列下緣勾到下一項（同垃圾桶，Codex 2026-12-16）
            className={`relative mt-[6px] flex h-[22px] w-[22px] flex-none items-center justify-center rounded-[6px] border-2 transition after:absolute after:-inset-x-[4px] after:-inset-y-[6px] after:content-[''] ${
              item.is_checked
                ? 'border-primary bg-primary text-white'
                : 'border-line-strong bg-[rgba(255,255,255,0.55)]'
            }`}
            style={{ marginLeft: item.indent === 1 ? 20 : 0 }}
          >
            {item.is_checked && <Icon name="check" size={12} />}
          </button>
        )}

        <textarea
          ref={inputRef}
          rows={1}
          value={draft}
          placeholder={heading ? '小標題' : ''}
          aria-label={heading ? '小標題' : '清單項目'}
          onChange={(e) => {
            // 貼上多行文字時換行改成空白：一列就是一個項目，換列一律用 Enter
            const v = e.target.value.replace(/\r?\n/g, ' ')
            setDraft(v)
            setDraftStore(key, v)
            schedule(v)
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
              const saved = savedTextRef.current
              // 本列的新內容改由 onEnter 寫，排程中的舊值與草稿留著會把它蓋回去
              cancel()
              clearDraft(key)
              setDraft(draft.slice(0, caret))
              onEnter(item, caret, draft, saved)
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
          className={`min-w-0 flex-1 resize-none overflow-hidden bg-transparent py-[6px] leading-[1.5] outline-none ${
            heading
              ? 'text-lg font-extrabold text-ink placeholder:text-ink-4'
              : // 彩色卡底上 ink-3 對比不足 4.5，已完成改用 ink-2（勾選框已標示完成）
                `text-base ${item.is_checked ? 'text-ink-2' : 'text-ink'}`
          }`}
        />

        <button
          type="button"
          onClick={() => onRemove(item)}
          aria-label={`刪除 ${item.text || '這一列'}`}
          // 觸控區約 38×34、不用垂直負 margin：原本 -my-[8px] 讓按鈕高過列高，點這列下緣會刪到下一項。
          // 用垃圾桶＋ink-3：× 在其他頁是「關閉」，且 ink-4 在彩色卡底對比只有約 1.5∶1（Codex 2026-12-16）
          className="-mr-[8px] ml-[-4px] flex-none px-[12px] py-[10px] text-ink-3 active:text-danger"
        >
          <Icon name="trash" size={14} />
        </button>
      </div>

      {isUncreated(item.id) ? (
        <div className="pl-[30px]">
          <UnsavedNote
            onRetry={() => onRetryCreate(item)}
            discardLabel="捨棄這一列"
            onDiscard={() => onDiscardNew(item)}
          />
        </div>
      ) : unsavedText !== null && !focused && (
        <div className="pl-[30px]">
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
      className={`flex h-7 w-7 items-center justify-center rounded-sm disabled:opacity-30 ${
        active ? 'bg-primary-soft text-primary-deep ring-1 ring-inset ring-primary-deep' : 'bg-[rgba(35,29,51,0.06)] text-ink-2'
      }`}
    >
      <Icon name={icon} size={13} />
    </button>
  )
}
