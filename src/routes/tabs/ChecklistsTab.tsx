import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useParams } from 'react-router-dom'
import { useAuth } from '../../lib/auth'
import { useTripRealtime } from '../../lib/tripRealtime'
import {
  copyChecklist,
  createChecklist,
  listAllChecklistItems,
  listChecklists,
  removeChecklist,
} from '../../lib/checklists'
import { logActivity } from '../../lib/activity'
import { errMessage } from '../../lib/errMessage'
import type { Checklist, ChecklistItem } from '../../lib/types'
import Icon from '../../components/Icon'
import Avatar from '../../components/Avatar'
import Sheet from '../../components/ui/Sheet'
import Button from '../../components/ui/Button'
import { inputClassName } from '../../components/ui/Field'
import ChecklistDetail from '../../components/checklists/ChecklistDetail'
import CopyToTripSheet from '../../components/checklists/CopyToTripSheet'

// 清單分頁（行李清單的後繼）：可建多張清單（行李、伴手禮、必完成…），兩人共同編輯。
// 通知策略：建立/刪除清單即時記一筆；內容編輯在「離開該清單」時彙總記一筆；
// 勾選一律不記（高頻會洗版，靠 Realtime 同步即可）。
export default function ChecklistsTab() {
  const { tripId = '' } = useParams()
  const { user } = useAuth()
  const meId = user?.id ?? ''
  const { members, ticks } = useTripRealtime()

  const [lists, setLists] = useState<Checklist[]>([])
  const [items, setItems] = useState<ChecklistItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [newOpen, setNewOpen] = useState(false)
  const [copyTarget, setCopyTarget] = useState<Checklist | null>(null)

  const me = members.find((m) => m.user_id === meId)
  const partner = members.find((m) => m.user_id !== meId)

  async function loadAll(silent = false) {
    if (!silent) setLoading(true)
    try {
      const [ls, its] = await Promise.all([listChecklists(tripId), listAllChecklistItems(tripId)])
      setLists(ls)
      setItems(its)
      setError(null)
    } catch (e) {
      if (!silent) setError(errMessage(e))
      else console.warn('[checklists] 即時刷新失敗', e)
    } finally {
      if (!silent) setLoading(false)
    }
  }

  useEffect(() => {
    void loadAll()
  }, [tripId])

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

  function flushEditActivity(list: Checklist) {
    const n = editCountRef.current
    editCountRef.current = 0
    if (n > 0) {
      logActivity(tripId, meId, 'checklist_edit', `編輯了清單「${list.title}」（${n} 項變動）`)
    }
  }

  async function handleCreate(title: string) {
    const created = await createChecklist(tripId, title, meId)
    setLists((ls) => [...ls, created])
    logActivity(tripId, meId, 'checklist_add', `建立了清單「${title}」`)
    setOpenId(created.id)
  }

  async function handleRemoveList(list: Checklist) {
    if (!window.confirm(`刪除清單「${list.title}」？裡面的項目會一併刪除，無法復原。`)) return
    const prevLists = lists
    const prevItems = items
    editCountRef.current = 0 // 整張刪掉了，內容編輯不必再通知
    setOpenId(null)
    setLists((ls) => ls.filter((l) => l.id !== list.id))
    setItems((its) => its.filter((i) => i.checklist_id !== list.id))
    try {
      await removeChecklist(list.id)
      logActivity(tripId, meId, 'checklist_remove', `刪除了清單「${list.title}」`)
    } catch (e) {
      setLists(prevLists)
      setItems(prevItems)
      setError(errMessage(e))
    }
  }

  async function handleCopy(list: Checklist, targetTripId: string) {
    const listItems = itemsByList.get(list.id) ?? []
    const created = await copyChecklist(list, listItems, targetTripId, meId)
    if (targetTripId === tripId) {
      await loadAll(true)
      logActivity(tripId, meId, 'checklist_add', `複製了清單「${created.title}」`)
    }
  }

  if (loading) {
    return <div className="flex h-full items-center justify-center text-ink-3">載入中…</div>
  }

  // 清單內頁（頁內切換，不另開路由：返回時不會離開分頁、捲動位置也單純）
  if (openList) {
    return (
      <div className="flex h-full flex-col lg:relative lg:mx-auto lg:w-full lg:max-w-[720px]">
        <ChecklistDetail
          list={openList}
          items={itemsByList.get(openList.id) ?? []}
          onBack={() => {
            flushEditActivity(openList)
            setOpenId(null)
          }}
          onItemsChange={(updater) =>
            setItems((prev) => {
              const mine = updater(prev.filter((i) => i.checklist_id === openList.id))
              return [...prev.filter((i) => i.checklist_id !== openList.id), ...mine]
            })
          }
          onListRenamed={(title) =>
            setLists((ls) => ls.map((l) => (l.id === openList.id ? { ...l, title } : l)))
          }
          onRemoveList={() => void handleRemoveList(openList)}
          onCopy={() => void handleCopy(openList, tripId).catch((e) => setError(errMessage(e)))}
          onCopyToTrip={() => setCopyTarget(openList)}
          onEdited={() => {
            editCountRef.current += 1
          }}
        />
        {copyTarget && (
          <CopyToTripSheet
            currentTripId={tripId}
            listTitle={copyTarget.title}
            onCopy={(target) => handleCopy(copyTarget, target)}
            onClose={() => setCopyTarget(null)}
          />
        )}
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col lg:relative lg:mx-auto lg:w-full lg:max-w-[720px]">
      {/* appbar：標題 + 兩人頭像（清單一律共同編輯，不分你我） */}
      <div className="flex flex-none items-center justify-between px-4 pb-[10px] pt-3">
        <h1 className="text-[26px] font-bold tracking-[-0.02em]">清單</h1>
        <div className="flex">
          <Avatar
            name={me?.profile?.display_name}
            avatarUrl={me?.profile?.avatar_url}
            size={32}
            ring
            online
          />
          {partner && (
            <Avatar
              name={partner.profile?.display_name}
              avatarUrl={partner.profile?.avatar_url}
              partner
              size={32}
              ring
              online
              className="-ml-[9px]"
            />
          )}
        </div>
      </div>

      {error && (
        <div className="flex-none px-4 pb-2 text-center text-[13px] text-danger">{error}</div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-[110px] pt-[2px]">
        {lists.length === 0 ? (
          <div className="px-5 py-12 text-center text-[14px] leading-[1.7] text-ink-3">
            還沒有清單。
            <br />
            按右下角「＋」建立行李、伴手禮
            <br />
            或任何你們要一起完成的清單。
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {lists.map((l) => {
              const its = itemsByList.get(l.id) ?? []
              const total = its.filter((i) => i.kind === 'item').length
              const done = its.filter((i) => i.kind === 'item' && i.is_checked).length
              const pct = total === 0 ? 0 : Math.round((done / total) * 100)
              return (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => setOpenId(l.id)}
                  className="w-full rounded-lg bg-surface px-4 py-[14px] text-left shadow-1 active:scale-[0.99]"
                >
                  <div className="mb-[9px] flex items-center gap-2">
                    <span className="flex h-8 w-8 flex-none items-center justify-center rounded-[11px] bg-primary-soft text-primary-deep">
                      <Icon name="checklist" size={17} />
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[16px] font-bold">{l.title}</span>
                    <span className="num flex-none whitespace-nowrap text-[14px] font-extrabold text-primary-deep">
                      {total === 0 ? '空清單' : `${done}/${total}`}
                    </span>
                  </div>
                  <div className="h-[7px] overflow-hidden rounded-full bg-line">
                    <div
                      className="h-full rounded-full transition-[width] duration-[400ms]"
                      style={{
                        width: `${pct}%`,
                        background: 'linear-gradient(90deg, var(--primary), #9b8cf6)',
                      }}
                    />
                  </div>
                </button>
              )
            })}
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={() => setNewOpen(true)}
        aria-label="新增清單"
        className="absolute bottom-6 right-5 z-20 flex h-14 w-14 items-center justify-center rounded-full bg-primary text-white shadow-3 active:scale-95"
      >
        <Icon name="plus" size={26} />
      </button>

      {newOpen && <NewListSheet onCreate={handleCreate} onClose={() => setNewOpen(false)} />}
    </div>
  )
}

// 新增清單：只問標題（分類改用清單內的小標題列，不必在這裡先想好結構）
function NewListSheet({
  onCreate,
  onClose,
}: {
  onCreate: (title: string) => Promise<void>
  onClose: () => void
}) {
  const [title, setTitle] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const trimmed = title.trim()
    if (!trimmed || saving) return
    setSaving(true)
    setError(null)
    try {
      await onCreate(trimmed)
      onClose()
    } catch (err) {
      setError(errMessage(err))
      setSaving(false)
    }
  }

  return (
    <Sheet onClose={onClose} className="pb-[34px]">
      <div className="flex flex-none items-center justify-between px-[22px] pt-[6px]">
        <h2 className="text-xl font-bold">新增清單</h2>
        <button type="button" onClick={onClose} aria-label="關閉" className="text-ink-2">
          <Icon name="x" size={20} />
        </button>
      </div>
      <form className="min-h-0 overflow-y-auto px-[22px] pt-4" onSubmit={handleSubmit}>
        <input
          className={inputClassName}
          placeholder="例如：宥宥的行李、伴手禮、出發前必辦"
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <div className="mb-3 mt-2 flex flex-wrap gap-2">
          {['行李', '伴手禮', '必完成'].map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setTitle(s)}
              className="rounded-full bg-surface-2 px-3 py-[6px] text-[13px] font-bold text-ink-2 active:bg-line"
            >
              {s}
            </button>
          ))}
        </div>
        {error && <p className="mb-3 text-[13px] text-danger">{error}</p>}
        <Button type="submit" block disabled={!title.trim() || saving}>
          <Icon name="plus" size={18} /> {saving ? '建立中…' : '建立清單'}
        </Button>
      </form>
    </Sheet>
  )
}
