import type { ChecklistItem } from './types'

export interface ChecklistSection {
  head: ChecklistItem | null // null＝排在第一個小標題之前、不屬於任何小標題的項目
  rows: ChecklistItem[]
}

// 項目存成一條平的順序，小標題之後的都算它底下。第一段固定是沒有小標題的那區（可能是空的）
export function sectionsOf(items: ChecklistItem[]): ChecklistSection[] {
  const out: ChecklistSection[] = [{ head: null, rows: [] }]
  for (const it of items) {
    if (it.kind === 'heading') out.push({ head: it, rows: [] })
    else out[out.length - 1].rows.push(it)
  }
  return out
}
