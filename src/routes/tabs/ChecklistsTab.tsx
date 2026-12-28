import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useAuth } from '../../lib/auth'
import { useTripRealtime } from '../../lib/tripRealtime'
import {
  copyChecklist,
  createChecklist,
  deleteChecklistIfBlank,
  listAllChecklistItems,
  listChecklists,
  removeCheckedItems,
  removeChecklist,
  setChecklistFlags,
  uncheckAllItems,
  updateChecklistItem,
} from '../../lib/checklists'
import { logActivity } from '../../lib/activity'
import { errMessage } from '../../lib/errMessage'
import type { Checklist, ChecklistItem } from '../../lib/types'
import Icon from '../../components/Icon'
import EmptyState from '../../components/ui/EmptyState'
import TripHeader from '../../components/TripHeader'
import { recall, remember } from '../../lib/tabMemory'
import { useTabActive } from '../../lib/tabActive'
import { useBackLayer } from '../../lib/backLayers'
import ChecklistDetail from '../../components/checklists/ChecklistDetail'
import CopyToTripSheet from '../../components/checklists/CopyToTripSheet'
import ChecklistCard, { PREVIEW_LIMIT } from '../../components/checklists/ChecklistCard'
import ChecklistOptionsSheet from '../../components/checklists/ChecklistOptionsSheet'
import { getDraft } from '../../lib/drafts'
import { isUncreated, keepUncreated, whenCreated } from '../../lib/checklistPending'
import { useOnline } from '../../lib/useOnline'
import { formatSyncTime } from '../../lib/date'
import { getChecklistsSnapshot, saveChecklistsSnapshot } from '../../lib/offline/checklistsCache'
import ChecklistReadOnly from '../../components/checklists/ChecklistReadOnly'
import UndoBar from '../../components/ui/UndoBar'

// 顯示離線副本期間，隔多久自動再試一次連線（連著 Wi-Fi 卻沒網路時不會有 online 事件）
const RETRY_EVERY_MS = 20_000

