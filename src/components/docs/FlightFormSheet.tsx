import { useEffect, useRef, useState, type ReactNode } from 'react'
import { APIProvider } from '@vis.gl/react-google-maps'
import { addItem, listDays, listItems, updateItem } from '../../lib/itinerary'
import { alignAirportsToTicket } from '../../lib/flightPlacement'
import { bookingRefsOf, upsertTransport, type FlightView } from '../../lib/transports'
import { uploadDocument, linkDocumentToTransport } from '../../lib/documents'
import { tryCacheDocument } from '../../lib/documentView'
import { logActivity } from '../../lib/activity'
import { tzForCoords, tzLabel, tzOffsetDiffLabel, spanMinutes, formatDurationZh } from '../../lib/time'
import { addDays, formatDateParen } from '../../lib/date'
import { env } from '../../lib/env'
import { errMessage, rawMessage } from '../../lib/errMessage'
import type { BookingRef, Day, TripMemberWithProfile, TripPerson } from '../../lib/types'
import Sheet, { confirmDiscard, SheetCloseButton } from '../ui/Sheet'
import Field, { inputClassName } from '../ui/Field'
import Button from '../ui/Button'
import { isTime24 } from '../ui/Time24Field'
import { CalendarPanel, ClockPanel, PickerTrigger } from '../ui/DateTimePickers'
import Icon from '../Icon'
import PlaceSearch, { type PickedPlace } from '../map/PlaceSearch'
import { BookingRefsEditor, type RefSuggestion } from './BookingRefs'

interface FlightFormSheetProps {
  tripId: string
  meId: string
  flight?: FlightView | null // 提供＝編輯既有航班（機場固定，只改時間/編號/備註/機票）
  tripStart: string | null // 月曆預設打開旅程第一天、旅程日期塗色
  tripEnd: string | null
  members: TripMemberWithProfile[]
  people: TripPerson[] // 訂位代號標「誰的」（旅伴名額）
  allFlights: FlightView[] // 本趟其他航班已填的代號 → 沿用建議
  onDelete?: () => Promise<void> // 編輯時：刪除放在表單最下面（卡片上不放垃圾桶）
  onClose: () => void
  onSaved: (cacheFailed?: boolean) => void // 通知 DocsTab 重新載入航班；附檔離線下載失敗時帶 true
}

type Open = 'depDate' | 'depTime' | 'arrDate' | 'arrTime' | null

