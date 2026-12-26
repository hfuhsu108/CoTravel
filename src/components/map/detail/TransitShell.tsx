import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Document } from '../../../lib/types'
import { listDocumentsByTransport } from '../../../lib/documents'
import { useOverlayKeys } from '../../../lib/useOverlayKeys'
import Icon from '../../Icon'

// 交通詳情與航班詳情的外框：頂列（返回＋標題）＋捲動內容。
// 內容限寬：電腦版這層蓋滿整頁，時間軸卡拉到全寬會看不出上下是同一段
export function TransitShell({
  label,
  title,
  onBack,
  children,
  overlay,
}: {
  label: string
  title: ReactNode
  onBack: () => void
  children: ReactNode
  overlay?: ReactNode // 疊在上面的視窗，不隨內容捲動
}) {
  // 焦點與 Esc 比照書籤詳情：Tab 不跑到背後的行程、Esc 關閉、關閉後焦點回入口（Codex 2026-12-16）
  const rootRef = useRef<HTMLDivElement>(null)
  useOverlayKeys(rootRef, onBack)
  return (
    <div
      ref={rootRef}
      data-sheet-dialog=""
      role="dialog"
      aria-modal
      aria-label={label}
      tabIndex={-1}
      className="absolute inset-0 z-[72] flex flex-col bg-bg outline-none animate-slideleft"
    >
      <div className="flex-none px-4 pb-2 pt-[calc(env(safe-area-inset-top)+10px)]">
        <div className="mx-auto flex w-full max-w-[560px] items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            aria-label="返回"
            className="-ml-2 flex h-11 w-11 flex-none items-center justify-center rounded-md text-ink-2 active:scale-95"
          >
            <Icon name="back" size={20} />
          </button>
          <h1 className="min-w-0 flex-1 truncate text-lg font-bold">{title}</h1>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-8">
        <div className="mx-auto w-full max-w-[560px]">{children}</div>
      </div>
      {overlay}
    </div>
  )
}

// 這段交通連結的文件。null＝還沒讀到，畫面不可先當成「沒有」
export function useTransportDocs(transportId: string | null) {
  const [docs, setDocs] = useState<Document[] | null>(null)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!transportId) {
      setDocs(null)
      return
    }
    let active = true
    listDocumentsByTransport(transportId)
      .then((d) => active && setDocs(d))
      .catch((e) => console.warn('[transit] 連結文件載入失敗', e))
    return () => {
      active = false
    }
  }, [transportId, tick])

  return { docs, refresh: () => setTick((t) => t + 1) }
}
