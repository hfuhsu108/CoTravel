import { useEffect, useRef, useState } from 'react'
import { useOverlayKeys } from '../../../lib/useOverlayKeys'
import { useParams } from 'react-router-dom'
import type { AreaCandidate, Day, Document, Item, TripMemberWithProfile } from '../../../lib/types'
import { memberName } from '../../../lib/people'
import { displayName, type ItemPatch } from '../../../lib/itinerary'
import type { EffTime } from '../../../lib/schedule'
import { listDocumentsByItem, listDocumentsByLodging } from '../../../lib/documents'
import Icon from '../../Icon'
import Avatar from '../../Avatar'
import DocLinkSheet from '../../docs/DocLinkSheet'
import PlaceDetail from './PlaceDetail'
import AreaDetail from './AreaDetail'
import PlacePhoto, { NoPhotoHero } from '../PlacePhoto'

interface DetailSheetProps {
  item: Item
  candidates: AreaCandidate[]
  days: Day[]
  members: TripMemberWithProfile[]
  meId: string
  stationLabel: string | null
  tripTz: string | null // 旅程主時區（功能 5：與地點時區不同時，造訪時間附時區標籤）
  effTime: EffTime | null // 有效三時間（功能 4；可能為 null，如書籤或非當天）
  warnings: string[] // 此項目的時間防呆警告（功能 8）
  onClose: () => void
  onUpdate: (patch: ItemPatch, base?: ItemPatch) => Promise<void>
  onRemove: () => Promise<void>
  onUnschedule: () => Promise<void>
  onDuplicate: () => Promise<void>
  onMoveDay: (dayId: string) => Promise<void>
  onToggleCandidate: (c: AreaCandidate) => Promise<void>
  onRemoveCandidate: (id: string) => Promise<void>
  onAddCandidate: () => void
  // 同一天前後的站；不在當天行程裡（或只有一站）就都沒有
  prev?: Item | null
  next?: Item | null
  onGo?: (item: Item) => void
  still?: boolean // 從上一站／下一站換過來：整頁已經開著，不再從右邊滑入一次
  // 寬螢幕：只佔右側行程欄（寬度與 DaySidebar 相同），地圖仍可看可點（Codex 2026-12-17：原本蓋住整個內容區）
  wide?: boolean
}

