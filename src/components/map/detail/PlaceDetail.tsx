import { useEffect, useRef, useState } from 'react'
import type { Day, Document, Item } from '../../../lib/types'
import { displayName, type ItemPatch } from '../../../lib/itinerary'
import { kkdaySearchUrl, klookSearchUrl, openExternal } from '../../../lib/deeplinks'
import { useLivePlaceDetails } from '../../../lib/useLivePlaceDetails'
import { formatDurationZh, tzForCoords, tzOffsetLabel, tzLabel } from '../../../lib/time'
import { formatMin, type EffTime } from '../../../lib/schedule'
import Icon from '../../Icon'
import { isTime24 } from '../../ui/Time24Field'
import { ClockPanel, DurationPanel, PickerTrigger } from '../../ui/DateTimePickers'
import { useSyncedText } from '../../../lib/useSyncedText'
import LinkedDocs from '../../docs/LinkedDocs'
import ReminderSection from '../../ReminderSection'
import { DetailHead, InfoRow, Eyebrow } from './parts'
import MoveRemoveActions from './MoveRemoveActions'
import { CategoryRow, MapButtons, TagsRow } from './rows'
import NotesField from './NotesField'
import DraftNote from './DraftNote'

const STAY_PRESETS = [30, 45, 60, 90, 120, 180]

