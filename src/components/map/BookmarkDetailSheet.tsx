import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import type { Day, Document, Item, TripMemberWithProfile } from '../../lib/types'
import { memberName } from '../../lib/people'
import { displayName, type ItemPatch } from '../../lib/itinerary'
import { kkdaySearchUrl, klookSearchUrl, openExternal } from '../../lib/deeplinks'
import { useLivePlaceDetails } from '../../lib/useLivePlaceDetails'
import { listDocumentsByItem } from '../../lib/documents'
import Icon from '../Icon'
import Avatar from '../Avatar'
import LinkedDocs from '../docs/LinkedDocs'
import DocLinkSheet from '../docs/DocLinkSheet'
import { DetailHead, InfoRow, Eyebrow } from './detail/parts'
import { CategoryRow, MapButtons, TagsRow } from './detail/rows'
import NotesField from './detail/NotesField'
import PlacePhoto, { NoPhotoHero } from './PlacePhoto'
import { useOverlayKeys } from '../../lib/useOverlayKeys'
import DayChoiceGrid from './DayChoiceGrid'
import BookmarkActionSheet from './BookmarkActionSheet'
import type { PlaceGroup } from '../../lib/bookmarkPlaces'

interface BookmarkDetailSheetProps {
  item: Item
  // 這個景點的所有筆：標籤、排程次數、刪除都以景點為單位，和書籤列表的合併卡一致
  group: PlaceGroup
  days: Day[]
  knownTags: string[]
  members: TripMemberWithProfile[]
  meId: string
  onClose: () => void
  onUpdate: (patch: ItemPatch, base?: ItemPatch) => Promise<void>
  onUpdateTags: (tags: string[]) => Promise<void>
  onScheduleToDay: (dayId: string) => Promise<void>
  onRemove: () => Promise<void> // 確認與復原由「⋯」動作面板與地圖頁處理
  onViewDay: (item: Item) => void
  viewingDayId?: string | null // 地圖頁正在看的那天：選日時加外框
  candidateNames?: string[] // 區域的候選店家名（摘要、展開清單與刪除確認用）
}

const EMPTY_NAMES: string[] = []

