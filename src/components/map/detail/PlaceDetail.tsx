import { useEffect, useRef, useState } from 'react'
import type { Day, Document, Item } from '../../../lib/types'
import { displayName, type ItemPatch } from '../../../lib/itinerary'
import { googleMapsPlaceUrl, kkdaySearchUrl, klookSearchUrl, openExternal } from '../../../lib/deeplinks'
import { useLivePlaceDetails } from '../../../lib/useLivePlaceDetails'
import { formatDurationZh, tzForCoords, tzOffsetLabel, tzLabel } from '../../../lib/time'
import { formatMin, type EffTime } from '../../../lib/schedule'
import Icon from '../../Icon'
import Time24Field from '../../ui/Time24Field'
import { clearDraft, getDraft, isSaving, saveWithDraft, useDraftsVersion } from '../../../lib/drafts'
import LinkedDocs from '../../docs/LinkedDocs'
import ReminderSection from '../../ReminderSection'
import { DetailHead, InfoRow, Eyebrow } from './parts'
import MoveRemoveActions from './MoveRemoveActions'
import TagEditor from './TagEditor'
import CategoryPicker from './CategoryPicker'
import { categoryOf } from '../../../lib/placeCategory'

type DraftField = 'scheduled_time' | 'stay_minutes' | 'departure_time' | 'notes'
const TIME_FIELDS: DraftField[] = ['scheduled_time', 'stay_minutes', 'departure_time']
const FIELD_LABEL: Record<DraftField, string> = {
  scheduled_time: '抵達',
  stay_minutes: '停留（分）',
  departure_time: '離開',
  notes: '備註',
}

// 自動儲存失敗的欄位提示：留在欄位旁（不像頁頂錯誤 4 秒就消失），並可重試或改回已存值
function DraftNote({
  text,
  onRetry,
  onDiscard,
  retryLabel = '重試',
}: {
  text: string
  onRetry: () => void
  onDiscard: () => void
  retryLabel?: string
}) {
  return (
    <div role="alert" className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-pink-soft px-3 py-2 text-[12.5px] font-bold text-danger-ink">
      <span className="flex items-center gap-[6px]">
        <Icon name="warn" size={13} className="flex-none text-danger" /> {text}
      </span>
      <span className="flex gap-3">
        <button type="button" onClick={onRetry} className="underline underline-offset-2">
          {retryLabel}
        </button>
        <button type="button" onClick={onDiscard} className="text-ink-2 underline underline-offset-2">
          改回已存
        </button>
      </span>
    </div>
  )
}

interface PlaceDetailProps {
  item: Item
  stationLabel: string | null // 例：'Day 2・第 2 站'
  days: Day[]
  tripTz: string | null // 旅程主時區（功能 5）
  effTime: EffTime | null // 有效三時間（功能 4；含推算值）
  warnings: string[] // 時間防呆警告（功能 8）
  linkedDocs: Document[]
  meId: string
  onManageDocs: () => void
  onUpdate: (patch: ItemPatch) => Promise<void>
  onRemove: () => Promise<void>
  onUnschedule: () => Promise<void>
  onDuplicate: () => Promise<void>
  onMoveDay: (dayId: string) => Promise<void>
}