function toMinutes(v: string): number | null {
  const n = Number.parseInt(v, 10)
  return Number.isFinite(n) ? n : null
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
  onUpdate: (patch: ItemPatch, base?: ItemPatch) => Promise<void>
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

  // 三個時間欄：跟著旅伴的更新走，自己改過的存檔時比對原值（見 useSyncedText）
  const arriveField = useSyncedText(`item:${item.id}:scheduled_time`, item.scheduled_time?.slice(0, 5) ?? '', (v, base) =>
    onUpdate({ scheduled_time: v || null }, { scheduled_time: base || null }),
  )
  const stayField = useSyncedText(`item:${item.id}:stay_minutes`, item.stay_minutes != null ? String(item.stay_minutes) : '', (v, base) =>
    onUpdate({ stay_minutes: toMinutes(v) }, { stay_minutes: toMinutes(base) }),
  )
  const departField = useSyncedText(`item:${item.id}:departure_time`, item.departure_time?.slice(0, 5) ?? '', (v, base) =>
    onUpdate({ departure_time: v || null }, { departure_time: base || null }),
  )
  const timeFields = [
    { label: '抵達', saved: item.scheduled_time?.slice(0, 5), field: arriveField },
    { label: '停留', saved: item.stay_minutes, field: stayField },
    { label: '離開', saved: item.departure_time?.slice(0, 5), field: departField },
  ]
  const time = arriveField.value
  const stay = stayField.value
  const departure = departField.value
  const [editingAlias, setEditingAlias] = useState(false) // 標題鉛筆行內編輯
  const [aliasDraft, setAliasDraft] = useState('')
  const aliasBaseRef = useRef<string | null | undefined>(undefined) // 開始編輯別名時的原值
  const [busy, setBusy] = useState(false)

  // 時間選單一次只開一個；收起、換欄、離開頁面都存檔，不必一定要按「完成」
  const pickers = { arrive: arriveField, stay: stayField, depart: departField }
  const [picker, setPicker] = useState<keyof typeof pickers | null>(null)
  function openPicker(k: keyof typeof pickers | null) {
    if (picker) pickers[picker].commit(pickers[picker].value)
    setPicker(k === picker ? null : k)
  }
  function clearPicker(k: keyof typeof pickers) {
    pickers[k].commit('')
    setPicker(null)
  }
  const flushRef = useRef<(() => void) | null>(null)
  flushRef.current = picker ? pickers[picker].flush : null
  useEffect(() => () => flushRef.current?.(), [])

  // 草稿提示裡的時長寫成「1 小時 15 分」，不只給一個數字
  const shown = (label: string, v: string | number | null | undefined) =>
    v === null || v === undefined || v === '' ? null : label === '停留' ? formatDurationZh(Number(v)) : String(v)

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

  // 別名行內編輯（功能 2）：存檔時若等於原名或空白 → alias=null（標題回原名）
  async function saveAlias() {
    const next = aliasDraft.trim()
    const finalAlias = !next || next === item.name ? null : next
    setEditingAlias(false)
    if (finalAlias === (item.alias ?? null)) return
    const base = aliasBaseRef.current
    try {
      await onUpdate({ alias: finalAlias }, base === undefined ? undefined : { alias: base })
    } catch {
      // 沒存成（斷線或旅伴剛改過，原因在錯誤浮層）：回到編輯狀態保留打的字；再存一次＝確定用這個
      aliasBaseRef.current = undefined
      setEditingAlias(true)
    }
  }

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
              onBlur={() => void saveAlias()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  // 注音選字的 Enter 不能當成送出；Safari 不支援 isComposing，要靠 keyCode 229 補
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return
                  e.preventDefault()
                  e.currentTarget.blur() // 由 onBlur 存，避免存兩次
                } else if (e.key === 'Escape') {
                  setEditingAlias(false)
                }
              }}
              className="w-full rounded-md border border-line-strong bg-surface-2 px-2 py-1 text-xl font-bold text-ink outline-none focus:border-primary focus:bg-white"
            />
          ) : (
            <span className="inline-flex items-center gap-2">
              {displayName(item)}
              <button
                type="button"
                aria-label="編輯別名"
                onClick={() => {
                  setAliasDraft(displayName(item))
                  aliasBaseRef.current = item.alias ?? null
                  setEditingAlias(true)
                }}
                className="tap flex h-7 w-7 flex-none items-center justify-center rounded-full text-ink-3 active:scale-90"
              >
                <Icon name="edit" size={16} />
              </button>
            </span>
          )
        }
        badge={
          stationLabel ? (
            <span className="inline-flex items-center rounded-sm bg-primary-soft px-[11px] py-[5px] text-sm font-bold text-primary-deep">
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
                <span className="text-sm text-ink-3">原名：{item.name}</span>
              )}
            </span>
          ) : undefined
        }
      />

      <MapButtons item={item} />

      {live?.address && <InfoRow icon="pin" label="地址" value={live.address} />}
      {live?.hoursToday && <InfoRow icon="clock" label="營業" value={live.hoursToday} />}

      <div className="my-4">
        <div className="flex min-h-[24px] items-center justify-between gap-2">
          <Eyebrow>時間</Eyebrow>
          {showTz && itemTz && (
            <span
              title={tzLabel(itemTz, itemDate)}
              className="rounded-sm bg-warn-soft px-[9px] py-[3px] text-xs font-bold text-warn-ink"
            >
              {tzOffsetLabel(itemTz, itemDate)}
            </span>
          )}
        </div>
        {/* 停留的字最長（1 小時 15 分），欄寬多給一些 */}
        <div className="mt-2 grid grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)_minmax(0,1fr)] gap-2">
          {(
            [
              ['arrive', '抵達', time],
              ['stay', '停留', stay ? formatDurationZh(Number(stay)) : ''],
              ['depart', '離開', departure],
            ] as const
          ).map(([k, label, text]) => (
            <div key={k} className="flex min-w-0 flex-col gap-1">
              <span className="text-xs font-semibold text-ink-3">{label}</span>
              <PickerTrigger
                text={text}
                placeholder="未填"
                open={picker === k}
                onClick={() => openPicker(k)}
                ariaLabel={`${label}${k === 'stay' ? '多久' : '時間'}，${text || '未填'}`}
              />
            </div>
          ))}
        </div>
        {(picker === 'arrive' || picker === 'depart') && (
          <ClockPanel
            key={picker}
            value={isTime24(pickers[picker].value) ? pickers[picker].value : ''}
            onChange={pickers[picker].setValue}
            onDone={() => openPicker(null)}
            onClear={pickers[picker].value ? () => clearPicker(picker) : undefined}
          />
        )}
        {picker === 'stay' && (
          <DurationPanel
            value={toMinutes(stay)}
            onChange={(n) => stayField.setValue(String(n))}
            onDone={(picked) => {
              stayField.commit(picked === undefined ? stay : String(picked))
              setPicker(null)
            }}
            onClear={stay ? () => clearPicker('stay') : undefined}
            presets={STAY_PRESETS}
          />
        )}

        {timeFields.map(({ label, saved, field }) => {
          const d = field.unsaved
          return d === null ? null : (
            <DraftNote
              key={label}
              text={
                field.conflict
                  ? `旅伴剛把「${label}」改成 ${shown(label, saved) ?? '未填'}，你填的是 ${shown(label, d) ?? '（清空）'}`
                  : `${label} ${shown(label, d) ?? '（清空）'} 尚未儲存，上次儲存為 ${shown(label, saved) ?? '未填'}`
              }
              // 按鈕寫出要存的值；重試時欄位也換回這個值，免得欄位顯示另一個（甚至無效的）時間
              retryLabel={field.conflict ? `用我的 ${shown(label, d) ?? '（清空）'}` : `重試儲存 ${shown(label, d) ?? '（清空）'}`}
              discardLabel={field.conflict ? `用旅伴的 ${shown(label, saved) ?? '未填'}` : undefined}
              onRetry={() => field.retry(d)}
              onDiscard={field.discard}
            />
          )
        })}
        {timeFields.some(({ field }) => field.unsaved !== null) && (
          <p className="mt-1 text-xs text-ink-3">下方推算與警示仍依上次儲存的時間計算。</p>
        )}

        {derivedParts.length > 0 && (
          <p className="mt-2 text-xs text-ink-3">
            系統推算：{derivedParts.join('、')}（填了會以你填的為準）
          </p>
        )}

        {warnings.length > 0 && (
          <div className="mt-2 flex flex-col gap-1">
            {warnings.map((w) => (
              <p
                key={w}
                className="flex items-start gap-[6px] text-sm font-semibold text-warn-ink"
              >
                <Icon name="clock" size={13} className="mt-[1px] flex-none" /> {w}
              </p>
            ))}
          </div>
        )}
      </div>

      <div className="border-t border-line">
        <CategoryRow item={item} busy={busy} onChange={(c) => void saveIfChanged({ place_category: c })} />
        <TagsRow tags={item.tags} busy={busy} onChange={(tags) => void saveIfChanged({ tags })} />
        <ReminderSection
          row
          targetType="item"
          targetId={item.id}
          targetName={displayName(item)}
          baseTime={item.scheduled_time?.slice(0, 5) ?? null}
          baseTz={itemTz}
          baseDate={itemDate ?? null}
          meId={meId}
        />
        <LinkedDocs row docs={linkedDocs} onManage={onManageDocs} />
      </div>

      <NotesField item={item} onUpdate={onUpdate} placeholder="想記的事，例如：門票記得帶、早點到避開人潮" rows={3} />

      <button
        type="button"
        disabled={busy}
        onClick={() => void onDuplicate()}
        className="mb-[10px] flex w-full items-center justify-center gap-2 rounded-md bg-primary-soft py-[13px] text-base font-bold text-primary-deep active:scale-[0.98] disabled:bg-off disabled:text-off-ink disabled:shadow-none"
      >
        <Icon name="copy" size={17} /> 複製景點
      </button>

      {/* 訂票・活動 deep link（功能 13）：以地點名搜尋，跳轉外部平台（無下單 API） */}
      <div className="mb-[14px]">
        <Eyebrow>訂票・活動</Eyebrow>
        <div className="mt-2 flex gap-2">
          <button
            type="button"
            onClick={() => openExternal(kkdaySearchUrl(displayName(item)))}
            className="flex flex-1 items-center justify-center gap-2 rounded-md bg-primary-soft py-[12px] text-base font-bold text-primary-deep active:scale-[0.98]"
          >
            <Icon name="ticket" size={16} /> KKday
          </button>
          <button
            type="button"
            onClick={() => openExternal(klookSearchUrl(displayName(item)))}
            className="flex flex-1 items-center justify-center gap-2 rounded-md bg-primary-soft py-[12px] text-base font-bold text-primary-deep active:scale-[0.98]"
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
