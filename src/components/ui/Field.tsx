import { useEffect, useId, useRef, type ReactNode } from 'react'

// 表單欄位外框（label + 內容），對應 prototype 的 .field。
// 輸入框統一套用 inputClassName（focus 變主色邊框、白底）。
export const inputClassName =
  'w-full rounded-[13px] border-[1.5px] border-line-strong bg-surface-2 px-[14px] py-[14px] font-sans text-[15px] text-ink outline-none transition focus:border-primary focus:bg-white'

const CONTROL = 'input:not([type="hidden"]), select, textarea, button'

export default function Field({ label, children }: { label: string; children: ReactNode }) {
  const autoId = useId()
  const wrapRef = useRef<HTMLDivElement>(null)
  const labelRef = useRef<HTMLLabelElement>(null)

  // 子元素型態不一（原生輸入、自訂元件、選地點按鈕、上傳框），在呼叫端逐一傳 id 容易漏；
  // 改由這裡把標籤綁到第一個控制項，讀屏聚焦輸入框時才念得出欄位名稱。
  // 不設依賴：子元素可能依條件出現或替換，每次 render 後重綁。
  useEffect(() => {
    const ctl = wrapRef.current?.querySelector<HTMLElement>(CONTROL)
    const lab = labelRef.current
    if (!ctl || !lab) return
    if (!ctl.id) ctl.id = autoId
    lab.htmlFor = ctl.id
  })

  return (
    <div ref={wrapRef} className="mb-[15px] flex flex-col gap-[7px]">
      <label ref={labelRef} className="text-[13px] font-bold text-ink-2">
        {label}
      </label>
      {children}
    </div>
  )
}
