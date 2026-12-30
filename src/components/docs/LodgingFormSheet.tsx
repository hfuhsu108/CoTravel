import { useState } from 'react'
import { APIProvider } from '@vis.gl/react-google-maps'
import { createLodging, planLodgingUpdate, updateLodging } from '../../lib/lodgings'
import { uploadDocument, linkDocumentToLodging } from '../../lib/documents'
import { tryCacheDocument } from '../../lib/documentView'
import { logActivity } from '../../lib/activity'
import { addDays, daysBetween, formatDateParen } from '../../lib/date'
import { env } from '../../lib/env'
import { errMessage } from '../../lib/errMessage'
import type { Lodging } from '../../lib/types'
import Sheet, { confirmDiscard, SheetCloseButton } from '../ui/Sheet'
import Field, { inputClassName } from '../ui/Field'
import Button from '../ui/Button'
import { CalendarPanel, PickerTrigger } from '../ui/DateTimePickers'
import Icon from '../Icon'
import PlaceSearch, { type PickedPlace } from '../map/PlaceSearch'
import DocLinkSheet from './DocLinkSheet'

interface LodgingFormSheetProps {
  tripId: string
  meId: string
  lodging?: Lodging | null // 提供＝編輯
  tripStart: string | null // 月曆打開旅程月份、旅程日期塗色
  tripEnd: string | null
  linkedCount?: number // 編輯時：已連結幾份訂房單／文件
  onDelete?: () => Promise<void> // 編輯時：刪除放在表單最下面（卡片上不放垃圾桶）
  onLinksChanged?: () => void
  onClose: () => void
  onSaved: (cacheFailed?: boolean) => void // 附檔離線下載失敗時帶 true
}

