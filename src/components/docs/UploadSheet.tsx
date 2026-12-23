import { useRef, useState } from 'react'
import type { Document, DocumentCategory } from '../../lib/types'
import { createNote, uploadDocument } from '../../lib/documents'
import { tryCacheDocument } from '../../lib/documentView'
import { errMessage } from '../../lib/errMessage'
import Icon from '../Icon'
import Sheet, { confirmDiscard } from '../ui/Sheet'
import Field, { inputClassName } from '../ui/Field'
import Button from '../ui/Button'
import { DOC_TABS } from './docMeta'

interface UploadSheetProps {
  tripId: string
  defaultCategory: DocumentCategory
  onUploaded: (doc: Document, cached: boolean, cacheFailed?: boolean) => void
  onClose: () => void
  stacked?: boolean // 疊在其他底部頁上（從「連結文件」開啟）
  heading?: string
  defaultMode?: Mode
}

type Mode = 'file' | 'note'

// 新增文件底部頁：上傳檔案（選檔＋分類＋離線下載）或寫 Markdown 備忘錄（功能 6）。
// 連結行程項目/交通改在各自詳情頁管理（多對多）。
export default function UploadSheet({
  tripId,
  defaultCategory,
  onUploaded,
  onClose,
  stacked = false,
  heading = '新增文件',
  defaultMode = 'file',
}: UploadSheetProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [mode, setMode] = useState<Mode>(defaultMode)
  // 一次只收一份：多拖了幾份要明說，不能默默只收第一份（Codex 2026-12-16）
  const [skipped, setSkipped] = useState(0)
  const [file, setFile] = useState<File | null>(null)
  const [title, setTitle] = useState('')
  const [noteContent, setNoteContent] = useState('')
  const [category, setCategory] = useState<DocumentCategory>(defaultCategory)
  const [downloadOffline, setDownloadOffline] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function onDrop(e: React.DragEvent) {
    e.preventDefault()
    const files = e.dataTransfer.files
    if (!files?.length) return
    setFile(files[0])
    setSkipped(files.length - 1)
  }

  async function handleUpload() {
    if (!file) {
      setError('請先選擇檔案')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const doc = await uploadDocument({ trip_id: tripId, category, file })
      // 離線快取失敗不擋上傳（檔案已在雲端）：回報給文件匣告知使用者，可稍後手動下載
      const cached = downloadOffline ? await tryCacheDocument(doc.storage_path) : false
      onUploaded(doc, cached, downloadOffline && !cached)
    } catch (e) {
      setError(errMessage(e))
      setBusy(false)
    }
  }

  async function handleCreateNote() {
    if (!title.trim()) {
      setError('請輸入備忘錄標題')
      return
    }
    setBusy(true)
    setError(null)
    try {
      // 備忘錄內文在 DB，隨列載入即離線可看，不需另存 IndexedDB（cached=false）
      const doc = await createNote({ trip_id: tripId, category, title: title.trim(), content: noteContent })
      onUploaded(doc, false)
    } catch (e) {
      setError(errMessage(e))
      setBusy(false)
    }
  }

  const submitDisabled = busy || (mode === 'file' ? !file : !title.trim())
  const dirty = !!file || !!title.trim() || !!noteContent.trim()

  return (
    <Sheet onClose={onClose} dirty={dirty} stacked={stacked}>
      <div className="flex min-h-0 flex-col px-[22px] pb-[34px] pt-2">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="min-w-0 break-words text-xl font-bold">{heading}</h2>
          <button
            type="button"
            onClick={() => {
              if (confirmDiscard(dirty)) onClose()
            }}
            aria-label="關閉"
            className="-my-[6px] -mr-[10px] flex h-10 w-10 flex-none items-center justify-center rounded-full text-ink-3 active:bg-surface-2"
          >
            <Icon name="x" size={20} />
          </button>
        </div>

        {/* 模式切換：上傳檔案 / 寫備忘錄 */}
        <div className="mb-4 flex gap-2 rounded-md bg-surface-2 p-1">
          <ModeTab active={mode === 'file'} icon="upload" label="上傳檔案" onClick={() => setMode('file')} />
          <ModeTab active={mode === 'note'} icon="note" label="寫備忘錄" onClick={() => setMode('note')} />
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {mode === 'file' ? (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf,image/*"
                className="hidden"
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null)
                  setSkipped(0)
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={onDrop}
                className="mb-4 flex h-[120px] w-full flex-col items-center justify-center gap-2 rounded-lg border-[1.5px] border-dashed border-line-strong bg-surface-2 px-4 text-center text-ink-3 active:scale-[0.99]"
              >
                <Icon name={file ? 'check' : 'upload'} size={28} />
                <span className="break-all text-sm font-semibold">
                  {file ? file.name : '拖曳檔案或點擊選取（PDF / 圖片）'}
                </span>
              </button>
              {skipped > 0 && file && (
                <p role="status" className="-mt-2 mb-4 rounded-md bg-warn-soft px-3 py-2 text-sm leading-[1.5] text-warn-ink">
                  一次只能上傳一份：已選「{file.name}」，另外 {skipped} 份沒有加入，上傳完再新增。
                </p>
              )}
            </>
          ) : (
            <>
              <Field label="標題">
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="例如：退稅流程、訂房備註"
                  className={inputClassName}
                />
              </Field>
              <Field label="內容（Markdown）">
                <textarea
                  value={noteContent}
                  onChange={(e) => setNoteContent(e.target.value)}
                  placeholder={'# 退稅流程\n- 機場 3 樓 G 櫃台\n- **護照**＋登機證\n- [官方說明](https://...)'}
                  rows={9}
                  className="w-full resize-none rounded-lg border border-line bg-surface-2 px-[14px] py-[12px] font-mono text-base leading-[1.6] text-ink outline-none focus:border-primary focus:bg-white"
                />
              </Field>
            </>
          )}

          <Field label="選擇分類">
            <div className="flex flex-wrap gap-2">
              {DOC_TABS.map((t) => {
                const on = category === t.k
                return (
                  <button
                    key={t.k}
                    type="button"
                    onClick={() => setCategory(t.k)}
                    aria-pressed={on}
                    className={`inline-flex items-center gap-[6px] rounded-sm px-[14px] py-[9px] text-sm font-bold transition ${
                      on ? 'bg-primary-soft text-primary-deep ring-1 ring-inset ring-primary-deep' : 'bg-line text-ink-2'
                    }`}
                  >
                    <Icon name={t.ico} size={14} /> {t.label}
                  </button>
                )
              })}
            </div>
          </Field>

          {mode === 'file' && (
            <button
              type="button"
              onClick={() => setDownloadOffline((v) => !v)}
              className="mb-1 flex w-full items-center gap-[10px] py-1 text-left"
            >
              <span
                className="flex h-6 w-6 flex-none items-center justify-center rounded-[6px] border-2 transition-colors"
                style={{
                  background: downloadOffline ? 'var(--primary)' : 'var(--surface)',
                  borderColor: downloadOffline ? 'var(--primary)' : 'var(--line-strong)',
                  color: '#fff',
                }}
              >
                {downloadOffline && <Icon name="check" size={15} />}
              </span>
              <span className="text-base font-semibold">下載供離線使用</span>
            </button>
          )}
        </div>

        {error && (
          <div className="mt-2 rounded-md bg-warn-soft px-3 py-2 text-sm text-warn-ink">
            {error}
          </div>
        )}

        <div className="pt-3">
          <Button
            variant="primary"
            block
            disabled={submitDisabled}
            onClick={mode === 'file' ? handleUpload : handleCreateNote}
          >
            <Icon name={mode === 'file' ? 'upload' : 'check'} size={18} />
            {busy ? '處理中…' : mode === 'file' ? '上傳' : '儲存備忘錄'}
          </Button>
        </div>
      </div>
    </Sheet>
  )
}

function ModeTab({
  active,
  icon,
  label,
  onClick,
}: {
  active: boolean
  icon: 'upload' | 'note'
  label: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex flex-1 items-center justify-center gap-[7px] rounded-md py-[10px] text-base font-bold transition ${
        active ? 'bg-surface text-primary-deep shadow-1' : 'text-ink-3'
      }`}
    >
      <Icon name={icon} size={17} /> {label}
    </button>
  )
}