// 清單分頁：兩欄卡片直接列出內容、可當場打勾；上色、釘選、封存等都在「⋯」。
// 通知策略：新增/刪除/封存即時記一筆；內容編輯在「離開該清單」時彙總記一筆；
// 勾選、上色、釘選一律不記（高頻會洗版，靠 Realtime 同步即可）。
export default function ChecklistsTab() {
  const { tripId = '' } = useParams()
  const { user } = useAuth()
  const meId = user?.id ?? ''
  const { ticks } = useTripRealtime()

  const [lists, setLists] = useState<Checklist[]>([])
  const [items, setItems] = useState<ChecklistItem[]>([])
  const [loading, setLoading] = useState(true)
  // 是否至少成功載入過一次：初載失敗時不可顯示「還沒有清單」，會被誤會成資料被清空
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // 讀不到線上資料、改用離線副本顯示（只能看）。值＝副本的儲存時間
  const [snapshotAt, setSnapshotAt] = useState<string | null>(null)
  const online = useOnline()
  const [undoArchive, setUndoArchive] = useState<Checklist | null>(null)
  const dismissUndoArchive = useCallback(() => setUndoArchive(null), [])
  // 記住開著的那份：已被刪掉時 openList 會是 null，自然回到卡片牆
  const [openId, setOpenId] = useState<string | null>(() => recall('openChecklist', tripId))
  useEffect(() => remember('openChecklist', tripId, openId), [tripId, openId])
  const [copyTarget, setCopyTarget] = useState<Checklist | null>(null)
  const [viewArchived, setViewArchived] = useState(false)
  const [menuId, setMenuId] = useState<string | null>(null) // 開著「⋯」的那份
  // 新清單停在標題；從卡片點某一項進來就捲到那一項
  const [startAt, setStartAt] = useState<'title' | { row: string } | null>(null)
  function openChecklist(id: string, start: 'title' | { row: string } | null = null) {
    setStartAt(start)
    setError(null)
    setOpenId(id)
  }

  async function loadAll(silent = false) {
    if (!silent) setLoading(true)
    try {
      const [ls, its] = await Promise.all([listChecklists(tripId), listAllChecklistItems(tripId)])
      setLists(ls)
      setItems((prev) => keepUncreated(its, prev))
      setLoaded(true)
      setSnapshotAt(null)
      setError(null)
    } catch (e) {
      if (!silent) {
        const snap = await getChecklistsSnapshot(tripId).catch((cacheErr) => {
          console.warn('[checklists] 讀取離線清單失敗', cacheErr)
          return null
        })
        if (snap) {
          setLists(snap.lists)
          setItems(snap.items)
          setSnapshotAt(snap.cachedAt)
          setLoaded(true)
        } else setError(errMessage(e))
      } else console.warn('[checklists] 即時刷新失敗', e)
    } finally {
      if (!silent) setLoading(false)
    }
  }

  useEffect(() => {
    void loadAll()
    // meId：網路不穩時先以離線身分進來，登入狀態恢復後要重抓
  }, [tripId, meId])

  // 線上資料一有變動就更新離線副本（打字連續變動，停手 1 秒才寫）。只在本機的未建立列不算
  useEffect(() => {
    if (!loaded || snapshotAt !== null) return
    const t = window.setTimeout(() => {
      saveChecklistsSnapshot(tripId, {
        lists,
        items: items.filter((i) => !isUncreated(i.id)),
        cachedAt: new Date().toISOString(),
      }).catch((e) => console.warn('[checklists] 離線清單寫入失敗', e))
    }, 1000)
    return () => window.clearTimeout(t)
  }, [loaded, snapshotAt, tripId, lists, items])

  useEffect(() => {
    if (snapshotAt === null || !online) return
    const t = window.setInterval(() => void loadAll(true), RETRY_EVERY_MS)
    return () => window.clearInterval(t)
  }, [snapshotAt, online, tripId])

  // 恢復連線的當下立刻重讀，不等下一次重試
  const wasOnlineRef = useRef(online)
  useEffect(() => {
    const cameBack = online && !wasOnlineRef.current
    wasOnlineRef.current = online
    if (cameBack) void loadAll(true)
  }, [online, tripId])

  // Realtime：兩表任一變更 → 靜默 refetch（事件只當訊號，不讀 payload）
  const tick = ticks.checklists + ticks.checklist_items
  const firstTickRef = useRef(true)
  useEffect(() => {
    if (firstTickRef.current) {
      firstTickRef.current = false
      return
    }
    void loadAll(true)
  }, [tick, tripId])

  const itemsByList = useMemo(() => {
    const m = new Map<string, ChecklistItem[]>()
    for (const it of items) {
      const arr = m.get(it.checklist_id) ?? []
      arr.push(it)
      m.set(it.checklist_id, arr)
    }
    for (const arr of m.values()) arr.sort((a, b) => a.sort_order - b.sort_order)
    return m
  }, [items])

  const openList = openId ? (lists.find((l) => l.id === openId) ?? null) : null

  // 內容編輯計數：離開清單時彙總寫一筆通知（打字過程不通知）
  const editCountRef = useRef(0)
  // 本次新建、還沒決定去留的那份：離開時若有內容才寫「新增」通知
  const createdIdRef = useRef<string | null>(null)

  // 不按左上返回、直接切分頁或按瀏覽器上一頁離開，元件會整個卸載，handleBack 不會跑，
  // 留下「（空白）」卡（Codex 2026-12-16）。卸載時補做同一個清理，只針對自己這次建立的那份。
  useEffect(
    () => () => {
      const id = createdIdRef.current
      if (id) void discardIfStillBlank(tripId, id)
    },
    [tripId],
  )

  // 切到別的分頁：分頁保留在背景不卸載，上面的卸載清理不會跑；照「按返回」同一套清掉沒填東西的新清單
  const tabActive = useTabActive()
  useBackLayer(tabActive && viewArchived && !openList, () => setViewArchived(false))
  const handleBackRef = useRef<(list: Checklist, listItems: ChecklistItem[]) => Promise<void>>(async () => {})
  useEffect(() => {
    if (tabActive) return
    const list = openId ? lists.find((l) => l.id === openId) : null
    if (!list || createdIdRef.current !== list.id) return
    const listItems = items.filter((i) => i.checklist_id === list.id)
    if (isBlank(list, listItems)) void handleBackRef.current(list, listItems)
    // 依賴刻意只放 tabActive：只在切走那一刻判斷，之後清單內容變動不必再觸發
  }, [tabActive])

  function flushEditActivity(list: Checklist) {
    const n = editCountRef.current
    editCountRef.current = 0
    if (n > 0) {
      logActivity(tripId, meId, 'checklist_edit', `編輯了清單「${listLabel(list)}」（${n} 項變動）`)
    }
  }

  async function handleCreate() {
    try {
      // 直接開一份空清單進編輯，不先問標題；離開時沒填東西會自動丟棄
      const created = await createChecklist(tripId, meId, { title: '' })
      setLists((ls) => [...ls, created])
      createdIdRef.current = created.id
      editCountRef.current = 0
      openChecklist(created.id, 'title')
    } catch (e) {
      setError(errMessage(e))
    }
  }

  async function handleBack(list: Checklist, listItems: ChecklistItem[]) {
    setOpenId(null)
    // 只清「這台這次新建」的空白清單，且與切分頁走同一套：重讀資料庫＋資料庫端鎖住後再確認空白
    // （Codex 2026-12-16 晚間複審 #2：原本用本機畫面判斷就刪，旅伴剛寫入的標題會被連帶刪掉）
    if (createdIdRef.current === list.id && isBlank(list, listItems)) {
      editCountRef.current = 0
      createdIdRef.current = null
      const removed = await discardIfStillBlank(tripId, list.id)
      if (removed) {
        setLists((ls) => ls.filter((l) => l.id !== list.id))
        setItems((its) => its.filter((i) => i.checklist_id !== list.id))
      } else {
        void loadAll(true)
      }
      return
    }
    if (createdIdRef.current === list.id) {
      // 剛建立的那份只報「新增」，不必再報一次「編輯」
      createdIdRef.current = null
      editCountRef.current = 0
      logActivity(tripId, meId, 'checklist_add', `新增了清單「${listLabel(list)}」`)
      return
    }
    flushEditActivity(list)
  }
  handleBackRef.current = handleBack

  async function handleRemoveList(list: Checklist) {
    if (!window.confirm(`刪除清單「${listLabel(list)}」？裡面的項目會一併刪除，無法復原。`)) return
    const prevLists = lists
    const prevItems = items
    editCountRef.current = 0 // 整份刪掉了，內容編輯不必再通知
    createdIdRef.current = null
    setOpenId(null)
    setLists((ls) => ls.filter((l) => l.id !== list.id))
    setItems((its) => its.filter((i) => i.checklist_id !== list.id))
    try {
      await removeChecklist(list.id)
      logActivity(tripId, meId, 'checklist_remove', `刪除了清單「${listLabel(list)}」`)
    } catch (e) {
      setLists(prevLists)
      setItems(prevItems)
      setError(errMessage(e))
    }
  }

  async function handleToggleArchive(list: Checklist) {
    const next = !list.is_archived
    setOpenId(null)
    // 封存等同離開這份清單，未彙總的編輯先寫掉
    flushEditActivity(list)
    createdIdRef.current = null
    setLists((ls) => ls.map((l) => (l.id === list.id ? { ...l, is_archived: next } : l)))
    try {
      await setChecklistFlags(list.id, { is_archived: next })
      logActivity(
        tripId,
        meId,
        'checklist_archive',
        `${next ? '封存' : '取消封存'}了清單「${listLabel(list)}」`,
      )
      // 封存後回到列表，卡片就不見了：給幾秒「復原」，不必去「已封存」裡找
      setUndoArchive(next ? { ...list, is_archived: true } : null)
    } catch (e) {
      setLists((ls) => ls.map((l) => (l.id === list.id ? { ...l, is_archived: !next } : l)))
      setError(errMessage(e))
    }
  }

  async function handleTogglePin(list: Checklist) {
    const next = !list.is_pinned
    setLists((ls) => ls.map((l) => (l.id === list.id ? { ...l, is_pinned: next } : l)))
    try {
      await setChecklistFlags(list.id, { is_pinned: next })
    } catch (e) {
      setLists((ls) => ls.map((l) => (l.id === list.id ? { ...l, is_pinned: !next } : l)))
      setError(errMessage(e))
    }
  }

  async function handleColor(list: Checklist, color: string | null) {
    const set = (c: string | null) => setLists((ls) => ls.map((l) => (l.id === list.id ? { ...l, color: c } : l)))
    set(color)
    try {
      await setChecklistFlags(list.id, { color })
    } catch (e) {
      set(list.color)
      setError(errMessage(e))
    }
  }

  // 在總覽直接打勾
  async function handleToggleItem(item: ChecklistItem) {
    const set = (on: boolean) =>
      setItems((its) => its.map((i) => (i.id === item.id ? { ...i, is_checked: on } : i)))
    set(!item.is_checked)
    if (isUncreated(item.id)) return
    try {
      // 剛加完就返回來勾：那一列可能還在建立中
      if (await whenCreated(item.id)) await updateChecklistItem(item.id, { is_checked: !item.is_checked })
    } catch (e) {
      set(item.is_checked)
      setError(errMessage(e))
    }
  }

  // 開著那份時併進離開時的彙總；在總覽操作沒有「離開」可等，直接記
  function noteEdit(list: Checklist) {
    editCountRef.current += 1
    if (openId !== list.id) flushEditActivity(list)
  }

  async function handleUncheckAll(list: Checklist) {
    const ids = new Set((itemsByList.get(list.id) ?? []).filter((i) => i.is_checked).map((i) => i.id))
    const set = (on: boolean) =>
      setItems((its) => its.map((i) => (ids.has(i.id) ? { ...i, is_checked: on } : i)))
    set(false)
    try {
      await uncheckAllItems(list.id)
      noteEdit(list)
    } catch (e) {
      set(true)
      setError(errMessage(e))
    }
  }

  async function handleRemoveChecked(list: Checklist) {
    const gone = (itemsByList.get(list.id) ?? []).filter((i) => i.is_checked)
    if (!window.confirm(`刪除「${listLabel(list)}」已勾選的 ${gone.length} 個項目？無法復原。`)) return
    const ids = new Set(gone.map((i) => i.id))
    setItems((its) => its.filter((i) => !ids.has(i.id)))
    try {
      await removeCheckedItems(list.id)
      noteEdit(list)
    } catch (e) {
      setItems((its) => [...its.filter((i) => !ids.has(i.id)), ...gone])
      setError(errMessage(e))
    }
  }

  async function handleCopy(list: Checklist, targetTripId: string) {
    const listItems = itemsByList.get(list.id) ?? []
    const created = await copyChecklist(list, listItems, targetTripId, meId)
    if (targetTripId === tripId) {
      await loadAll(true)
      logActivity(tripId, meId, 'checklist_add', `複製了清單「${listLabel(created)}」`)
    }
  }

  if (loading) {
    return <div className="flex h-full items-center justify-center text-ink-3">載入中…</div>
  }

  if (!loaded) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
        <p className="text-base leading-[1.7] text-danger-ink">
          清單載入失敗{error ? `：${error}` : ''}
          <br />
          原有資料沒有被刪除。
        </p>
        <button
          type="button"
          onClick={() => void loadAll()}
          className="rounded-md bg-primary px-4 py-[9px] text-base font-bold text-white"
        >
          重試
        </button>
      </div>
    )
  }

  const readOnly = snapshotAt !== null
  if (openList && readOnly) {
    return (
      <div className="h-full lg:mx-auto lg:w-full lg:max-w-[720px]">
        <ChecklistReadOnly list={openList} items={itemsByList.get(openList.id) ?? []} onBack={() => setOpenId(null)} />
      </div>
    )
  }

  const menuList = lists.find((l) => l.id === menuId)
  const sheets = (
    <>
      {menuList && (
        <ChecklistOptionsSheet
          list={menuList}
          checkedCount={(itemsByList.get(menuList.id) ?? []).filter((i) => i.is_checked).length}
          onColor={(c) => void handleColor(menuList, c)}
          onPin={() => void handleTogglePin(menuList)}
          onArchive={() => void handleToggleArchive(menuList)}
          onCopy={() => void handleCopy(menuList, tripId).catch((e) => setError(errMessage(e)))}
          onCopyToTrip={() => setCopyTarget(menuList)}
          onUncheckAll={() => void handleUncheckAll(menuList)}
          onRemoveChecked={() => void handleRemoveChecked(menuList)}
          onRemove={() => void handleRemoveList(menuList)}
          onClose={() => setMenuId(null)}
        />
      )}
      {copyTarget && (
        <CopyToTripSheet
          currentTripId={tripId}
          listTitle={listLabel(copyTarget)}
          onCopy={(target) => handleCopy(copyTarget, target)}
          onClose={() => setCopyTarget(null)}
        />
      )}
    </>
  )

  // 清單內頁（頁內切換，不另開路由：返回時不會離開分頁、捲動位置也單純）
  if (openList) {
    const openItems = itemsByList.get(openList.id) ?? []
    return (
      <div className="flex h-full flex-col lg:relative lg:mx-auto lg:w-full lg:max-w-[720px]">
        <ChecklistDetail
          list={openList}
          items={openItems}
          startAt={startAt}
          onBack={() => void handleBack(openList, itemsByList.get(openList.id) ?? [])}
          onItemsChange={(updater) =>
            setItems((prev) => {
              const mine = updater(prev.filter((i) => i.checklist_id === openList.id))
              return [...prev.filter((i) => i.checklist_id !== openList.id), ...mine]
            })
          }
          onListPatched={(patch) =>
            setLists((ls) => ls.map((l) => (l.id === openList.id ? { ...l, ...patch } : l)))
          }
          onMore={() => setMenuId(openList.id)}
          onEdited={() => {
            editCountRef.current += 1
          }}
        />
        {error && (
          <div role="alert" className="flex-none bg-warn-soft px-4 py-2 text-center text-sm text-danger-ink">
            {error}
          </div>
        )}
        {sheets}
      </div>
    )
  }

  const packed = lists.filter((l) => l.is_archived)
  const visible = viewArchived ? packed : lists.filter((l) => !l.is_archived)
  const sorted = [...visible.filter((l) => l.is_pinned), ...visible.filter((l) => !l.is_pinned)]

  return (
    <div className="flex h-full flex-col lg:relative lg:mx-auto lg:w-full lg:max-w-[720px]">
      {/* 頂列與其他分頁共用（旅程名切換、兩人頭像、最近改動；使用者 2026-12-17 選定方案丙） */}
      <div className="flex-none px-4 pt-2">
        <TripHeader variant="page" />
      </div>
      {/* appbar：標題 + 封存入口（頭像已在頂列，不重複） */}
      <div className="flex flex-none items-center justify-between gap-2 px-4 pb-[10px]">
        <h1 className="truncate text-2xl font-bold tracking-[-0.02em]">{viewArchived ? '已封存' : '清單'}</h1>
        {(viewArchived || packed.length > 0) && (
          <button
            type="button"
            onClick={() => setViewArchived(!viewArchived)}
            className="inline-flex h-10 flex-none items-center gap-[7px] rounded-md border border-line bg-surface px-3 text-sm font-bold text-ink-2"
          >
            <Icon name={viewArchived ? 'checklist' : 'archive'} size={16} />
            {viewArchived ? (
              '回到清單'
            ) : (
              <span>
                已封存 <span className="num">{packed.length}</span>
              </span>
            )}
          </button>
        )}
      </div>

      {error && (
        <div className="flex-none px-4 pb-2 text-center text-sm text-danger-ink">{error}</div>
      )}

      {readOnly && (
        <div
          role="status"
          className="mx-4 mb-[10px] flex flex-none items-center gap-3 rounded-md bg-warn-soft px-3 py-2 text-sm font-bold text-warn-ink"
        >
          <Icon name="cloudoff" size={14} className="flex-none" />
          <span className="min-w-0 flex-1 leading-[1.5]">
            {online ? '網路連不上' : '離線中'}，顯示 {formatSyncTime(snapshotAt)} 存下的清單（只能看）
          </span>
          {online && (
            <button type="button" onClick={() => void loadAll(true)} className="min-h-[36px] flex-none underline underline-offset-2">
              重試
            </button>
          )}
        </div>
      )}

      {/* pb 留出 FAB 的高度，最後一張卡才不會被圓鈕蓋住（同文件匣） */}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-[110px] pt-[2px]">
        {visible.length === 0 ? (
          viewArchived ? (
            <div className="px-5 py-12 text-center text-base leading-[1.7] text-ink-3">沒有封存的清單。</div>
          ) : (
            <EmptyState
              icon="checklist"
              title="還沒有清單"
              hint="行李、伴手禮，或任何你們要一起完成的事。"
              action={readOnly ? undefined : { label: '建立清單', icon: 'plus', onClick: () => void handleCreate() }}
              className="py-12"
            />
          )
        ) : (
          <CardGrid
            lists={sorted}
            itemsByList={itemsByList}
            onOpen={(id, row) => openChecklist(id, row ? { row } : null)}
            onToggle={readOnly ? undefined : (it) => void handleToggleItem(it)}
            onMore={readOnly ? undefined : setMenuId}
          />
        )}
      </div>

      {/* 右下新增 FAB（同文件匣的上傳鈕）；封存檢視下不提供新增 */}
      {!viewArchived && !readOnly && (
        <button
          type="button"
          onClick={() => void handleCreate()}
          aria-label="新增清單"
          className="absolute bottom-6 right-5 z-20 flex h-14 w-14 items-center justify-center rounded-full bg-primary text-white shadow-3 active:scale-95"
        >
          <Icon name="plus" size={26} />
        </button>
      )}

      {undoArchive && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[96px] z-30">
          <UndoBar
            message={`已封存「${listLabel(undoArchive)}」`}
            onUndo={() => {
              const l = undoArchive
              setUndoArchive(null)
              void handleToggleArchive({ ...l, is_archived: true })
            }}
            onDismiss={dismissUndoArchive}
          />
        </div>
      )}
      {sheets}
    </div>
  )
}

