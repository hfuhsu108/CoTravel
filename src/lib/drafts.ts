import { useSyncExternalStore } from 'react'

// 自動儲存欄位的草稿：使用者打的字在「寫入成功」之前都留在本機。
// 為什麼存 localStorage 而非元件 state：存檔失敗常在使用者已切頁、元件已卸載後才回來，
// 元件 state 會跟著消失；本機草稿則切頁、重新整理、套用更新後都還在，回來時可重試或捨棄。
// 存檔成功且內容與草稿相同才清除——連續改兩次時，舊請求不會把較新的草稿清掉。
const PREFIX = 'cotravel:draft:'
const inFlight = new Map<string, number>() // key → 進行中的請求數
// 草稿還在時最後一筆確認寫入成功的值。輸入框每打一字就更新草稿，前一筆成功時草稿已是新字而不會清，
// 元件若只在「無草稿」時同步已存值，就會一直拿最初的值比對——改回原值時誤判沒改而漏送。
const confirmed = new Map<string, string>()
const listeners = new Set<() => void>()
let version = 0

function emit() {
  version++
  for (const l of listeners) l()
}

export function getDraft(key: string): string | null {
  try {
    return localStorage.getItem(PREFIX + key)
  } catch {
    return null
  }
}

// 還沒存成功的欄位數（登出前提醒用）；:base 是比對用的原值，不另算一項
export function countDrafts(): number {
  try {
    return Object.keys(localStorage).filter((k) => k.startsWith(PREFIX) && !k.endsWith(':base')).length
  } catch {
    return 0
  }
}

export function setDraft(key: string, value: string) {
  try {
    localStorage.setItem(PREFIX + key, value)
  } catch (e) {
    // 本機儲存滿了或被停用：草稿無法保留，但不影響正常存檔
    console.warn('[drafts] 草稿寫入失敗', e)
  }
  emit()
}

// 多步寫入失敗、要把整段原文放回草稿時用：同時告訴元件伺服器上實際是哪個值，
// 否則它會拿畫面上剛樂觀改過的字當「已存」，「改回已存」就回到錯的版本
export function restoreDraft(key: string, value: string, savedValue: string) {
  confirmed.set(key, savedValue)
  setDraft(key, value)
}

export function getConfirmed(key: string): string | null {
  return confirmed.get(key) ?? null
}

export function clearDraft(key: string) {
  // 草稿清掉後畫面改回以伺服器資料為準；確認值留著會在對方改動後變成過時的比對基準
  confirmed.delete(key)
  try {
    localStorage.removeItem(PREFIX + key)
  } catch (e) {
    console.warn('[drafts] 草稿清除失敗', e)
  }
  emit()
}

export function isSaving(key: string): boolean {
  return (inFlight.get(key) ?? 0) > 0 || !!queues.get(key)?.next
}

// 同一欄位的寫入排隊：一次只送一筆，等待中只留最新值。
// 為什麼不能同時送：兩筆並行時伺服器以「晚到」的為準，慢的舊請求會蓋掉較新的內容
// （畫面顯示新字、重讀卻是舊字）。排隊後，最後送出的必定是使用者最後輸入的值。
type Job = { value: string; write: () => Promise<unknown>; resolve: () => void; reject: (e: unknown) => void }
const queues = new Map<string, { running: boolean; next: Job | null }>()

async function pump(key: string) {
  const q = queues.get(key)
  if (!q || q.running) return
  q.running = true
  while (q.next) {
    const job = q.next
    q.next = null
    inFlight.set(key, 1)
    emit()
    try {
      await job.write()
      // 還有更新的值在排隊就不清：草稿要留到最後一筆確認成功
      if (!q.next && getDraft(key) === job.value) clearDraft(key)
      else confirmed.set(key, job.value)
      job.resolve()
    } catch (e) {
      job.reject(e)
    } finally {
      inFlight.delete(key)
      emit()
    }
  }
  q.running = false
  queues.delete(key)
}

// 包住一次寫入：先寫草稿，排進該欄位的佇列；成功且草稿仍是這次送出的值才清草稿；失敗保留草稿並 reject。
// 被更新的值取代（還沒送出就又改了）的這一筆直接 resolve，視同由新的那筆接手。
export function saveWithDraft(key: string, value: string, write: () => Promise<unknown>): Promise<void> {
  if (getDraft(key) !== value) setDraft(key, value)
  return new Promise<void>((resolve, reject) => {
    let q = queues.get(key)
    if (!q) {
      q = { running: false, next: null }
      queues.set(key, q)
    }
    q.next?.resolve()
    q.next = { value, write, resolve, reject }
    emit()
    void pump(key)
  })
}

// 有新的值排在後面嗎：舊請求失敗時，用來判斷要不要把畫面退回已存值
export function hasQueuedSave(key: string): boolean {
  return !!queues.get(key)?.next
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

// 讓元件在草稿或傳送狀態變動時重新渲染
export function useDraftsVersion(): number {
  return useSyncExternalStore(subscribe, () => version)
}