// 由右滑入的全頁詳情（畫面 3）。hero + 返回 + 右上「誰加的」頭像；內文依 type 分定點/區域。
// 交通詳情（TransitDetail）屬階段 3，本階段不含。
export default function DetailSheet({
  item,
  candidates,
  days,
  members,
  meId,
  stationLabel,
  tripTz,
  effTime,
  warnings,
  onClose,
  onUpdate,
  onRemove,
  onUnschedule,
  onDuplicate,
  onMoveDay,
  onToggleCandidate,
  onRemoveCandidate,
  onAddCandidate,
  prev = null,
  next = null,
  onGo,
  still = false,
  wide = false,
}: DetailSheetProps) {
  const { tripId = '' } = useParams()
  const author = members.find((m) => m.user_id === item.created_by)
  const isArea = item.type === 'area'

  // 反向取此項目已連結的文件（詳情頁顯示）。換項目時重抓；失敗不擋詳情其餘內容。
  const [linkedDocs, setLinkedDocs] = useState<Document[]>([])
  const [manageOpen, setManageOpen] = useState(false)
  // 焦點與 Esc 比照書籤詳情：Tab 不跑到背後的行程、Esc 關閉、關閉後焦點回入口（Codex 2026-12-16）
  const rootRef = useRef<HTMLDivElement>(null)
  useOverlayKeys(rootRef, onClose)

  // 住宿項目（lodging_id 非 null）的文件掛在「住宿」層級：所有住宿日共用、後續新增的文件自動出現，
  // 且改入住/退房日重建項目時不流失。其餘項目維持 item 層級連結。
  const lodgingId = item.lodging_id

  // 手動重抓（管理連結變動後呼叫）；元件仍掛載故不需 active 守衛
  async function refreshLinked() {
    try {
      setLinkedDocs(
        await (lodgingId ? listDocumentsByLodging(lodgingId) : listDocumentsByItem(item.id)),
      )
    } catch (e) {
      console.warn('[DetailSheet] 連結文件載入失敗', e)
    }
  }

  useEffect(() => {
    let active = true
    ;(async () => {
      try {
        const docs = await (lodgingId
          ? listDocumentsByLodging(lodgingId)
          : listDocumentsByItem(item.id))
        if (active) setLinkedDocs(docs)
      } catch (e) {
        console.warn('[DetailSheet] 連結文件載入失敗', e)
      }
    })()
    return () => {
      active = false
    }
  }, [item.id, lodgingId])

  return (
    <div
      ref={rootRef}
      data-sheet-dialog
      role="dialog"
      aria-modal={wide ? undefined : 'true'}
      aria-label={displayName(item)}
      tabIndex={-1}
      className={`absolute z-[72] flex group/detail flex-col bg-bg outline-none ${still ? '' : 'animate-slideleft'} ${
        wide ? 'inset-y-0 right-0 w-[min(360px,50%)] border-l border-line lg:w-[400px]' : 'inset-0'
      }`}
    >
      <div className="relative flex-none">
        {!isArea ? (
          <PlacePhoto
            item={item}
            alt={displayName(item)}
            className="h-[210px] w-full object-cover land:h-[120px]"
            fallback={<NoPhotoHero item={item} />}
          />
        ) : (
          // 範圍示意只留這一張，半徑直接寫在上面；原本內文還有一張一樣的，把候選店家擠到第一屏外
          <div className="flex h-[168px] items-center justify-center bg-map-bg pt-[env(safe-area-inset-top)] land:h-[96px]">
            <div
              className="h-[112px] w-[112px] rounded-full land:h-[72px] land:w-[72px]"
              style={{ border: '2.5px dashed var(--primary)', background: 'rgba(122,108,240,.12)' }}
            />
            <span className="num absolute bottom-[10px] right-[10px] rounded-sm bg-white px-2 py-[2px] text-xs font-bold text-ink-2">
              半徑 {item.radius_m ?? 300} 公尺
            </span>
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          aria-label="返回"
          className="absolute left-[14px] flex h-10 w-10 items-center justify-center rounded-md bg-white/90 text-ink-2 shadow-1 active:scale-95"
          style={{ top: 'calc(env(safe-area-inset-top) + 14px)' }}
        >
          <Icon name="back" size={20} />
        </button>

        {author && (
          <div
            className="absolute right-[14px]"
            style={{ top: 'calc(env(safe-area-inset-top) + 14px)' }}
          >
            <Avatar
              name={memberName(author, '')}
              avatarUrl={author.profile?.avatar_url}
              partner={author.user_id !== meId}
              size={30}
              ring
            />
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-5 pb-8 pt-[18px]">
        {isArea ? (
          <AreaDetail
            item={item}
            candidates={candidates}
            days={days}
            linkedDocs={linkedDocs}
            onManageDocs={() => setManageOpen(true)}
            onUpdate={onUpdate}
            onRemove={onRemove}
            onUnschedule={onUnschedule}
            onMoveDay={onMoveDay}
            onToggleCandidate={onToggleCandidate}
            onRemoveCandidate={onRemoveCandidate}
            onAddCandidate={onAddCandidate}
          />
        ) : (
          <PlaceDetail
            item={item}
            stationLabel={stationLabel}
            days={days}
            tripTz={tripTz}
            effTime={effTime}
            warnings={warnings}
            linkedDocs={linkedDocs}
            meId={meId}
            onManageDocs={() => setManageOpen(true)}
            onUpdate={onUpdate}
            onRemove={onRemove}
            onUnschedule={onUnschedule}
            onDuplicate={onDuplicate}
            onMoveDay={onMoveDay}
          />
        )}
      </div>

      {onGo && (prev || next) && (
        // 矮螢幕（橫放、小手機）選時間時先讓出這一列，錶盤才看得完整
        <nav aria-label="當天其他站" className="grid [@media(max-height:700px)]:group-has-[[data-picker]]/detail:hidden flex-none grid-cols-2 border-t border-line bg-surface">
          {[
            { to: prev, label: '上一站', icon: 'chevL' as const, end: false },
            { to: next, label: '下一站', icon: 'chevR' as const, end: true },
          ].map(({ to, label, icon, end }) =>
            to ? (
              <button
                key={label}
                type="button"
                onClick={() => onGo(to)}
                className={`flex min-h-[52px] min-w-0 items-center gap-2 px-4 py-[6px] active:bg-surface-2 ${
                  end ? 'flex-row-reverse border-l border-line text-right' : 'text-left'
                }`}
              >
                <Icon name={icon} size={14} className="flex-none text-primary-deep" />
                <span className="min-w-0 flex-1">
                  <span className="block text-xs text-ink-3">{label}</span>
                  <span className="block truncate text-sm font-bold">{displayName(to)}</span>
                </span>
              </button>
            ) : (
              <span
                key={label}
                className={`flex min-h-[52px] items-center px-4 text-sm text-ink-3 ${end ? 'justify-end border-l border-line' : ''}`}
              >
                {end ? '當天最後一站' : '當天第一站'}
              </span>
            ),
          )}
        </nav>
      )}

      {manageOpen && (
        <DocLinkSheet
          tripId={tripId}
          targetKind={lodgingId ? 'lodging' : 'item'}
          targetId={lodgingId ?? item.id}
          targetName={displayName(item)}
          onChanged={refreshLinked}
          onClose={() => setManageOpen(false)}
        />
      )}
    </div>
  )
}
