// 清單離線快照：行李清單常在沒網路的地方打開，離線重開時用它唯讀顯示。
// 沿用 itineraryCache 的「獨立 DB + 薄包裝」模式。
import type { Checklist, ChecklistItem } from '../types'

export interface ChecklistsSnapshot {
  lists: Checklist[]
  items: ChecklistItem[]
  cachedAt: string // ISO
}

const DB_NAME = 'cotravel-checklists'
const STORE = 'snapshots'
const VERSION = 1

let dbPromise: Promise<IDBDatabase> | null = null

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('無法開啟離線清單資料庫'))
  })
  return dbPromise
}

function tx<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openDB().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(STORE, mode)
        const req = run(transaction.objectStore(STORE))
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error ?? new Error('離線清單資料庫操作失敗'))
      }),
  )
}

export function saveChecklistsSnapshot(tripId: string, snapshot: ChecklistsSnapshot): Promise<void> {
  return tx('readwrite', (s) => s.put(snapshot, tripId)).then(() => undefined)
}

export async function getChecklistsSnapshot(tripId: string): Promise<ChecklistsSnapshot | null> {
  const result = await tx<ChecklistsSnapshot | undefined>('readonly', (s) => s.get(tripId))
  return result ?? null
}

export function removeChecklistsSnapshot(tripId: string): Promise<void> {
  return tx('readwrite', (s) => s.delete(tripId)).then(() => undefined)
}

export function clearChecklistsSnapshots(): Promise<void> {
  return tx('readwrite', (s) => s.clear()).then(() => undefined)
}