// 無標題的清單在通知句與確認框裡要有個稱呼
function listLabel(list: Checklist): string {
  return list.title.trim() || '（無標題）'
}

// 離開新建清單時的清理（返回與切分頁共用）：畫面狀態可能已舊，先重抓確認本機草稿也沒字，
// 真正的「仍空白才刪」交給資料庫端在鎖內判斷——旅伴可能剛好寫進這份，不可誤刪對方內容。
// 失敗只記錄：最壞情況是留下一張空卡，使用者仍可手動刪。回傳是否真的刪了。
async function discardIfStillBlank(tripId: string, listId: string): Promise<boolean> {
  try {
    const [ls, its] = await Promise.all([listChecklists(tripId), listAllChecklistItems(tripId)])
    const list = ls.find((l) => l.id === listId)
    if (!list) return true
    if (!isBlank(list, its.filter((i) => i.checklist_id === listId))) return false
    return await deleteChecklistIfBlank(listId)
  } catch (e) {
    console.warn('[checklists] 離開時清理空白清單失敗', e)
    return false
  }
}

// 標題與內容都空白 → 視為使用者沒真的寫什麼
function isBlank(list: Checklist, listItems: ChecklistItem[]): boolean {
  if (list.title.trim()) return false
  // 寫入失敗時資料層會退回空字，但本機草稿還有使用者打的字——不可當空殼刪掉
  if (getDraft(`cl-title:${list.id}`)?.trim()) return false
  return listItems.every((i) => !i.text.trim() && !getDraft(`cl-item:${i.id}`)?.trim())
}