export default function PlaceDetail({
  item,
  stationLabel,
  days,
  tripTz,
  effTime,
  warnings,
  linkedDocs,
  meId,
  onManageDocs,
  onUpdate,
  onRemove,
  onUnschedule,
  onDuplicate,
  onMoveDay,
}: PlaceDetailProps) {
  // 功能 5：地點時區（存的優先，否則由座標推）。與旅程主時區不同 → 造訪時間旁標時區，避免跨國誤判。
  const itemTz = item.timezone ?? tzForCoords(item.lat, item.lng)
  const itemDate = days.find((d) => d.id === item.day_id)?.date
  const showTz = !!itemTz && !!tripTz && itemTz !== tripTz

  const live = useLivePlaceDetails(item.google_place_id, itemDate)

  // 時間與備註的已存值（共編真實值）；輸入框若有本機草稿則先顯示草稿
  const saved: Record<DraftField, string> = {
    scheduled_time: item.scheduled_time?.slice(0, 5) ?? '',
    stay_minutes: item.stay_minutes != null ? String(item.stay_minutes) : '',
    departure_time: item.departure_time?.slice(0, 5) ?? '',
    notes: item.notes ?? '',
  }
  const dk = (f: DraftField) => `item:${item.id}:${f}`
  useDraftsVersion()
  const [time, setTime] = useState(() => getDraft(dk('scheduled_time')) ?? saved.scheduled_time) // 抵達
  const [stay, setStay] = useState(() => getDraft(dk('stay_minutes')) ?? saved.stay_minutes)
  const [departure, setDeparture] = useState(() => getDraft(dk('departure_time')) ?? saved.departure_time)
  const [editingAlias, setEditingAlias] = useState(false) // 標題鉛筆行內編輯
  const [aliasDraft, setAliasDraft] = useState('')
  const [notes, setNotes] = useState(() => getDraft(dk('notes')) ?? saved.notes)
  const [busy, setBusy] = useState(false)

  // 草稿存在且不在傳送中＝這次寫入失敗（或上次離開前沒寫成），要讓使用者看得出來
  const unsavedOf = (f: DraftField) => {
    const d = getDraft(dk(f))
    return d !== null && !isSaving(dk(f)) && d !== saved[f] ? d : null
  }
  const setters: Record<DraftField, (v: string) => void> = {
    scheduled_time: setTime,
    stay_minutes: setStay,
    departure_time: setDeparture,
    notes: setNotes,
  }
  const toPatch: Record<DraftField, (v: string) => ItemPatch> = {
    scheduled_time: (v) => ({ scheduled_time: v || null }),
    stay_minutes: (v) => {
      const n = v.trim() ? Number.parseInt(v, 10) : null
      return { stay_minutes: n != null && Number.isFinite(n) ? n : null }
    },
    departure_time: (v) => ({ departure_time: v || null }),
    notes: (v) => ({ notes: v.trim() || null }),
  }

  async function saveField(f: DraftField, value: string) {
    setBusy(true)
    try {
      await saveWithDraft(dk(f), value, () => onUpdate(toPatch[f](value)))
    } catch {
      // 錯誤浮層由 MapTab 顯示；草稿留在本機，欄位旁顯示「尚未儲存＋重試」
    } finally {
      setBusy(false)
    }
  }

  // 與已存值比較（以寫入後的型別比，避免 '' 與 null、'05' 與 5 被當成有改）
  function changed(f: DraftField, v: string): boolean {
    const next = Object.values(toPatch[f](v))[0] ?? null
    const prev = Object.values(toPatch[f](saved[f]))[0] ?? null
    return next !== prev
  }

  function commitField(f: DraftField, v: string) {
    // 改回已存值但前一筆還在送：仍要補送，否則伺服器最後留下的是那筆
    if (changed(f, v) || isSaving(dk(f))) void saveField(f, v)
    else if (getDraft(dk(f)) !== null) clearDraft(dk(f)) // 改回已存值＝不再有草稿
  }

  function discardField(f: DraftField) {
    clearDraft(dk(f))
    setters[f](saved[f])
  }

  async function saveIfChanged(patch: ItemPatch) {
    setBusy(true)
    try {
      await onUpdate(patch)
    } catch {
      // 失敗已由 MapTab 錯誤浮層顯示；這裡吞掉避免 unhandled rejection
    } finally {
      setBusy(false)
    }
  }

  // 備註靠 onBlur 存檔，但切分頁/關閉造成 unmount 不觸發 blur → cleanup 補存未儲存的備註
  const notesFlushRef = useRef<() => void>(() => {})
  notesFlushRef.current = () => {
    if (changed('notes', notes))
      void saveWithDraft(dk('notes'), notes, () => onUpdate(toPatch.notes(notes))).catch(() => {})
  }
  useEffect(() => () => notesFlushRef.current(), [])

  // 別名行內編輯（功能 2）：存檔時若等於原名或空白 → alias=null（標題回原名）
  function saveAlias() {
    const next = aliasDraft.trim()
    const finalAlias = !next || next === item.name ? null : next
    if (finalAlias !== (item.alias ?? null)) void saveIfChanged({ alias: finalAlias })
    setEditingAlias(false)
  }

  function handleNavigate() {
    if (item.lat == null || item.lng == null) return
    openExternal(googleMapsPlaceUrl(item.lat, item.lng, item.google_place_id))
  }

  const timeInputClass =
    'num rounded-md border border-line-strong bg-surface-2 px-2 py-[6px] text-[14px] text-ink outline-none focus:border-primary focus:bg-white'

  // 系統推算（未手填、但可由相鄰/同站推得的值）提示
  const derivedParts: string[] = []
  if (effTime) {
    if (!time && effTime.arrival != null && !effTime.arrivalManual)
      derivedParts.push(`抵達 ${formatMin(effTime.arrival)}`)
    if (!stay && effTime.stay != null && !effTime.stayManual)
      derivedParts.push(`停留 ${formatDurationZh(effTime.stay)}`)
    if (!departure && effTime.departure != null && !effTime.departureManual)
      derivedParts.push(`離開 ${formatMin(effTime.departure)}`)
  }

  return (
    <>
      <DetailHead
        title={
          editingAlias ? (
            <input
              autoFocus
              value={aliasDraft}
              onChange={(e) => setAliasDraft(e.target.value)}
              onBlur={saveAlias}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  // 注音選字的 Enter 不能當成送出；Safari 不支援 isComposing，要靠 keyCode 229 補
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return
                  e.preventDefault()
                  saveAlias()
                } else if (e.key === 'Escape') {
                  setEditingAlias(false)
                }
              }}
              className="w-full rounded-md border border-line-strong bg-surface-2 px-2 py-1 text-[22px] font-bold text-ink outline-none focus:border-primary focus:bg-white"
            />
          ) : (
            <span className="inline-flex items-center gap-2">
              {displayName(item)}
              <button
                type="button"
                aria-label="編輯別名"
                onClick={() => {
                  setAliasDraft(displayName(item))
                  setEditingAlias(true)
                }}
                className="flex h-7 w-7 flex-none items-center justify-center rounded-full text-ink-3 active:scale-90"
              >
                <Icon name="edit" size={16} />
              </button>
            </span>
          )
        }
        badge={
          stationLabel ? (
            <span className="inline-flex items-center rounded-full bg-primary-soft px-[11px] py-[5px] text-[12.5px] font-bold text-primary-deep">
              {stationLabel}
            </span>
          ) : undefined
        }
        sub={
          live?.rating != null || (item.alias && item.alias.trim()) ? (
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {live?.rating != null && (
                <span className="flex items-center gap-[5px]">
                  <span className="flex text-warn">
                    <Icon name="star" size={15} fill />
                  </span>
                  <b className="num text-ink">{live.rating}</b>
                </span>
              )}
              {item.alias && item.alias.trim() && (
                <span className="text-[12.5px] text-ink-3">原名：{item.name}</span>
              )}
            </span>
          ) : undefined
        }
      />

      <InfoRow icon="pin" label="地址" value={live?.address ?? '—'} />
      <InfoRow icon="clock" label="營業" value={live?.hoursToday ?? '—'} />

      <div className="my-4">
        <Eyebrow>時間</Eyebrow>
        <div className="mt-2 flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-semibold text-ink-3">抵達</span>
            <Time24Field
              value={time}
              disabled={busy}
              onChange={setTime}
              onCommit={(v) => commitField('scheduled_time', v)}
              className={`${timeInputClass} w-[84px] text-center`}
              ariaLabel="抵達時間"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-semibold text-ink-3">停留（分）</span>
            <input
              inputMode="numeric"
              value={stay}
              disabled={busy}
              placeholder="—"
              onChange={(e) => setStay(e.target.value.replace(/[^0-9]/g, ''))}
              onBlur={() => commitField('stay_minutes', stay)}
              className={`${timeInputClass} w-[76px]`}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-semibold text-ink-3">離開</span>
            <Time24Field
              value={departure}
              disabled={busy}
              onChange={setDeparture}
              onCommit={(v) => commitField('departure_time', v)}
              className={`${timeInputClass} w-[84px] text-center`}
              ariaLabel="離開時間"
            />
          </label>
          {showTz && itemTz && (
            <span
              title={tzLabel(itemTz, itemDate)}
              className="mb-1 rounded-full bg-warn-soft px-[9px] py-[3px] text-[11px] font-bold text-warn-ink"
            >
              {tzOffsetLabel(itemTz, itemDate)}
            </span>
          )}
        </div>

        {TIME_FIELDS.map((f) => {
          const d = unsavedOf(f)
          return d === null ? null : (
            <DraftNote
              key={f}
              text={`${FIELD_LABEL[f]} ${d || '（清空）'} 尚未儲存，上次儲存為 ${saved[f] || '未填'}`}
              // 按鈕寫出要存的值；重試時欄位也換回這個值，免得欄位顯示另一個（甚至無效的）時間
              retryLabel={`重試儲存 ${d || '（清空）'}`}
              onRetry={() => {
                setters[f](d)
                void saveField(f, d)
              }}
              onDiscard={() => discardField(f)}
            />
          )
        })}
        {TIME_FIELDS.some((f) => unsavedOf(f) !== null) && (
          <p className="mt-1 text-[12px] text-ink-3">下方推算與警示仍依上次儲存的時間計算。</p>
        )}

        {derivedParts.length > 0 && (
          <p className="mt-2 text-[12px] text-ink-3">
            系統推算：{derivedParts.join('、')}（填了會以你填的為準）
          </p>
        )}

        {warnings.length > 0 && (
          <div className="mt-2 flex flex-col gap-1">
            {warnings.map((w) => (
              <p
                key={w}
                className="flex items-start gap-[6px] text-[12.5px] font-semibold text-warn-ink"
              >
                <Icon name="clock" size={13} className="mt-[1px] flex-none" /> {w}
              </p>
            ))}
          </div>
        )}
      </div>

      <ReminderSection
        targetType="item"
        targetId={item.id}
        targetName={displayName(item)}
        baseTime={item.scheduled_time?.slice(0, 5) ?? null}
        baseTz={itemTz}
        baseDate={itemDate ?? null}
        meId={meId}
      />

      <div className="my-4">
        <Eyebrow>類型</Eyebrow>
        <div className="mt-2">
          <CategoryPicker
            value={categoryOf(item)}
            busy={busy}
            onChange={(c) => void saveIfChanged({ place_category: c })}
          />
        </div>
      </div>

      <div className="my-4">
        <Eyebrow>書籤</Eyebrow>
        <div className="mt-2">
          <TagEditor tags={item.tags} busy={busy} onChange={(tags) => void saveIfChanged({ tags })} />
        </div>
      </div>

      <div className="my-4">
        <Eyebrow>備註</Eyebrow>
        <textarea
          value={notes}
          disabled={busy}
          onChange={(e) => setNotes(e.target.value)}
          onBlur={() => commitField('notes', notes)}
          placeholder="想記的事，例如：門票記得帶、早點到避開人潮"
          rows={3}
          className="mt-2 w-full resize-none rounded-lg border border-line bg-surface-2 px-[15px] py-[13px] text-[14.5px] leading-[1.55] text-ink-2 outline-none focus:border-primary focus:bg-white"
        />
        {unsavedOf('notes') !== null && (
          <DraftNote
            text="備註尚未儲存，畫面上是你打的內容"
            onRetry={() => void saveField('notes', notes)}
            onDiscard={() => discardField('notes')}
          />
        )}
      </div>

      <LinkedDocs docs={linkedDocs} onManage={onManageDocs} />

      <button
        type="button"
        disabled={busy}
        onClick={() => void onDuplicate()}
        className="mb-[10px] flex w-full items-center justify-center gap-2 rounded-md bg-primary-soft py-[13px] text-[15px] font-bold text-primary-deep active:scale-[0.98] disabled:opacity-60"
      >
        <Icon name="copy" size={17} /> 複製景點
      </button>

      <div className="mb-[10px]">
        <button
          type="button"
          onClick={handleNavigate}
          className="flex w-full items-center justify-center gap-2 rounded-md bg-primary py-[14px] text-base font-bold text-white active:scale-[0.98]"
          style={{ boxShadow: '0 6px 16px rgba(122,108,240,.35)' }}
        >
          {/* 只開地點、不帶路線，所以不叫「導航」（使用者 2026-12-16 選定） */}
          <Icon name="pin" size={17} /> 在 Google 地圖開啟
        </button>
      </div>

      {/* 訂票・活動 deep link（功能 13）：以地點名搜尋，跳轉外部平台（無下單 API） */}
      <div className="mb-[14px]">
        <Eyebrow>訂票・活動</Eyebrow>
        <div className="mt-2 flex gap-2">
          <button
            type="button"
            onClick={() => openExternal(kkdaySearchUrl(displayName(item)))}
            className="flex flex-1 items-center justify-center gap-2 rounded-md bg-primary-soft py-[12px] text-[14px] font-bold text-primary-deep active:scale-[0.98]"
          >
            <Icon name="ticket" size={16} /> KKday
          </button>
          <button
            type="button"
            onClick={() => openExternal(klookSearchUrl(displayName(item)))}
            className="flex flex-1 items-center justify-center gap-2 rounded-md bg-primary-soft py-[12px] text-[14px] font-bold text-primary-deep active:scale-[0.98]"
          >
            <Icon name="ticket" size={16} /> Klook
          </button>
        </div>
      </div>

      <MoveRemoveActions
        itemName={item.name}
        days={days}
        currentDayId={item.day_id}
        bookmarked={item.is_bookmarked}
        onMoveDay={onMoveDay}
        onUnschedule={onUnschedule}
        onRemove={onRemove}
      />
    </>
  )
}
