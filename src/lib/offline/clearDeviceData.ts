import { clearCachedDocs, removeCachedOfTrip } from './docCache'
import { clearDocsSnapshots, removeDocsSnapshot } from './docsMetaCache'
import { clearSnapshots, removeSnapshot } from './itineraryCache'
import { clearChecklistsSnapshots, removeChecklistsSnapshot } from './checklistsCache'
import { clearTripsCache } from './tripsCache'

// App 自己寫的鍵都以 cotravel 開頭（草稿、最後看的分頁與日期、未讀記號）；
// Supabase 的登入資料是 sb- 開頭，不受影響。待兌換邀請碼要留著：登入頁先存、登入後才用。
const KEEP = 'cotravel.pendingInviteCode'

function clearKeys(storage: Storage) {
  for (const k of Object.keys(storage)) {
    if (k.startsWith('cotravel') && k !== KEEP) storage.removeItem(k)
  }
}

// 登出或換帳號：清掉這台裝置上前一個帳號的機票、證件、行程與清單副本（雲端資料不動）
export async function clearDeviceData(): Promise<void> {
  try {
    clearTripsCache()
    clearKeys(localStorage)
    clearKeys(sessionStorage)
  } catch (e) {
    console.warn('[offline] 清除本機紀錄失敗', e)
  }
  const results = await Promise.allSettled([
    clearCachedDocs(),
    clearDocsSnapshots(),
    clearSnapshots(),
    clearChecklistsSnapshots(),
  ])
  for (const r of results) if (r.status === 'rejected') console.warn('[offline] 清除離線資料失敗', r.reason)
}

// 已不是這趟成員（或旅程被刪）：只清這一趟的快照與下載檔，免得退出後還看得到
export async function clearTripSnapshots(tripId: string): Promise<void> {
  const results = await Promise.allSettled([
    removeSnapshot(tripId),
    removeCachedOfTrip(tripId),
    removeDocsSnapshot(tripId),
    removeChecklistsSnapshot(tripId),
  ])
  for (const r of results) if (r.status === 'rejected') console.warn('[offline] 清除旅程快照失敗', r.reason)
}