// 卡片大概多高（不必準，只用來決定放哪一欄）
function roughHeight(items: ChecklistItem[]): number {
  const rows = items.filter((i) => i.kind === 'item').length
  return 95 + Math.min(PREVIEW_LIMIT, rows) * 40 + (items.length - rows) * 25
}

// 兩欄各自往下排：下一張放到目前較短的那欄，才不會一邊空一大塊。
// 不用 CSS multi-column：它是填滿左欄才換右欄，卡片少時會全部疊在左邊
function CardGrid({
  lists,
  itemsByList,
  onOpen,
  onToggle,
  onMore,
}: {
  lists: Checklist[]
  itemsByList: Map<string, ChecklistItem[]>
  onOpen: (id: string, itemId?: string) => void
  onToggle?: (item: ChecklistItem) => void // 離線唯讀時不給
  onMore?: (id: string) => void
}) {
  const cols: Checklist[][] = [[], []]
  const tall = [0, 0]
  for (const l of lists) {
    const n = tall[1] < tall[0] ? 1 : 0
    cols[n].push(l)
    tall[n] += roughHeight(itemsByList.get(l.id) ?? [])
  }
  return (
    <div className="flex items-start gap-[11px]">
      {cols.map((col, i) => (
        <div key={i} data-col className="flex min-w-0 flex-1 flex-col gap-[11px]">
          {col.map((l) => (
            <ChecklistCard
              key={l.id}
              list={l}
              items={itemsByList.get(l.id) ?? []}
              onOpen={(itemId) => onOpen(l.id, itemId)}
              onToggle={onToggle}
              onMore={onMore && (() => onMore(l.id))}
            />
          ))}
        </div>
      ))}
    </div>
  )
}
