import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { useParams } from 'react-router-dom'
import { useTripRealtime } from '../../../lib/tripRealtime'
import {
  DEFAULT_LIST_COLOR,
  DEFAULT_LIST_ICON,
  createBookmarkList,
  deleteBookmarkList,
  ensureListsExist,
  listBookmarkLists,
  listInUseTags,
  renameBookmarkList,
  normalizeTag,
  tagLabel,
} from '../../../lib/bookmarkLists'
import { errMessage } from '../../../lib/errMessage'
import { useUnsavedGuard } from '../../../lib/unsavedGuard'
import type { BookmarkList } from '../../../lib/types'
import Icon from '../../../components/Icon'

// 設定→書籤：管理書籤 #標籤（介面 2026-12-16 起由「分組」改稱標籤）的名稱：新增、改名、刪除。
// 標籤本體是 items.tags 名稱；改名/刪除由 lib 同步 items 的 tag。
// 圖示與顏色選項已移除（使用者 2026-12-16 裁示）：地圖標記改依地點類型後，它們已沒有作用。
// bookmark_lists 的 icon/color 欄位保留不動，新建時填預設值即可，免改 schema。
export default function ListsPanel() {
  const { tripId = '' } = useParams()
  const { ticks } = useTripRealtime()

  const [lists, setLists] = useState<BookmarkList[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const [editor, setEditor] = useState<'add' | string | null>(null) // 'add' 或 list.id
  const [draftName, setDraftName] = useState('')
  // 名稱與原值不同就算未存：返回設定、切分頁前與旅程設定共用同一個詢問
  const editingList = editor && editor !== 'add' ? lists.find((l) => l.id === editor) : null
  const editorDirty =
    !busy &&
    (editor === 'add' ? draftName.trim() !== '' : !!editingList && draftName !== editingList.name)
  useUnsavedGuard(editorDirty)

  const reload = useCallback(async () => {
    try {
      let rows = await listBookmarkLists(tripId)
      // 自我修復：items 用到但沒有 metadata 列的清單名（ensureListsExist 曾失敗的孤兒）→ 補建後再列
      const inUse = await listInUseTags(tripId)
      const have = new Set(rows.map((l) => l.name))
      const missing = inUse.filter((t) => !have.has(t))
      if (missing.length > 0) {
        await ensureListsExist(tripId, missing)
        rows = await listBookmarkLists(tripId)
      }
      setLists(rows)
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setLoading(false)
    }
  }, [tripId])

  useEffect(() => {
    void reload()
  }, [reload])

  // 清單 metadata 或 items（tag）他處變更 → 重載
  const listsTick = ticks.bookmark_lists
  const itemsTick = ticks.items
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    void reload()
  }, [listsTick, itemsTick, reload])

  function openAdd() {
    setError(null)
    setDraftName('')
    setEditor('add')
  }
  function openEdit(l: BookmarkList) {
    setError(null)
    setDraftName(l.name)
    setEditor(l.id)
  }

  async function run(fn: () => Promise<void>) {
    setBusy(true)
    setError(null)
    try {
      await fn()
      await reload()
      setEditor(null)
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setBusy(false)
    }
  }

  async function saveAdd() {
    const name = normalizeTag(draftName)
    if (!name) return
    if (lists.some((l) => l.name === name)) {
      setError(`已有 ${tagLabel(name)}`)
      return
    }
    await run(async () => {
      await createBookmarkList(tripId, { name, icon: DEFAULT_LIST_ICON, color: DEFAULT_LIST_COLOR })
    })
  }

  async function saveEdit(l: BookmarkList) {
    const name = normalizeTag(draftName)
    if (!name) return
    if (name !== l.name && lists.some((x) => x.id !== l.id && x.name === name)) {
      setError(`已有 ${tagLabel(name)}`)
      return
    }
    if (name === l.name) {
      setEditor(null)
      return
    }
    await run(() => renameBookmarkList(tripId, l.name, name))
  }

  async function doDelete(l: BookmarkList) {
    if (!window.confirm(`刪除 ${tagLabel(l.name)}？會從所有書籤移除這個標籤（地點本身保留）。`)) return
    await run(() => deleteBookmarkList(tripId, l.name))
  }

  return (
    <>
      <p className="mb-3 text-sm text-ink-3">
        #標籤用來整理書籤，一個地點可以有多個，也可以都不加。地圖上的圖示和顏色依地點類型顯示。
      </p>

      {error && (
        <div className="mb-3 rounded-md bg-warn-soft px-3 py-2 text-sm text-warn-ink">{error}</div>
      )}

      {loading ? (
        <div className="py-10 text-center text-sm text-ink-3">載入中…</div>
      ) : (
        <div className="flex flex-col gap-[10px]">
          {lists.map((l) =>
            editor === l.id ? (
              <ListEditorCard
                key={l.id}
                name={draftName}
                setName={setDraftName}
                busy={busy}
                saveLabel="儲存"
                onSave={() => void saveEdit(l)}
                onCancel={() => setEditor(null)}
              />
            ) : (
              <div key={l.id} className="flex items-center gap-3 rounded-lg bg-surface p-[12px] shadow-1">
                <span className="min-w-0 flex-1 truncate text-base font-bold">{tagLabel(l.name)}</span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => openEdit(l)}
                  aria-label={`編輯 ${tagLabel(l.name)}`}
                  className="tap flex h-8 w-8 items-center justify-center text-ink-3 active:scale-90 disabled:opacity-50"
                >
                  <Icon name="edit" size={16} />
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void doDelete(l)}
                  aria-label={`刪除 ${tagLabel(l.name)}`}
                  className="tap flex h-8 w-8 items-center justify-center text-ink-3 active:scale-90 disabled:opacity-50"
                >
                  <Icon name="trash" size={16} />
                </button>
              </div>
            ),
          )}

          {editor === 'add' ? (
            <ListEditorCard
              name={draftName}
              setName={setDraftName}
              busy={busy}
              saveLabel="新增"
              onSave={() => void saveAdd()}
              onCancel={() => setEditor(null)}
            />
          ) : (
            <button
              type="button"
              onClick={openAdd}
              className="flex w-full items-center justify-center gap-2 rounded-md bg-primary-soft py-[14px] font-bold text-primary-deep active:scale-[0.99]"
              style={{ border: '1.5px dashed var(--primary)' }}
            >
              <Icon name="plus" size={18} /> 新增標籤
            </button>
          )}

          {lists.length === 0 && editor !== 'add' && (
            <p className="mt-1 text-center text-sm text-ink-3">
              還沒有標籤。在地圖加入書籤時選/新增 #標籤，或在這裡新增。
            </p>
          )}
        </div>
      )}
    </>
  )
}