function todayStr(): string {
  const n = new Date()
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`
}

// 抵達日預設＝出發日；兩端時間換算成絕對時刻後若抵達早於出發，就是隔天抵達（紅眼、往東飛）
function autoArriveDate(
  departDate: string,
  departTime: string,
  arriveTime: string,
  departTz: string | null,
  arriveTz: string | null,
): string {
  if (!departDate) return ''
  if (isTime24(departTime) && isTime24(arriveTime) && departTz && arriveTz) {
    const span = spanMinutes(`${departDate}T${departTime}`, departTz, `${departDate}T${arriveTime}`, arriveTz)
    if (span != null && span < 0) return addDays(departDate, 1)
  }
  return departDate
}

function cleanRefs(refs: BookingRef[]): BookingRef[] {
  const seen = new Set<string>()
  const out: BookingRef[] = []
  for (const r of refs) {
    const code = r.code.trim().toUpperCase()
    const key = `${code}|${r.who}`
    if (!code || seen.has(key)) continue
    seen.add(key)
    out.push({ code, who: r.who })
  }
  return out
}

// 新增/編輯航班（功能 5）：搜兩機場 → 自動時區/時差/飛行時數 → 送出時自動建立起訖機場 point
// 並建立 mode='flight' 的交通段；機票檔選填（上傳後連到該航班）。
export default function FlightFormSheet({
  tripId,
  meId,
  flight = null,
  tripStart,
  tripEnd,
  members,
  people,
  allFlights,
  onDelete,
  onClose,
  onSaved,
}: FlightFormSheetProps) {
  const isEdit = !!flight
  const t = flight?.transport ?? null

  const [flightNo, setFlightNo] = useState(t?.flight_no ?? '')
  // 編輯時機場固定（用既有 item 顯示，不重建）；新增時可搜尋
  const [depAirport, setDepAirport] = useState<PickedPlace | null>(
    flight?.fromItem
      ? { name: flight.fromItem.name, lat: flight.fromItem.lat, lng: flight.fromItem.lng, google_place_id: null, photo_url: null }
      : null,
  )
  const [arrAirport, setArrAirport] = useState<PickedPlace | null>(
    flight?.toItem
      ? { name: flight.toItem.name, lat: flight.toItem.lat, lng: flight.toItem.lng, google_place_id: null, photo_url: null }
      : null,
  )
  // 機場時區（編輯用既有 item，新增用座標推）
  const departTz = flight?.fromItem?.timezone ?? tzForCoords(depAirport?.lat, depAirport?.lng)
  const arriveTz = flight?.toItem?.timezone ?? tzForCoords(arrAirport?.lat, arrAirport?.lng)

  const initDepart = t?.depart_local?.slice(0, 16) ?? ''
  const initArrive = t?.arrive_local?.slice(0, 16) ?? ''
  // 新增時出發日預設旅程第一天（使用者要「日曆預設出發日」，不必從今天翻月份）
  const [departDate, setDepartDate] = useState(isEdit ? initDepart.slice(0, 10) : (tripStart ?? ''))
  const [departTime, setDepartTime] = useState(initDepart.slice(11, 16))
  const [arriveTime, setArriveTime] = useState(initArrive.slice(11, 16))
  // 抵達日：沒手動改過就跟著出發日（必要時自動 +1 天）；手動選過後不再自動帶
  const [arriveDateRaw, setArriveDateRaw] = useState(initArrive.slice(0, 10))
  const [arriveTouched, setArriveTouched] = useState(
    () =>
      isEdit &&
      initArrive.slice(0, 10) !==
        autoArriveDate(initDepart.slice(0, 10), initDepart.slice(11, 16), initArrive.slice(11, 16), departTz, arriveTz),
  )
  const autoArrive = autoArriveDate(departDate, departTime, arriveTime, departTz, arriveTz)
  const arriveDate = arriveTouched ? arriveDateRaw : autoArrive
  const autoNextDay = !arriveTouched && !!departDate && arriveDate !== departDate

  const departLocal = departDate && isTime24(departTime) ? `${departDate}T${departTime}` : ''
  const arriveLocal = arriveDate && isTime24(arriveTime) ? `${arriveDate}T${arriveTime}` : ''
  const [departTerminal, setDepartTerminal] = useState(t?.depart_terminal ?? '')
  const [arriveTerminal, setArriveTerminal] = useState(t?.arrive_terminal ?? '')
  const initRefs = t ? bookingRefsOf(t) : []
  const [refs, setRefs] = useState<BookingRef[]>(initRefs)
  const [notes, setNotes] = useState(t?.notes ?? '')
  const [ticketFile, setTicketFile] = useState<File | null>(null)
  const [picking, setPicking] = useState<'dep' | 'arr' | null>(null)
  const [open, setOpen] = useState<Open>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // 與開啟時的內容比對：有改過才算未存（點遮罩/Esc/X/切分頁先確認）
  const formSnapshot = JSON.stringify([
    flightNo, depAirport?.name ?? '', arrAirport?.name ?? '', departDate, departTime,
    arriveDate, arriveTime, departTerminal, arriveTerminal, notes, cleanRefs(refs),
  ])
  const [initialSnapshot] = useState(formSnapshot)
  const dirty = !busy && (formSnapshot !== initialSnapshot || ticketFile !== null)

  const diffLabel =
    departTz && arriveTz ? tzOffsetDiffLabel(departTz, arriveTz, departLocal || undefined) : null
  const rawMin =
    departLocal && arriveLocal && departTz && arriveTz
      ? spanMinutes(departLocal, departTz, arriveLocal, arriveTz)
      : null
  const flightMin = rawMin != null && rawMin >= 0 ? rawMin : null
  // 換算成絕對時間後為負＝物理不可能，擋存檔。
  // 注意不可直接比 arriveLocal < departLocal：跨換日線西向航班（當地抵達時刻早於出發）屬合法。
  const negativeSpan = rawMin != null && rawMin < 0

  const canSubmit =
    !busy && !!depAirport && !!arrAirport && !!departLocal && !!arriveLocal && !!departTz && !!arriveTz && !negativeSpan

  // 沿用建議：本趟其他航班的代號（同一筆訂位的來回、轉機）
  const suggestions: RefSuggestion[] = []
  const seenSug = new Set<string>()
  for (const f of allFlights) {
    if (f.transport.id === t?.id) continue
    for (const r of bookingRefsOf(f.transport)) {
      const key = `${r.code}|${r.who}`
      if (seenSug.has(key)) continue
      seenSug.add(key)
      suggestions.push({ ref: r, from: f.transport.flight_no || '航班' })
    }
  }

  function toggle(which: Exclude<Open, null>) {
    setOpen((o) => (o === which ? null : which))
  }

  // 送出中途失敗（例如機票檔上傳逾時）重試時，複用前次已建立的機場 item，避免行程裡重複建點
  const createdItemsRef = useRef<{ depId: string; arrId: string; depTz: string | null; arrTz: string | null } | null>(
    null,
  )

  // 編輯時：兩端機場目前排在哪一天。整趟旅程改期只移動每日行程、不動票面日期，兩邊會差幾天，
  // 要先讓使用者看到存檔會把機場排回去
  const [placement, setPlacement] = useState<{ days: Day[]; dep: string | null; arr: string | null } | null>(null)
  useEffect(() => {
    if (!t) return
    let active = true
    Promise.all([listDays(tripId), listItems(tripId)])
      .then(([days, items]) => {
        if (!active) return
        const dayOf = (id: string) => items.find((i) => i.id === id)?.day_id ?? null
        setPlacement({ days, dep: dayOf(t.from_item_id), arr: dayOf(t.to_item_id) })
      })
      .catch((e) => console.warn('[FlightForm] 讀取機場目前的日期失敗，不顯示重排說明', e))
    return () => {
      active = false
    }
  }, [t, tripId])

  const placedDate = (dayId: string | null) => placement?.days.find((d) => d.id === dayId)?.date ?? null
  const inTrip = (date: string) => placement?.days.some((d) => d.date === date) ?? false
  const offTicket = [
    { name: depAirport?.name, on: placedDate(placement?.dep ?? null), to: departDate },
    { name: arrAirport?.name, on: placedDate(placement?.arr ?? null), to: arriveDate },
  ].flatMap(({ name, on, to }) => (name && on && to && on !== to && inTrip(to) ? [{ name, on, to }] : []))
  // 在書籤裡的機場：票面日期有改就跟著排進新的那天；沒改的可能是自己移出的，勾了才排回
  const depChanged = departDate !== initDepart.slice(0, 10)
  const arrChanged = arriveDate !== initArrive.slice(0, 10)
  const [putBack, setPutBack] = useState(false)
  const unplaced = placement
    ? [
        { name: depAirport?.name, off: placement.dep === null && !depChanged, to: departDate },
        { name: arrAirport?.name, off: placement.arr === null && !arrChanged, to: arriveDate },
      ].flatMap(({ name, off, to }) => (name && off && inTrip(to) ? [{ name, to }] : []))
    : []

  async function handleSubmit() {
    if (!depAirport || !arrAirport || !departLocal || !arriveLocal) {
      setError('請填出發/抵達機場與時間')
      return
    }
    setBusy(true)
    setError(null)
    try {
      let fromId: string
      let toId: string
      let depTz = departTz
      let arrTz = arriveTz

      if (isEdit && t) {
        // 編輯：機場固定；更新兩端 item 的時間，機場不在票面那天就移過去
        fromId = t.from_item_id
        toId = t.to_item_id
        // 出發機場：起飛＝離開時間；抵達機場：降落＝抵達時間
        await updateItem(fromId, { departure_time: departLocal.slice(11, 16) })
        await updateItem(toId, { scheduled_time: arriveLocal.slice(11, 16) })
        await alignAirportsToTicket(
          tripId,
          { depId: fromId, arrId: toId, depDate: departDate, arrDate: arriveDate },
          { dep: depChanged || putBack, arr: arrChanged || putBack },
        )
      } else if (createdItemsRef.current) {
        // 前次送出已建好機場 item 但後續步驟失敗：複用並同步時間，不重複建點
        fromId = createdItemsRef.current.depId
        toId = createdItemsRef.current.arrId
        depTz = createdItemsRef.current.depTz
        arrTz = createdItemsRef.current.arrTz
        await updateItem(fromId, { departure_time: departLocal.slice(11, 16) })
        await updateItem(toId, { scheduled_time: arriveLocal.slice(11, 16) })
      } else {
        // 新增：依航班當地日期排到對應那天（無對應 → 今天那天 → Day 1 → 無則書籤）
        const days = await listDays(tripId)
        const dayFor = (date: string): string | null =>
          days.find((d) => d.date === date)?.id ?? days.find((d) => d.date === todayStr())?.id ?? days[0]?.id ?? null
        const depDayId = dayFor(departLocal.slice(0, 10))
        const arrDayId = dayFor(arriveLocal.slice(0, 10))
        const depItem = await addItem({
          trip_id: tripId,
          type: 'point',
          status: depDayId ? 'scheduled' : 'bookmark',
          day_id: depDayId,
          name: depAirport.name,
          lat: depAirport.lat,
          lng: depAirport.lng,
          google_place_id: depAirport.google_place_id,
          photo_url: depAirport.photo_url, // 自動帶機場照片（搜尋時已抓）
          place_category: 'airport',
          departure_time: departLocal.slice(11, 16), // 起飛＝離開時間
        })
        const arrItem = await addItem({
          trip_id: tripId,
          type: 'point',
          status: arrDayId ? 'scheduled' : 'bookmark',
          day_id: arrDayId,
          name: arrAirport.name,
          lat: arrAirport.lat,
          lng: arrAirport.lng,
          google_place_id: arrAirport.google_place_id,
          photo_url: arrAirport.photo_url, // 自動帶機場照片
          place_category: 'airport',
          scheduled_time: arriveLocal.slice(11, 16),
        })
        fromId = depItem.id
        toId = arrItem.id
        // 以建立後 item 上實際存的時區為準（addItem 由座標自動推）
        depTz = depItem.timezone ?? departTz
        arrTz = arrItem.timezone ?? arriveTz
        createdItemsRef.current = { depId: fromId, arrId: toId, depTz, arrTz }
      }

      const finalRefs = cleanRefs(refs)
      const transport = await upsertTransport({
        trip_id: tripId,
        from_item_id: fromId,
        to_item_id: toId,
        mode: 'flight',
        flight_no: flightNo.trim() || null,
        depart_local: departLocal,
        depart_tz: depTz,
        arrive_local: arriveLocal,
        arrive_tz: arrTz,
        depart_terminal: departTerminal.trim() || null,
        arrive_terminal: arriveTerminal.trim() || null,
        duration_min: flightMin,
        notes: notes.trim() || null,
        // 沒填也沒原有代號就不送這欄：資料庫欄位（schema.sql 第 12 節）還沒建時，一般航班照樣存得進去
        ...(finalRefs.length > 0 || initRefs.length > 0 ? { booking_refs: finalRefs } : {}),
      })

      // 機票要在落地沒網路時打得開：附檔與一般上傳一樣下載到這台裝置
      let cacheFailed = false
      if (ticketFile) {
        const doc = await uploadDocument({ trip_id: tripId, category: 'flight', file: ticketFile })
        await linkDocumentToTransport(doc.id, transport.id)
        cacheFailed = !(await tryCacheDocument(doc.storage_path))
      }

      const route = `${depAirport.name} → ${arrAirport.name}`
      logActivity(
        tripId,
        meId,
        'transport_set',
        isEdit ? `更新了航班 ${flightNo.trim()}（${route}）`.trim() : `新增航班 ${flightNo.trim()}（${route}）`.trim(),
      )
      onSaved(cacheFailed)
      onClose()
    } catch (e) {
      setError(
        /booking_refs/.test(rawMessage(e))
          ? '資料庫還沒有「訂位代號」欄位：請先在 Supabase 執行 schema.sql 第 12 節，再儲存。'
          : errMessage(e),
      )
      setBusy(false)
    }
  }

  async function handleDelete() {
    if (!onDelete) return
    if (!window.confirm(`確定刪除航班${t?.flight_no ? ` ${t.flight_no}` : ''}？（起訖機場地點會保留）`)) return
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
      <Sheet onClose={onClose} dirty={dirty}>
        {/* min-h-0：包裝層自己也是 dialog 的 flex 子項，不加就被長內容撐開、把釘底按鈕擠出畫面
            （max-h-full 對 auto 高度父層無效，見 gotcha-sheet-flex-scroll） */}
        <div className="flex min-h-0 flex-col px-[22px] pb-[30px] pt-2">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-xl font-bold">{isEdit ? '編輯航班' : '新增航班'}</h2>
            <SheetCloseButton onClick={() => confirmDiscard(dirty) && onClose()} />
          </div>

          {/* overflow-x-hidden：任何子項算錯寬度時也不讓整張表單左右晃（原本右側被切掉） */}
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden">
            {offTicket.length > 0 && (
              <div className="mb-4 rounded-md bg-warn-soft px-3 py-2 text-sm leading-[1.6] text-warn-ink">
                {offTicket.map((o) => (
                  <div key={`${o.name}-${o.to}`}>
                    行程把{o.name}排在 {formatDateParen(o.on)}，按儲存會移到 {formatDateParen(o.to)}
                  </div>
                ))}
                票也改期了的話，請先改下面的日期。
              </div>
            )}
            {unplaced.length > 0 && (
              <label className="mb-4 flex min-h-[44px] cursor-pointer items-center gap-3 rounded-md bg-warn-soft px-3 py-2 text-sm leading-[1.6] text-warn-ink">
                <input
                  type="checkbox"
                  checked={putBack}
                  onChange={(e) => setPutBack(e.target.checked)}
                  className="h-5 w-5 flex-none accent-[var(--primary)]"
                />
                <span className="min-w-0 flex-1">
                  {unplaced.map((o) => o.name).join('、')}沒排進行程。儲存時排回{' '}
                  {[...new Set(unplaced.map((o) => formatDateParen(o.to)))].join('、')}
                </span>
              </label>
            )}
            <Field label="航班編號">
              <input
                value={flightNo}
                onChange={(e) => setFlightNo(e.target.value.toUpperCase())}
                placeholder="例如：BR198"
                className={`${inputClassName} num`}
              />
            </Field>

            {/* 機場名常很長：窄螢幕上下排，並排時各只剩約 150px 會被截斷 */}
            <div className="flex flex-col min-[390px]:flex-row min-[390px]:gap-3">
              <div className="min-w-0 flex-1">
                <Field label="出發機場">
                  <AirportField airport={depAirport} disabled={isEdit} onPick={() => setPicking('dep')} />
                </Field>
              </div>
              <div className="min-w-0 flex-1">
                <Field label="抵達機場">
                  <AirportField airport={arrAirport} disabled={isEdit} onPick={() => setPicking('arr')} />
                </Field>
              </div>
            </div>

            {/* 出發：日期＋時間同一列，月曆／錶盤在列下方展開 */}
            <EndBlock
              title="出發（當地時間）"
              tzText={departTz ? tzLabel(departTz, departLocal || undefined) : null}
              date={departDate}
              time={departTime}
              openDate={open === 'depDate'}
              openTime={open === 'depTime'}
              onToggleDate={() => toggle('depDate')}
              onToggleTime={() => toggle('depTime')}
              calendar={
                <CalendarPanel
                  value={departDate}
                  tripStart={tripStart}
                  tripEnd={tripEnd}
                  onPick={(d) => {
                    setDepartDate(d)
                    setOpen(null)
                  }}
                />
              }
              clock={<ClockPanel value={departTime} onChange={setDepartTime} onDone={() => setOpen(null)} />}
              terminal={departTerminal}
              onTerminal={setDepartTerminal}
              terminalPlaceholder="如 T1"
              who="出發"
            />

            <EndBlock
              title="抵達（當地時間）"
              tzText={arriveTz ? tzLabel(arriveTz, arriveLocal || undefined) : null}
              date={arriveDate}
              time={arriveTime}
              openDate={open === 'arrDate'}
              openTime={open === 'arrTime'}
              onToggleDate={() => toggle('arrDate')}
              onToggleTime={() => toggle('arrTime')}
              calendar={
                <CalendarPanel
                  value={arriveDate}
                  openAt={departDate}
                  tripStart={tripStart}
                  tripEnd={tripEnd}
                  onPick={(d) => {
                    setArriveDateRaw(d)
                    setArriveTouched(true)
                    setOpen(null)
                  }}
                />
              }
              clock={<ClockPanel value={arriveTime} onChange={setArriveTime} onDone={() => setOpen(null)} />}
              terminal={arriveTerminal}
              onTerminal={setArriveTerminal}
              terminalPlaceholder="如 T2"
              who="抵達"
              hint={autoNextDay ? '依兩地時差換算是隔天抵達，日期已自動改好' : null}
            />

            {(flightMin != null || diffLabel) && (
              <div className="mb-[15px] flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-primary-soft px-[14px] py-[11px] text-sm font-bold text-primary-deep">
                {flightMin != null && (
                  <span className="flex items-center gap-[6px]">
                    <Icon name="clock" size={14} /> 飛行 {formatDurationZh(flightMin)}
                  </span>
                )}
                {diffLabel && <span>時差 {diffLabel}</span>}
              </div>
            )}

            {negativeSpan && (
              <div className="mb-[15px] rounded-lg bg-warn-soft px-[14px] py-[11px] text-sm font-bold text-warn-ink">
                抵達時間早於出發時間（已按兩地時區換算），請確認日期與時間
              </div>
            )}

            <div className="mb-[15px] flex flex-col gap-[7px]">
              <div className="text-sm font-bold text-ink-2">訂位代號（選填，線上報到用）</div>
              <BookingRefsEditor
                value={refs}
                onChange={setRefs}
                people={people}
                members={members}
                meId={meId}
                suggestions={suggestions}
              />
            </div>

            <Field label="備註（登機門、座位…）">
              <input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="例如：Gate 12、35K"
                className={inputClassName}
              />
            </Field>

            <Field label="機票檔（選填）">
              <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-line-strong bg-surface-2 px-[14px] py-[12px] text-sm text-ink-3 active:scale-[0.99]">
                <Icon name={ticketFile ? 'check' : 'upload'} size={18} />
                <span className="break-all">{ticketFile ? ticketFile.name : '上傳機票（PDF / 圖片）'}</span>
                <input
                  type="file"
                  accept="application/pdf,image/*"
                  className="hidden"
                  onChange={(e) => setTicketFile(e.target.files?.[0] ?? null)}
                />
              </label>
            </Field>

            {isEdit && onDelete && (
              <button
                type="button"
                disabled={busy}
                onClick={handleDelete}
                className="mb-2 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md border border-line text-base font-bold text-danger-ink active:scale-[0.99] disabled:opacity-50"
              >
                <Icon name="trash" size={15} /> 刪除這個航班
              </button>
            )}
          </div>

          {error && <div className="mt-2 rounded-md bg-warn-soft px-3 py-2 text-sm text-warn-ink">{error}</div>}

          <div className="pt-3">
            <Button variant="primary" block disabled={!canSubmit} onClick={handleSubmit}>
              <Icon name="check" size={18} /> {busy ? '儲存中…' : isEdit ? '儲存航班' : '建立航班'}
            </Button>
          </div>
        </div>
      </Sheet>

      {/* 機場搜尋（需 Google Maps APIProvider；文件分頁無 map context，故自帶一個） */}
      {picking && (
        <APIProvider apiKey={env.googleMapsApiKey} language="zh-TW" region="TW">
          <PlaceSearch
            title={picking === 'dep' ? '搜尋出發機場' : '搜尋抵達機場'}
            mode="pick"
            onClose={() => setPicking(null)}
            onPick={(place) => {
              if (picking === 'dep') setDepAirport(place)
              else setArrAirport(place)
              // 機場換了，前次失敗留下的 item 不可再複用
              createdItemsRef.current = null
              setPicking(null)
            }}
          />
        </APIProvider>
      )}
    </>
  )
}

function EndBlock({
  title,
  tzText,
  date,
  time,
  openDate,
  openTime,
  onToggleDate,
  onToggleTime,
  calendar,
  clock,
  terminal,
  onTerminal,
  terminalPlaceholder,
  who,
  hint,
}: {
  title: string
  tzText: string | null
  date: string
  time: string
  openDate: boolean
  openTime: boolean
  onToggleDate: () => void
  onToggleTime: () => void
  calendar: ReactNode
  clock: ReactNode
  terminal: string
  onTerminal: (v: string) => void
  terminalPlaceholder: string
  who: string
  hint?: string | null
}) {
  return (
    <div className="mb-[15px] flex min-w-0 flex-col gap-[7px]">
      <div className="text-sm font-bold text-ink-2">{title}</div>
      <div className="grid min-w-0 grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] gap-2">
        <PickerTrigger
          icon="calendar"
          text={date ? formatDateParen(date) : ''}
          placeholder="選日期"
          open={openDate}
          onClick={onToggleDate}
          ariaLabel={`${who}日期`}
        />
        <PickerTrigger
          icon="clock"
          text={isTime24(time) ? time : ''}
          placeholder="選時間"
          open={openTime}
          onClick={onToggleTime}
          ariaLabel={`${who}時間`}
        />
      </div>
      {openDate && calendar}
      {openTime && clock}
      {hint && <p className="text-sm font-semibold text-primary-deep">{hint}</p>}
      <div className="flex min-w-0 items-center gap-2">
        <input
          value={terminal}
          onChange={(e) => onTerminal(e.target.value)}
          placeholder={`航廈（選填）${terminalPlaceholder}`}
          aria-label={`${who}航廈（選填）`}
          className={`${inputClassName} min-w-0 py-[11px]`}
        />
      </div>
      {tzText && <p className="text-xs text-ink-3">{tzText}</p>}
    </div>
  )
}

function AirportField({ airport, disabled, onPick }: { airport: PickedPlace | null; disabled: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onPick}
      className="flex w-full min-w-0 items-center gap-2 rounded-lg border border-line-strong bg-surface-2 px-[14px] py-[12px] text-left text-base outline-none active:scale-[0.99] disabled:opacity-70 disabled:active:scale-100"
    >
      <Icon name="plane" size={16} className="flex-none text-primary" />
      <span className={`min-w-0 flex-1 truncate ${airport ? 'font-semibold text-ink' : 'text-ink-3'}`}>
        {airport ? airport.name : '搜尋機場'}
      </span>
      {!disabled && <Icon name="search" size={15} className="flex-none text-ink-3" />}
    </button>
  )
}
