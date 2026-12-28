import type { ChecklistItem } from './types'

// 建立失敗、只存在本機畫面上的清單列（Enter 拆出的新列寫入失敗）。
// 放在模組層而不是元件 state：清單分頁收到即時通知會整包重讀項目，
// 重讀結果不含這些列，要靠這份名單把它們留在畫面上，等使用者按「重試」或「捨棄」。
const uncreated = new Set<string>()
// 建立請求還在路上的列：同樣要留在畫面上，否則這時剛好重讀，正在打字的那列會消失、鍵盤跟著收起。
// 值是建立結果，總覽要勾剛加的項目時得等它落地
const creating = new Map<string, Promise<boolean>>()
// 沒打字而正在清掉的列：刪除落地前若剛好重讀，不讓它又閃出來
const discarding = new Set<string>()

export function isUncreated(id: string): boolean {
  return uncreated.has(id)
}

export function setUncreated(id: string, on: boolean) {
  if (on) uncreated.add(id)
  else uncreated.delete(id)
}

export function setCreating(id: string, result: Promise<boolean> | null) {
  if (result) creating.set(id, result)
  else creating.delete(id)
}

export function whenCreated(id: string): Promise<boolean> {
  return creating.get(id) ?? Promise.resolve(true)
}

export function setDiscarding(ids: string[], on: boolean) {
  for (const id of ids) {
    if (on) discarding.add(id)
    else discarding.delete(id)
  }
}

// 伺服器重讀的結果補上本機還沒建立的列（依 sort_order 插回原位）、拿掉正在清的空白列
export function keepUncreated(fresh: ChecklistItem[], prev: ChecklistItem[]): ChecklistItem[] {
  if (uncreated.size === 0 && creating.size === 0 && discarding.size === 0) return fresh
  const ids = new Set(fresh.map((i) => i.id))
  const local = prev.filter((i) => (uncreated.has(i.id) || creating.has(i.id)) && !ids.has(i.id))
  return [...fresh.filter((i) => !discarding.has(i.id) || i.text.trim()), ...local]
}