// 標籤編輯器（新增 / 編輯共用）：只有名稱
function ListEditorCard({
  name,
  setName,
  busy,
  saveLabel,
  onSave,
  onCancel,
}: {
  name: string
  setName: Dispatch<SetStateAction<string>>
  busy: boolean
  saveLabel: string
  onSave: () => void
  onCancel: () => void
}) {
  return (
    <div className="rounded-lg bg-surface p-[14px] shadow-1">
      <div className="mb-3 flex items-center gap-3">
        <input
          aria-label="標籤名稱"
          autoFocus
          value={name}
          disabled={busy}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              // 注音選字的 Enter 不能當成送出；Safari 不支援 isComposing，要靠 keyCode 229 補
              if (e.nativeEvent.isComposing || e.keyCode === 229) return
              e.preventDefault()
              onSave()
            } else if (e.key === 'Escape') {
              onCancel()
            }
          }}
          placeholder="標籤名稱，例如 #美食、#夜景"
          className="min-w-0 flex-1 rounded-md border border-line-strong bg-surface-2 px-3 py-[8px] text-base text-ink outline-none focus:border-primary focus:bg-white"
        />
      </div>

      <div className="flex gap-2">
        <button
          type="button"
          disabled={busy || !name.trim()}
          onClick={onSave}
          className="flex-1 rounded-md bg-primary px-3 py-[9px] text-sm font-bold text-white active:scale-[0.98] disabled:bg-off disabled:text-off-ink disabled:shadow-none"
        >
          {saveLabel}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onCancel}
          className="rounded-md px-4 py-[9px] text-sm font-bold text-ink-3"
        >
          取消
        </button>
      </div>
    </div>
  )
}
