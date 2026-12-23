import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import type { Reminder, ReminderTargetType, ReminderTemplate } from '../lib/types'
import {
  listRemindersByTarget,
  createReminder,
  deleteReminder,
  templateInfo,
  REMINDER_TEMPLATES,
  OFFSET_OPTIONS,
  type CreateReminderInput,
} from '../lib/reminders'
import { logActivity } from '../lib/activity'
import { errMessage } from '../lib/errMessage'
import { formatLongDurationZh, toInstantUTC } from '../lib/time'
import { formatDateParen } from '../lib/date'
import { useTripRealtime } from '../lib/tripRealtime'
import { DateTime } from 'luxon'
import Icon from './Icon'
import Sheet, { confirmDiscard, SheetCloseButton } from './ui/Sheet'
import { isTime24 } from './ui/Time24Field'
import { CalendarPanel, ClockPanel, DurationPanel, PickerTrigger } from './ui/DateTimePickers'
import { DetailRow, Eyebrow } from './map/detail/parts'

interface ReminderSectionProps {
  targetType: ReminderTargetType
  targetId: string
  targetName: string
  /** 事件的基準時間（ISO local，如 '2026-07-15T12:00'） */
  baseTime: string | null
  /** 事件的 IANA 時區 */
  baseTz: string | null
  /** 事件的日期（'YYYY-MM-DD'，用於組合 scheduled_time） */
  baseDate?: string | null
  /** 當前使用者 ID */
  meId: string
  row?: boolean // 收成一行（地點詳情）
}

function offsetLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} 分鐘前`
  if (minutes < 1440) {
    const h = Math.floor(minutes / 60)
    const m = minutes % 60
    return m === 0 ? `${h} 小時前` : `${h} 小時 ${m} 分前`
  }
  const d = Math.floor(minutes / 1440)
  const rem = minutes % 1440
  if (rem === 0) return `${d} 天前`
  const h = Math.floor(rem / 60)
  return `${d} 天 ${h} 小時前`
}

function formatFireAt(isoUtc: string, tz: string | null): string {
  const zone = tz || 'local'
  const dt = DateTime.fromISO(isoUtc, { zone: 'utc' }).setZone(zone)
  if (!dt.isValid) return isoUtc
  return dt.toFormat('M/d HH:mm')
}

export default function ReminderSection({
  targetType,
  targetId,
  targetName,
  baseTime,
  baseTz,
  baseDate,
  meId,
  row = false,
}: ReminderSectionProps) {
  const { tripId = '' } = useParams()
  const { ticks } = useTripRealtime()
  const [reminders, setReminders] = useState<Reminder[]>([])
  const [sheetOpen, setSheetOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)

  // 讀取中／失敗／成功分開：失敗時說「尚未設定提醒」會讓人以為提醒不見了而重設一份
  const [loadState, setLoadState] = useState<'loading' | 'error' | 'ok'>('loading')
  const [actionError, setActionError] = useState<string | null>(null)
  const refresh = useCallback(async () => {
    try {
      setReminders(await listRemindersByTarget(targetType, targetId))
      setLoadState('ok')
    } catch (e) {
      console.warn('[ReminderSection] 載入提醒失敗', e)
      setLoadState((s) => (s === 'ok' ? s : 'error')) // 已有資料時保留畫面，只在從未成功時報失敗
    }
  }, [targetType, targetId])

  useEffect(() => {
    void refresh()
    // 基準時間變了，資料庫會同時重算提醒：跟著重讀才不會留著舊時刻
  }, [refresh, ticks.reminders, baseTime, baseTz, baseDate])

  async function handleDelete(r: Reminder) {
    setBusy(true)
    setActionError(null)
    try {
      await deleteReminder(r.id)
      logActivity(tripId, meId, 'reminder_remove', `移除了「${r.target_name}」的${templateInfo(r.template).label}`)
      void refresh()
    } catch (e) {
      console.warn('[ReminderSection] 刪除提醒失敗', e)
      setActionError(`提醒沒有刪除：${errMessage(e)}`)
    } finally {
      setBusy(false)
    }
  }

  const pending = reminders.filter((r) => !r.fired)
  const fired = reminders.filter((r) => r.fired)

  // 是否有可設定提醒的基準時間
  const hasBase = !!baseTime && !!baseTz

  const body = (
    <>
      {actionError && (
        <p role="alert" className="mt-2 text-sm font-semibold text-danger-ink">
          {actionError}
        </p>
      )}

      {loadState === 'error' ? (
        <p className="mt-2 flex items-center gap-2 text-sm text-ink-2">
          提醒讀取失敗（已設定的提醒沒有被刪除）
          <button
            type="button"
            onClick={() => void refresh()}
            className="font-bold text-primary-deep underline underline-offset-2"
          >
            重試
          </button>
        </p>
      ) : loadState === 'loading' ? (
        <p className="mt-2 text-sm text-ink-3" role="status">
          正在讀取提醒…
        </p>
      ) : (
        pending.length === 0 &&
        fired.length === 0 && (
          <p className="mt-2 text-sm text-ink-3">
            {hasBase ? '尚未設定提醒' : '設定造訪時間後才能新增提醒'}
          </p>
        )
      )}

      {pending.length > 0 && (
        <div className="mt-2 flex flex-col gap-2">
          {pending.map((r) => {
            const info = templateInfo(r.template)
            return (
              <div
                key={r.id}
                className="flex items-center gap-3 rounded-lg bg-warn-soft/50 px-3 py-[10px]"
              >
                <Icon name={info.icon} size={16} className="flex-none text-warn-ink" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink">
                    {info.label}
                  </p>
                  <p className="text-xs text-ink-3">
                    {r.suspended
                      ? `還沒有時間，先暫停（填上時間後恢復，${offsetLabel(r.offset_minutes)}通知）`
                      : `${formatFireAt(r.fire_at, baseTz)}${
                          r.offset_minutes > 0
                            ? `（${offsetLabel(r.offset_minutes)}）`
                            : '（指定時刻，不會跟著行程改）'
                        }`}
                  </p>
                  {r.message && (
                    <p className="mt-[2px] truncate text-xs text-ink-3">{r.message}</p>
                  )}
                </div>
                {/* 刪除資料用垃圾桶並說清楚哪個時刻不再通知（× 留給關閉與移除標籤） */}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (
                      window.confirm(
                        `刪除「${info.label}」？\n${
                          r.suspended ? '' : `${formatFireAt(r.fire_at, baseTz)} `
                        }將不再通知，兩人都會收不到。`,
                      )
                    )
                      void handleDelete(r)
                  }}
                  className="tap flex h-9 w-9 flex-none items-center justify-center rounded-full text-ink-3 active:scale-90"
                  aria-label={`刪除提醒：${info.label} ${formatFireAt(r.fire_at, baseTz)}`}
                >
                  <Icon name="trash" size={14} />
                </button>
              </div>
            )
          })}
        </div>
      )}

      {fired.length > 0 && (
        <div className="mt-2 flex flex-col gap-1">
          {fired.map((r) => {
            const info = templateInfo(r.template)
            // 沒送達的不可和「已通知」長得一樣，否則會以為手機響過
            const missed = r.delivery_status === 'failed' || r.delivery_status === 'no_device'
            if (missed)
              return (
                <div key={r.id} className="flex items-center gap-3 rounded-lg bg-pink-soft px-3 py-[8px]">
                  <Icon name="warn" size={14} className="flex-none text-danger" />
                  <p className="min-w-0 flex-1 text-sm font-semibold leading-[1.5] text-danger-ink">
                    {info.label} · {formatFireAt(r.fire_at, baseTz)} 沒有送達
                    {r.delivery_status === 'no_device' && '：兩人都沒有開啟提醒的裝置，可到「設定」開啟'}
                  </p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDelete(r)}
                    className="tap flex h-9 w-9 flex-none items-center justify-center rounded-full text-ink-3 active:scale-90"
                    aria-label={`刪除沒有送達的提醒：${info.label} ${formatFireAt(r.fire_at, baseTz)}`}
                  >
                    <Icon name="trash" size={14} />
                  </button>
                </div>
              )
            return (
              <div
                key={r.id}
                className="flex items-center gap-3 rounded-lg px-3 py-[8px] opacity-50"
              >
                <Icon name={info.icon} size={14} className="flex-none text-ink-3" />
                <p className="min-w-0 flex-1 truncate text-sm text-ink-3 line-through">
                  {info.label} · {formatFireAt(r.fire_at, baseTz)}
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDelete(r)}
                  className="tap flex h-8 w-8 flex-none items-center justify-center rounded-full text-ink-3 active:scale-90"
                  aria-label={`刪除已通知過的提醒：${info.label} ${formatFireAt(r.fire_at, baseTz)}`}
                >
                  <Icon name="trash" size={12} />
                </button>
              </div>
            )
          })}
        </div>
      )}

      {hasBase && (
        <button
          type="button"
          disabled={busy}
          onClick={() => setSheetOpen(true)}
          className="mt-2 flex w-full items-center justify-center gap-2 rounded-md bg-primary-soft py-[11px] text-base font-bold text-primary-deep active:scale-[0.98] disabled:bg-off disabled:text-off-ink disabled:shadow-none"
        >
          <Icon name="bell" size={15} /> 新增提醒
        </button>
      )}

    </>
  )
  const sheet = sheetOpen && baseTime && baseTz && (
        <AddReminderSheet
          tripId={tripId}
          targetType={targetType}
          targetId={targetId}
          targetName={targetName}
          baseTime={baseTime}
          baseTz={baseTz}
          baseDate={baseDate ?? null}
          meId={meId}
          onClose={() => setSheetOpen(false)}
          onCreated={() => {
            setSheetOpen(false)
            void refresh()
          }}
        />
  )

  if (row) {
    const missed = fired.some((r) => r.delivery_status === 'failed' || r.delivery_status === 'no_device')
    const none = loadState === 'ok' && reminders.length === 0
    const next = pending.find((r) => !r.suspended)
    const summary =
      loadState === 'error'
        ? '讀取失敗，點開重試'
        : loadState === 'loading'
          ? '讀取中…'
          : missed
            ? '有提醒沒有送達'
            : pending.length > 0
              ? `${pending.length} 則${next ? `・${formatFireAt(next.fire_at, baseTz)}` : ''}`
              : none
                ? hasBase
                  ? '沒有設定'
                  : '填抵達時間後可設定'
                : '都已通知'
    return (
      <>
        <DetailRow
          icon="bell"
          label="提醒"
          summary={summary}
          empty={none}
          alert={missed || loadState === 'error'}
          open={open && !(none && hasBase)}
          // 還沒有提醒時點一下直接新增，不多一層「展開再按新增」
          onToggle={() => (none && hasBase ? setSheetOpen(true) : setOpen((v) => !v))}
        >
          {body}
        </DetailRow>
        {sheet}
      </>
    )
  }

  return (
    <div className="my-4">
      <Eyebrow>提醒</Eyebrow>
      {body}
      {sheet}
    </div>
  )
}

// ---- 新增提醒 Sheet ----

interface AddReminderSheetProps {
  tripId: string
  targetType: ReminderTargetType
  targetId: string
  targetName: string
  baseTime: string
  baseTz: string
  baseDate: string | null
  meId: string
  onClose: () => void
  onCreated: () => void
}

function AddReminderSheet({
  tripId,
  targetType,
  targetId,
  targetName,
  baseTime,
  baseTz,
  baseDate,
  meId,
  onClose,
  onCreated,
}: AddReminderSheetProps) {
  // 組合完整的事件時間 ISO：如果 baseTime 只有 HH:MM，需加上日期
  const fullBaseISO =
    baseTime.includes('T') || baseTime.includes('-')
      ? baseTime
      : baseDate
        ? `${baseDate}T${baseTime}`
        : baseTime
  const baseDt = DateTime.fromISO(fullBaseISO)

  const [template, setTemplate] = useState<ReminderTemplate>('custom')
  // 'offset'＝相對事件時間提前；'absolute'＝直接指定日期時刻（不依事件時間推算）
  const [mode, setMode] = useState<'offset' | 'absolute'>('offset')
  const [offsetMin, setOffsetMin] = useState(60)
  const [customOffset, setCustomOffset] = useState(false) // 是否用自訂提前量（而非固定選項）
  const [customMinutes, setCustomMinutes] = useState(0)
  const [picker, setPicker] = useState<'offset' | 'date' | 'time' | null>(null)
  const togglePicker = (k: 'offset' | 'date' | 'time') => setPicker((p) => (p === k ? null : k))
  // 指定絕對時刻：預設帶入事件當下的日期時間，使用者再調整
  const [absDate, setAbsDate] = useState(baseDt.isValid ? baseDt.toFormat('yyyy-LL-dd') : '')
  const [absTime, setAbsTime] = useState(baseDt.isValid ? baseDt.toFormat('HH:mm') : '')
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  // 整份表單與開啟時比較：只改了指定時刻也算有修改（選好的時間同樣是要保留的內容）
  const formSnapshot = JSON.stringify([
    template, mode, offsetMin, customOffset, customMinutes, absDate, absTime, message.trim(),
  ])
  const [initialSnapshot] = useState(formSnapshot)
  const formDirty = !saving && formSnapshot !== initialSnapshot

  // 選模板時自動切回「提前」模式並套用該模板預設偏移
  function handleTemplateChange(t: ReminderTemplate) {
    setTemplate(t)
    setMode('offset')
    setCustomOffset(false)
    setOffsetMin(templateInfo(t).defaultOffset)
  }

  const effectiveOffset = customOffset ? customMinutes : offsetMin

  const fireAtUTC = toInstantUTC(fullBaseISO, baseTz)

  // 依模式算出最終觸發 UTC：提前→事件時間減偏移；絕對→直接把選的本地時刻轉 UTC
  const fireAtAdjusted =
    mode === 'absolute'
      ? absDate && isTime24(absTime)
        ? toInstantUTC(`${absDate}T${absTime}`, baseTz)
        : null
      : fireAtUTC
        ? DateTime.fromISO(fireAtUTC, { zone: 'utc' }).minus({ minutes: effectiveOffset }).toISO()
        : null

  const fireDisplay = fireAtAdjusted
    ? DateTime.fromISO(fireAtAdjusted, { zone: 'utc' }).setZone(baseTz).toFormat('M/d HH:mm')
    : null

  // 提前模式選了自訂卻沒填有效數字 → 不可儲存
  const offsetInvalid = mode === 'offset' && customOffset && customMinutes <= 0
  // 觸發時刻已過去 → 擋下：後端 cron 只查 fire_at<=now，過期提醒會被立即誤發
  const firePast =
    fireAtAdjusted != null && DateTime.fromISO(fireAtAdjusted, { zone: 'utc' }) <= DateTime.utc()

  async function handleSave() {
    if (!fireAtAdjusted || offsetInvalid || firePast) return
    setSaving(true)
    setSaveError(null)
    try {
      const input: CreateReminderInput = {
        trip_id: tripId,
        target_type: targetType,
        target_id: targetId,
        target_name: targetName,
        template,
        message: message.trim() || null,
        fire_at: fireAtAdjusted,
        // 絕對時刻不依偏移推算，offset 存 0（顯示時不標「提前」）
        offset_minutes: mode === 'absolute' ? 0 : effectiveOffset,
        created_by: meId,
      }
      await createReminder(input)
      logActivity(tripId, meId, 'reminder_set', `為「${targetName}」設定了${templateInfo(template).label}`)
      onCreated()
    } catch (e) {
      setSaveError(errMessage(e))
    } finally {
      setSaving(false)
    }
  }

  const segClass = (active: boolean) =>
    `flex-1 rounded-md py-[7px] text-sm font-semibold transition-colors ${
      active ? 'bg-white text-primary-deep shadow-1' : 'text-ink-3'
    }`

  return (
    <Sheet onClose={onClose} stacked dirty={formDirty}>
      {/* flex + min-h-0：欄位多，小螢幕（尤其鍵盤彈出）時中段可捲、儲存鈕不被推出畫面 */}
      <div className="flex min-h-0 flex-col px-[22px] pb-[28px] pt-2">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold text-ink">新增提醒</h3>
          <SheetCloseButton onClick={() => confirmDiscard(formDirty) && onClose()} />
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
        {/* 模板選擇 */}
        <div className="mt-4 flex flex-wrap gap-2">
          {REMINDER_TEMPLATES.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => handleTemplateChange(t.id)}
              aria-pressed={template === t.id}
              className={`flex items-center gap-[6px] rounded-sm px-[13px] py-[7px] text-sm font-semibold active:scale-95 ${
                template === t.id
                  ? 'bg-primary-soft text-primary-deep ring-1 ring-inset ring-primary-deep'
                  : 'bg-surface-2 text-ink-2'
              }`}
            >
              <Icon name={t.icon} size={14} />
              {t.label}
            </button>
          ))}
        </div>

        {/* 提醒時間：提前事件 / 指定時刻 */}
        <div className="mt-4">
          <div className="flex gap-1 rounded-lg bg-surface-2 p-1">
            <button
              type="button"
              onClick={() => setMode('offset')}
              aria-pressed={mode === 'offset'}
              className={segClass(mode === 'offset')}
            >
              提前提醒
            </button>
            <button
              type="button"
              onClick={() => setMode('absolute')}
              aria-pressed={mode === 'absolute'}
              className={segClass(mode === 'absolute')}
            >
              指定時刻
            </button>
          </div>

          {mode === 'offset' ? (
            <div className="mt-3">
              <div className="flex flex-wrap gap-[6px]">
                {OFFSET_OPTIONS.map((opt) => (
                  <button
                    key={opt.minutes}
                    type="button"
                    onClick={() => {
                      setCustomOffset(false)
                      setOffsetMin(opt.minutes)
                    }}
                    aria-pressed={!customOffset && offsetMin === opt.minutes}
                    // 非選取用 ink-2：ink-3 對 bg-line 只有 4.04:1
                    className={`rounded-sm px-[11px] py-[5px] text-sm font-semibold active:scale-95 ${
                      !customOffset && offsetMin === opt.minutes
                        ? 'bg-primary-soft text-primary-deep ring-1 ring-inset ring-primary-deep'
                        : 'bg-line text-ink-2'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setCustomOffset(true)
                    setPicker('offset')
                  }}
                  aria-pressed={customOffset}
                  className={`rounded-sm px-[11px] py-[5px] text-sm font-semibold active:scale-95 ${
                    customOffset ? 'bg-primary-soft text-primary-deep ring-1 ring-inset ring-primary-deep' : 'bg-line text-ink-2'
                  }`}
                >
                  自訂
                </button>
              </div>

              {customOffset && (
                <div className="mt-3">
                  <PickerTrigger
                    icon="clock"
                    text={customMinutes > 0 ? `提前 ${formatLongDurationZh(customMinutes)}` : ''}
                    placeholder="選提前多久"
                    open={picker === 'offset'}
                    onClick={() => togglePicker('offset')}
                    ariaLabel={`提前多久，${customMinutes > 0 ? formatLongDurationZh(customMinutes) : '未填'}`}
                  />
                  {picker === 'offset' && (
                    <DurationPanel
                      value={customMinutes || null}
                      onChange={setCustomMinutes}
                      onDone={() => setPicker(null)}
                      withDays
                    />
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="mt-3">
              <p className="mb-2 text-sm text-ink-2">固定在這個時刻通知，之後改行程時間不會跟著動。</p>
              <div className="grid min-w-0 grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] gap-2">
                <PickerTrigger
                  icon="calendar"
                  text={absDate ? formatDateParen(absDate) : ''}
                  placeholder="選日期"
                  open={picker === 'date'}
                  onClick={() => togglePicker('date')}
                  ariaLabel={`提醒日期，${absDate ? formatDateParen(absDate) : '未填'}`}
                />
                <PickerTrigger
                  icon="clock"
                  text={isTime24(absTime) ? absTime : ''}
                  placeholder="選時間"
                  open={picker === 'time'}
                  onClick={() => togglePicker('time')}
                  ariaLabel={`提醒時間，${isTime24(absTime) ? absTime : '未填'}`}
                />
              </div>
              {picker === 'date' && (
                <CalendarPanel
                  value={absDate}
                  onPick={(d) => {
                    setAbsDate(d)
                    setPicker(null)
                  }}
                  tripStart={null}
                  tripEnd={null}
                  openAt={baseDate}
                />
              )}
              {picker === 'time' && (
                <ClockPanel value={absTime} onChange={setAbsTime} onDone={() => setPicker(null)} />
              )}
            </div>
          )}
        </div>

        {/* 觸發時間預覽 */}
        {fireDisplay && !offsetInvalid && (
          <div className="mt-3 rounded-lg bg-warn-soft/50 px-3 py-[10px]">
            <p className="flex items-center gap-2 text-sm font-semibold text-warn-ink">
              <Icon name="bell" size={14} />
              將在 {fireDisplay} 提醒
            </p>
            {firePast && (
              <p className="mt-1 text-sm font-semibold text-danger-ink">
                這個時間已經過去，請往後調整才能儲存
              </p>
            )}
          </div>
        )}

        {/* 自訂訊息 */}
        <div className="mt-4">
          <p className="text-sm font-semibold text-ink-3">備註訊息（選填）</p>
          <input
            type="text"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="例如：記得帶訂位編號"
            className="mt-2 w-full rounded-lg border border-line bg-surface-2 px-[13px] py-[10px] text-base text-ink outline-none focus:border-primary focus:bg-white"
          />
        </div>
        </div>

        {saveError && (
          <div className="mt-2 rounded-md bg-warn-soft px-3 py-2 text-sm text-warn-ink">
            {saveError}
          </div>
        )}

        {/* 儲存 */}
        <button
          type="button"
          disabled={saving || !fireAtAdjusted || offsetInvalid || firePast}
          onClick={() => void handleSave()}
          className="mt-5 flex w-full items-center justify-center gap-2 rounded-md bg-primary py-[14px] text-base font-bold text-white shadow-[0_2px_8px_rgba(60,46,120,0.2)] active:scale-[0.98] disabled:bg-off disabled:text-off-ink disabled:shadow-none"
        >
          <Icon name="check" size={16} /> 儲存提醒
        </button>
      </div>
    </Sheet>
  )
}