export default function BookmarkDetailSheet({
  item,
  group,
  days,
  knownTags,
  viewingDayId,
  members,
  meId,
  onClose,
  onUpdate,
  onUpdateTags,
  onScheduleToDay,
  onRemove,
  onViewDay,
  candidateNames = EMPTY_NAMES,
}: BookmarkDetailSheetProps) {
  const { tripId = '' } = useParams()
  const author = members.find((m) => m.user_id === item.created_by)

  const live = useLivePlaceDetails(item.google_place_id)
  const candidateCount = candidateNames.length
  const [showCandidates, setShowCandidates] = useState(false)
  const [editingAlias, setEditingAlias] = useState(false)
  const [aliasDraft, setAliasDraft] = useState('')
  const aliasBaseRef = useRef<string | null | undefined>(undefined) // 開始編輯別名時的原值
  const [busy, setBusy] = useState(false)
  const [linkedDocs, setLinkedDocs] = useState<Document[]>([])
  const [manageOpen, setManageOpen] = useState(false)
  const [dayPickerOpen, setDayPickerOpen] = useState(false)
  const [actionsOpen, setActionsOpen] = useState(false)
  const scheduledCounts = new Map<string, number>()
  for (const it of group.scheduled)
    if (it.day_id) scheduledCounts.set(it.day_id, (scheduledCounts.get(it.day_id) ?? 0) + 1)

  useEffect(() => {
    let active = true
    ;(async () => {
      try {
        const docs = await listDocumentsByItem(item.id)
        if (active) setLinkedDocs(docs)
      } catch (e) {
        console.warn('[BookmarkDetail] 連結文件載入失敗', e)
      }
    })()
    return () => {
      active = false
    }
  }, [item.id])

  async function refreshLinked() {
    try {
      setLinkedDocs(await listDocumentsByItem(item.id))
    } catch (e) {
      console.warn('[BookmarkDetail] 連結文件載入失敗', e)
    }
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

  const rootRef = useRef<HTMLDivElement>(null)
  useOverlayKeys(rootRef, onClose)

  const dayIndex =
    item.day_id != null ? days.find((d) => d.id === item.day_id)?.day_index : undefined
  const scheduled = dayIndex != null

  return (
    // 疊在書籤列表（Sheet）之上：標成最上層視窗，鍵盤才不會落到背後的列表
    <div
      ref={rootRef}
      data-sheet-dialog
      role="dialog"
      aria-modal="true"
      aria-label={`書籤詳情：${displayName(item)}`}
      tabIndex={-1}
      className="absolute inset-0 z-[72] flex flex-col bg-bg outline-none animate-slideleft"
    >
      <div className="relative flex-none">
        <PlacePhoto
          item={item}
          alt={displayName(item)}
          className="h-[210px] w-full object-cover land:h-[120px]"
          fallback={<NoPhotoHero item={item} />}
        />

        <button
          type="button"
          onClick={onClose}
          aria-label="返回"
          className="absolute left-[14px] flex h-10 w-10 items-center justify-center rounded-md bg-white/90 text-ink-2 shadow-1 active:scale-95"
          style={{ top: 'calc(env(safe-area-inset-top) + 14px)' }}
        >
          <Icon name="back" size={20} />
        </button>

        <div
          className="absolute right-[14px] flex items-center gap-2"
          style={{ top: 'calc(env(safe-area-inset-top) + 14px)' }}
        >
          {author && (
            <Avatar
              name={memberName(author, '')}
              avatarUrl={author.profile?.avatar_url}
              partner={author.user_id !== meId}
              size={30}
              ring
            />
          )}
          {/* 刪除收進「⋯」，不再和「排入行程」並排常駐（muse 回報易誤觸；與書籤列表同一個動作面板） */}
          <button
            type="button"
            onClick={() => setActionsOpen(true)}
            aria-label={`更多：${displayName(item)}`}
            aria-haspopup="dialog"
            className="flex h-10 w-10 items-center justify-center rounded-md bg-white/90 text-ink-2 shadow-1 active:scale-95"
          >
            <Icon name="more" size={18} />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-5 pb-8 pt-[18px]">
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
            scheduled ? (
              <span className="inline-flex items-center rounded-sm bg-primary-soft px-[11px] py-[5px] text-sm font-bold text-primary-deep">
                Day {dayIndex}
              </span>
            ) : (
              <span className="inline-flex items-center rounded-sm bg-pink-soft px-[11px] py-[5px] text-sm font-bold text-pink-deep">
                書籤
              </span>
            )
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

        {/* 區域沒有地址與營業時間，改顯示它的範圍與候選（Codex 2026-12-16：書籤裡要一直看得出是區域） */}
        {item.type === 'area' ? (
          <InfoRow
            icon="area"
            label="區域"
            value={[
              item.time_slot,
              item.radius_m != null ? `半徑 ${item.radius_m} m` : null,
              `${candidateCount} 個候選地點`,
            ]
              .filter(Boolean)
              .join(' · ')}
          />
        ) : null}
        {/* 店名原本要到行程詳情才看得到（Codex 2026-12-16）：數量旁可展開 */}
        {item.type === 'area' && candidateCount > 0 && (
          <div className="mb-2 pl-[38px]">
            <button
              type="button"
              onClick={() => setShowCandidates((v) => !v)}
              aria-expanded={showCandidates}
              className="inline-flex items-center gap-1 text-sm font-bold text-primary-deep"
            >
              {showCandidates ? '收起候選店家' : '看候選店家'}
              <Icon name="chevD" size={12} className={showCandidates ? 'rotate-180' : ''} />
            </button>
            {showCandidates && (
              <ul className="mt-1 list-disc pl-5 text-sm leading-[1.6] text-ink-2">
                {candidateNames.map((n, i) => (
                  <li key={`${i}-${n}`}>{n}</li>
                ))}
              </ul>
            )}
          </div>
        )}
        {item.type === 'area' ? null : (
          <>
            {live?.address && <InfoRow icon="pin" label="地址" value={live.address} />}
            {live?.hoursToday && <InfoRow icon="clock" label="營業" value={live.hoursToday} />}
          </>
        )}

        <div className="-mt-px border-t border-line">
          {item.type === 'point' && (
            <CategoryRow item={item} busy={busy} onChange={(c) => void saveIfChanged({ place_category: c })} />
          )}
          {/* 顯示與寫回都以景點為單位：同一景點排了幾次，各筆標籤一起改（Codex 2026-12-17 晚間覆核） */}
          <TagsRow
            tags={group.tags}
            busy={busy}
            onChange={(tags) => {
              setBusy(true)
              onUpdateTags(tags)
                .catch(() => {}) // 失敗已由 MapTab 錯誤浮層顯示
                .finally(() => setBusy(false))
            }}
          />
          <LinkedDocs row docs={linkedDocs} onManage={() => setManageOpen(true)} />
        </div>

        <NotesField item={item} onUpdate={onUpdate} placeholder="想記的事，例如：門票記得帶、早點到避開人潮" rows={3} />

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

        <div className="flex gap-[10px]">
          <button
            type="button"
            disabled={busy}
            onClick={() => setDayPickerOpen((o) => !o)}
            className="flex flex-1 items-center justify-center gap-2 rounded-md bg-primary-soft py-[14px] text-base font-bold text-primary-deep active:scale-[0.98] disabled:bg-off disabled:text-off-ink disabled:shadow-none"
          >
            <Icon name="plus" size={16} />
            {/* 和列表同一套「再加一次」：已排的那天保留，所以不叫「改排」 */}
            {group.scheduled.length > 0 ? '再排一天' : '排入行程'}
          </button>
        </div>

        {dayPickerOpen && (
          <div className="mt-3 rounded-lg border border-line bg-surface-2 p-3">
            <div className="mb-2 text-sm font-bold text-ink-2">排到哪一天？</div>
            {group.scheduled.length > 0 && (
              <p className="mb-2 text-xs text-ink-3">已排的那天會保留；點任一天都是再多排一次。</p>
            )}
            <DayChoiceGrid
              days={days}
              currentDayId={null}
              viewingDayId={viewingDayId}
              busy={busy}
              scheduledCounts={scheduledCounts}
              onPick={async (id) => {
                setBusy(true)
                try {
                  await onScheduleToDay(id)
                  setDayPickerOpen(false)
                } catch {
                  // 失敗已由 MapTab 錯誤浮層顯示；day picker 維持開啟供重試
                } finally {
                  setBusy(false)
                }
              }}
            />
          </div>
        )}
      </div>

      {manageOpen && (
        <DocLinkSheet
          tripId={tripId}
          targetKind="item"
          targetId={item.id}
          targetName={displayName(item)}
          onChanged={refreshLinked}
          onClose={() => setManageOpen(false)}
        />
      )}

      {actionsOpen && (
        <BookmarkActionSheet
          group={group}
          days={days}
          knownTags={knownTags}
          candidateCount={candidateCount}
          onClose={() => setActionsOpen(false)}
          onViewDay={(it) => {
            setActionsOpen(false)
            onViewDay(it)
          }}
          onRemove={onRemove}
          onUpdateTags={onUpdateTags}
        />
      )}
    </div>
  )
}
