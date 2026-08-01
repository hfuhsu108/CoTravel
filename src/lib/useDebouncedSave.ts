import { useCallback, useEffect, useRef } from 'react'

// Keep 式「打字即存」：停手 delay 毫秒後才寫回 DB，離開（blur / 切走造成的 unmount）時立刻補寫。
// 取代「只在 blur 存檔」——後者在共編情境下會讓對方遲遲看不到改動。
// unmount 補寫沿用專案既有的 flushRef 手法（同 PlaceDetail 的備註處理）：
// 元件被切走時不會觸發 blur，只剩 cleanup 這個時機。
export function useDebouncedSave<T>(save: (value: T) => void, delay = 600) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pending = useRef<{ value: T } | null>(null)
  const saveRef = useRef(save)
  saveRef.current = save

  const run = useCallback(() => {
    const p = pending.current
    pending.current = null
    if (p) saveRef.current(p.value)
  }, [])

  const flush = useCallback(() => {
    if (timer.current) {
      clearTimeout(timer.current)
      timer.current = null
    }
    run()
  }, [run])

  // 丟棄尚未寫入的值：分割/合併列時，本列的新內容由呼叫端自己寫，
  // 若讓排程中的舊值稍後才落地就會把它覆蓋回去。
  const cancel = useCallback(() => {
    if (timer.current) {
      clearTimeout(timer.current)
      timer.current = null
    }
    pending.current = null
  }, [])

  const schedule = useCallback(
    (value: T) => {
      pending.current = { value }
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => {
        timer.current = null
        run()
      }, delay)
    },
    [delay, run],
  )

  const flushRef = useRef(flush)
  flushRef.current = flush
  useEffect(() => () => flushRef.current(), [])

  return { schedule, flush, cancel }
}
