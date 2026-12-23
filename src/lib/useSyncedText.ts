import { useEffect, useRef, useState } from 'react'
import { clearDraft, getDraft, isSaving, saveWithDraft, setDraft, useDraftsVersion } from './drafts'

// 共編欄位的輸入框：記住「開始編輯時看到的值」（base），存檔時拿它比對，才看得出旅伴同時改過。
// 沒動過的欄位跟著旅伴的更新走——原本只在開啟時讀一次，旅伴改了之後，這邊沒動也會在關閉時把舊字存回去。
// 寫入失敗或撞到旅伴的修改時，自己打的字留在本機草稿（連同 base），由使用者決定用哪一個。
export function useSyncedText(
  key: string,
  saved: string,
  write: (value: string, base: string) => Promise<void>,
) {
  useDraftsVersion()
  const baseKey = `${key}:base`
  const [value, setValueState] = useState(() => getDraft(key) ?? saved)
  const valueRef = useRef(value)
  const [initialBase] = useState(() => (getDraft(key) === null ? saved : (getDraft(baseKey) ?? saved)))
  const baseRef = useRef(initialBase)

  function setValue(v: string) {
    valueRef.current = v
    setValueState(v)
  }

  useEffect(() => {
    const mine = valueRef.current.trim()
    if (mine === baseRef.current.trim()) {
      baseRef.current = saved
      valueRef.current = saved
      setValueState(saved)
    } else if (mine === saved.trim()) {
      baseRef.current = saved // 自己剛存成功的回聲
    }
  }, [saved])

  function forget() {
    clearDraft(key)
    clearDraft(baseKey)
  }

  async function save(v: string) {
    setDraft(baseKey, baseRef.current)
    try {
      await saveWithDraft(key, v, async () => {
        await write(v, baseRef.current)
        // 排隊中的下一筆要跟「剛寫成功的值」比，再用最初的原值會跟自己衝突；資料庫存的是去頭尾空白的
        baseRef.current = v.trim()
      })
      if (getDraft(key) === null) clearDraft(baseKey)
    } catch {
      // 失敗已由地圖頁錯誤浮層顯示；草稿留著，欄位旁會出現提示
    }
  }

  const draft = getDraft(key)
  const unsaved = draft !== null && !isSaving(key) && draft.trim() !== saved.trim() ? draft : null

  return {
    value,
    setValue,
    unsaved,
    conflict: unsaved !== null && saved.trim() !== baseRef.current.trim(),
    commit(v: string) {
      if (v !== valueRef.current) setValue(v)
      // 改回已存值但前一筆還在送：仍要補送，否則伺服器最後留下的是那筆
      if (v.trim() !== saved.trim() || isSaving(key)) void save(v)
      else if (draft !== null) forget()
    },
    // 使用者看過目前存的值後仍決定用自己的：改以現值為比對基準
    retry(v: string) {
      setValue(v)
      baseRef.current = saved
      void save(v)
    },
    discard() {
      forget()
      baseRef.current = saved
      setValue(saved)
    },
    // 關閉畫面時補存（切分頁、按返回不會觸發 blur）
    flush() {
      const v = valueRef.current
      if (v.trim() === saved.trim() || (isSaving(key) && getDraft(key) === v)) return
      void save(v)
    },
  }
}