// 新增/編輯住宿（比照航班）：搜飯店 → 選入住/退房 → 自動在對應日期頭尾建住宿項目。訂房單選填。
export default function LodgingFormSheet({
  tripId,
  meId,
  lodging = null,
  tripStart,
  tripEnd,
  linkedCount = 0,
  onDelete,
  onLinksChanged,
  onClose,
  onSaved,
}: LodgingFormSheetProps) {
  const isEdit = !!lodging
  const [place, setPlace] = useState<PickedPlace | null>(
    lodging
      ? {
          name: lodging.name,
          lat: lodging.lat,
          lng: lodging.lng,
          google_place_id: lodging.google_place_id,
          photo_url: lodging.photo_url,
        }
      : null,
  )
  const [checkIn, setCheckIn] = useState(lodging?.check_in ?? '')
  // 退房日：沒手動選過就是入住隔天（和航班「抵達日跟著出發日」同一套）
  const [checkOutRaw, setCheckOutRaw] = useState(lodging?.check_out ?? '')
  const [checkOutTouched, setCheckOutTouched] = useState(isEdit)
  const checkOut = checkOutTouched ? checkOutRaw : checkIn ? addDays(checkIn, 1) : ''
  const [notes, setNotes] = useState(lodging?.notes ?? '')
  const [bookingFile, setBookingFile] = useState<File | null>(null)
  const [picking, setPicking] = useState(false)
  const [open, setOpen] = useState<'in' | 'out' | null>(null)
  const [manageOpen, setManageOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // 與開啟時的內容比對：有改過才算未存（點遮罩/Esc/X/切分頁先確認）
  const formSnapshot = JSON.stringify([place?.name ?? '', checkIn, checkOut, notes])
  const [initialSnapshot] = useState(formSnapshot)
  const dirty = !busy && (formSnapshot !== initialSnapshot || bookingFile !== null)

  const nights = checkIn && checkOut ? daysBetween(checkIn, checkOut) : 0
  const canSubmit = !busy && !!place && !!checkIn && !!checkOut && nights >= 1

  async function handleSubmit() {
    if (!place || !checkIn || !checkOut) {
      setError('請選飯店與入住/退房日期')
      return
    }
    if (nights < 1) {
      setError('退房日需晚於入住日')
      return
    }
    setBusy(true)
    setError(null)
    try {
      // 會少掉站點（縮短天數、日期在旅程外）就先講清楚少哪幾站、上面有什麼，取消則什麼都不寫
      const plan = lodging ? await planLodgingUpdate(lodging, { check_in: checkIn, check_out: checkOut }) : null
      if (
        plan &&
        plan.removed.length > 0 &&
        !window.confirm(
          `這次修改會移除行程上 ${plan.removed.length} 個飯店站點，無法復原：\n${plan.removedNotes.join('\n')}\n\n確定儲存？`,
        )
      ) {
        setBusy(false)
        return
      }
      // 有附訂房單 → 先上傳，拿到 doc_id（doc_id 仍存為「主訂房單」）
      let doc_id: string | null = lodging?.doc_id ?? null
      let uploadedDocId: string | null = null
      let uploadedPath: string | null = null
      if (bookingFile) {
        const doc = await uploadDocument({ trip_id: tripId, category: 'lodging', file: bookingFile })
        doc_id = doc.id
        uploadedDocId = doc.id
        uploadedPath = doc.storage_path
      }
      const fields = {
        name: place.name,
        lat: place.lat,
        lng: place.lng,
        google_place_id: place.google_place_id,
        photo_url: place.photo_url,
        check_in: checkIn,
        check_out: checkOut,
        notes: notes.trim() || null,
        doc_id,
      }
      const saved =
        lodging && plan ? await updateLodging(lodging.id, fields, plan) : await createLodging({ trip_id: tripId, ...fields })
      // 新上傳的訂房單一併連到此住宿（多對多），行程的住宿項目即可動態看到
      let cacheFailed = false
      if (uploadedDocId) {
        await linkDocumentToLodging(uploadedDocId, saved.id)
        // 訂房單要能離線出示：與一般上傳一樣下載到這台裝置
        cacheFailed = !(await tryCacheDocument(uploadedPath))
      }
      logActivity(tripId, meId, 'item_add', isEdit ? `更新了住宿「${place.name}」` : `新增住宿「${place.name}」`)
      onSaved(cacheFailed)
      onClose()
    } catch (e) {
      setError(errMessage(e))
      setBusy(false)
    }
  }

  async function handleDelete() {
    if (!onDelete || !lodging) return
    if (!window.confirm(`確定刪除住宿「${lodging.name}」？會移除行程上的住宿項目（訂房單檔保留）。`)) return
    setBusy(true)
    setError(null)
    try {
      await onDelete()
      onClose()
    } catch (e) {
      setError(errMessage(e))
      setBusy(false)
    }
  }

  return (
    <>
      <Sheet onClose={onClose} dirty={dirty} suspended={manageOpen}>
        {/* min-h-0：包裝層也要能收縮，否則長內容把釘底按鈕擠出畫面（見 gotcha-sheet-flex-scroll） */}
        <div className="flex min-h-0 flex-col px-[22px] pb-[30px] pt-2">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-xl font-bold">{isEdit ? '編輯住宿' : '新增住宿'}</h2>
            <SheetCloseButton onClick={() => confirmDiscard(dirty) && onClose()} />
          </div>

          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden">
            <Field label="飯店">
              <button
                type="button"
                onClick={() => setPicking(true)}
                className="flex w-full min-w-0 items-center gap-2 rounded-lg border border-line-strong bg-surface-2 px-[14px] py-[12px] text-left text-base outline-none active:scale-[0.99]"
              >
                <Icon name="bed" size={16} className="flex-none text-primary" />
                <span className={`min-w-0 flex-1 truncate ${place ? 'font-semibold text-ink' : 'text-ink-3'}`}>
                  {place ? place.name : '搜尋飯店'}
                </span>
                <Icon name="search" size={15} className="flex-none text-ink-3" />
              </button>
            </Field>

            {/* 和航班同一套：兩個日期鈕並排，月曆在下方展開 */}
            <div className="mb-[15px] flex min-w-0 flex-col gap-[7px]">
              <div className="grid min-w-0 grid-cols-2 gap-2">
                <div className="min-w-0">
                  <div className="mb-[7px] text-sm font-bold text-ink-2">入住日</div>
                  <PickerTrigger
                    icon="calendar"
                    text={checkIn ? formatDateParen(checkIn) : ''}
                    placeholder="選日期"
                    open={open === 'in'}
                    onClick={() => setOpen((o) => (o === 'in' ? null : 'in'))}
                    ariaLabel="入住日"
                  />
                </div>
                <div className="min-w-0">
                  <div className="mb-[7px] text-sm font-bold text-ink-2">退房日</div>
                  <PickerTrigger
                    icon="calendar"
                    text={checkOut ? formatDateParen(checkOut) : ''}
                    placeholder="選日期"
                    open={open === 'out'}
                    onClick={() => setOpen((o) => (o === 'out' ? null : 'out'))}
                    ariaLabel="退房日"
                    invalid={!!checkIn && !!checkOut && nights < 1}
                  />
                </div>
              </div>
              {open === 'in' && (
                <CalendarPanel
                  value={checkIn}
                  tripStart={tripStart}
                  tripEnd={tripEnd}
                  onPick={(d) => {
                    setCheckIn(d)
                    // 改入住後原退房日已不合理 → 回到「入住隔天」
                    if (checkOutTouched && checkOutRaw <= d) setCheckOutTouched(false)
                    setOpen(null)
                  }}
                />
              )}
              {open === 'out' && (
                <CalendarPanel
                  value={checkOut}
                  openAt={checkIn}
                  rangeFrom={checkIn}
                  tripStart={tripStart}
                  tripEnd={tripEnd}
                  onPick={(d) => {
                    setCheckOutRaw(d)
                    setCheckOutTouched(true)
                    setOpen(null)
                  }}
                />
              )}
            </div>

            {nights > 0 && (
              <div className="mb-[15px] flex items-center gap-[6px] rounded-lg bg-primary-soft px-[14px] py-[10px] text-sm font-bold text-primary-deep">
                <Icon name="bed" size={14} /> 共 <span className="num">{nights}</span> 晚（每天頭尾會自動放入飯店）
              </div>
            )}
            {!!checkIn && !!checkOut && nights < 1 && (
              <div className="mb-[15px] rounded-lg bg-warn-soft px-[14px] py-[10px] text-sm font-bold text-warn-ink">
                退房日需晚於入住日
              </div>
            )}

            <Field label="備註（房型、含早餐…）">
              <input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="例如：雙人房含早"
                className={inputClassName}
              />
            </Field>

            <Field label="訂房單（選填）">
              <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-line-strong bg-surface-2 px-[14px] py-[12px] text-sm text-ink-3 active:scale-[0.99]">
                <Icon name={bookingFile ? 'check' : 'upload'} size={18} />
                <span className="break-all">{bookingFile ? bookingFile.name : '上傳訂房單（PDF / 圖片）'}</span>
                <input
                  type="file"
                  accept="application/pdf,image/*"
                  className="hidden"
                  onChange={(e) => setBookingFile(e.target.files?.[0] ?? null)}
                />
              </label>
            </Field>

            {/* 卡片只留一顆「查看訂房單」：連結多份、取消連結改在這裡管 */}
            {isEdit && lodging && (
              <button
                type="button"
                onClick={() => setManageOpen(true)}
                className="mb-[15px] flex min-h-[44px] w-full items-center gap-2 rounded-md border border-line-strong bg-white px-[14px] text-left text-base font-bold text-ink-2 active:scale-[0.99]"
              >
                <Icon name="link" size={15} className="text-primary" />
                <span className="flex-1">
                  已連結的文件 <span className="num">（{linkedCount}）</span>
                </span>
                <span className="text-sm text-primary-deep">管理</span>
              </button>
            )}

            {isEdit && onDelete && (
              <button
                type="button"
                disabled={busy}
                onClick={handleDelete}
                className="mb-2 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md border border-line text-base font-bold text-danger-ink active:scale-[0.99] disabled:opacity-50"
              >
                <Icon name="trash" size={15} /> 刪除這個住宿
              </button>
            )}
          </div>

          {error && <div className="mt-2 rounded-md bg-warn-soft px-3 py-2 text-sm text-warn-ink">{error}</div>}

          <div className="pt-3">
            <Button variant="primary" block disabled={!canSubmit} onClick={handleSubmit}>
              <Icon name="check" size={18} /> {busy ? '儲存中…' : isEdit ? '儲存住宿' : '建立住宿'}
            </Button>
          </div>
        </div>
      </Sheet>

      {manageOpen && lodging && (
        <DocLinkSheet
          tripId={tripId}
          targetKind="lodging"
          targetId={lodging.id}
          targetName={lodging.name}
          onChanged={() => onLinksChanged?.()}
          onClose={() => setManageOpen(false)}
        />
      )}

      {/* 飯店搜尋（文件分頁無 map context，自帶 APIProvider） */}
      {picking && (
        <APIProvider apiKey={env.googleMapsApiKey} language="zh-TW" region="TW">
          <PlaceSearch
            title="搜尋飯店"
            mode="pick"
            onClose={() => setPicking(false)}
            onPick={(p) => {
              setPlace(p)
              setPicking(false)
            }}
          />
        </APIProvider>
      )}
    </>
  )
}
