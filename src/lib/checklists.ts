// 清單資料存取（行李清單的後繼）：checklists / checklist_items 的 CRUD 與複製。
// 沿用專案薄包裝慣例：出錯即 throw（訊息交給 errMessage 顯示）。
// RLS：兩表皆「該趟成員可讀寫」——清單一律兩人共同編輯，不做 owner 限制。
import { supabase } from './supabase'
import type { Checklist, ChecklistItem, ChecklistItemKind } from './types'

export async function listChecklists(tripId: string): Promise<Checklist[]> {
  const { data, error } = await supabase
    .from('checklists')
    .select('*')
    .eq('trip_id', tripId)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true })
  if (error) throw error
  return (data ?? []) as Checklist[]
}

// 一次載全趟的項目：總覽要算每張清單的完成度，逐張查會 N+1
export async function listAllChecklistItems(tripId: string): Promise<ChecklistItem[]> {
  const { data, error } = await supabase
    .from('checklist_items')
    .select('*')
    .eq('trip_id', tripId)
    .order('sort_order', { ascending: true })
  if (error) throw error
  return (data ?? []) as ChecklistItem[]
}

export async function createChecklist(
  tripId: string,
  title: string,
  createdBy: string,
): Promise<Checklist> {
  const { data: maxRow } = await supabase
    .from('checklists')
    .select('sort_order')
    .eq('trip_id', tripId)
    .order('sort_order', { ascending: false })
    .limit(1)
    .maybeSingle()
  const sort_order = ((maxRow?.sort_order as number | undefined) ?? -1) + 1
  const { data, error } = await supabase
    .from('checklists')
    .insert({ trip_id: tripId, title, sort_order, created_by: createdBy })
    .select()
    .single()
  if (error) throw error
  return data as Checklist
}

export async function renameChecklist(id: string, title: string): Promise<void> {
  const { error } = await supabase.from('checklists').update({ title }).eq('id', id)
  if (error) throw error
}

export async function removeChecklist(id: string): Promise<void> {
  const { error } = await supabase.from('checklists').delete().eq('id', id)
  if (error) throw error
}

export async function addChecklistItem(input: {
  checklist_id: string
  trip_id: string
  kind: ChecklistItemKind
  text: string
  sort_order: number
  indent?: number
}): Promise<ChecklistItem> {
  const { data, error } = await supabase
    .from('checklist_items')
    .insert({
      checklist_id: input.checklist_id,
      trip_id: input.trip_id,
      kind: input.kind,
      text: input.text,
      sort_order: input.sort_order,
      indent: input.indent ?? 0,
    })
    .select()
    .single()
  if (error) throw error
  return data as ChecklistItem
}

export async function updateChecklistItem(
  id: string,
  patch: Partial<Pick<ChecklistItem, 'text' | 'is_checked' | 'indent'>>,
): Promise<void> {
  const { error } = await supabase.from('checklist_items').update(patch).eq('id', id)
  if (error) throw error
}

export async function removeChecklistItem(id: string): Promise<void> {
  const { error } = await supabase.from('checklist_items').delete().eq('id', id)
  if (error) throw error
}

// 依新順序批次寫 sort_order（各列獨立、無唯一約束，可並行；同 itinerary.reorderItems）
export async function reorderChecklistItems(orderedIds: string[]): Promise<void> {
  const results = await Promise.all(
    orderedIds.map((id, i) =>
      supabase.from('checklist_items').update({ sort_order: i }).eq('id', id),
    ),
  )
  const failed = results.find((r) => r.error)
  if (failed?.error) throw failed.error
}

// 複製整張清單（可跨旅程）。勾選狀態一律重置——複製多半是為了下一趟重用。
// targetTripId 與來源不同時不加「（複製）」，因為在目標旅程裡不會撞名。
export async function copyChecklist(
  list: Checklist,
  items: ChecklistItem[],
  targetTripId: string,
  createdBy: string,
): Promise<Checklist> {
  const sameTrip = targetTripId === list.trip_id
  const created = await createChecklist(
    targetTripId,
    sameTrip ? `${list.title}（複製）` : list.title,
    createdBy,
  )
  if (items.length > 0) {
    const rows = items.map((it, i) => ({
      checklist_id: created.id,
      trip_id: targetTripId,
      kind: it.kind,
      text: it.text,
      indent: it.indent,
      is_checked: false,
      sort_order: i,
    }))
    const { error } = await supabase.from('checklist_items').insert(rows)
    if (error) {
      // 項目寫入失敗就不要留下空殼清單
      await removeChecklist(created.id).catch(() => {})
      throw error
    }
  }
  return created
}
