// 清單資料存取（行李清單的後繼、Keep 式共編便利貼）：checklists / checklist_items 的 CRUD 與複製。
// 沿用專案薄包裝慣例：出錯即 throw（訊息交給 errMessage 顯示）。
// RLS：兩表皆「該趟成員可讀寫」——清單一律兩人共同編輯，不做 owner 限制。
import { supabase } from './supabase'
import type { Checklist, ChecklistItem, ChecklistItemKind } from './types'

// 封存的也一併撈：一趟旅程的清單量級很小，分兩次查不值得，由前端依 is_archived 分流。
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

// 一次載全趟的項目：總覽的每張卡都要顯示內容與完成度，逐張查會 N+1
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
  createdBy: string,
  input: { title: string; color?: string | null },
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
    .insert({
      trip_id: tripId,
      title: input.title,
      color: input.color ?? null,
      sort_order,
      created_by: createdBy,
    })
    .select()
    .single()
  if (error) throw error
  return data as Checklist
}

export async function renameChecklist(id: string, title: string): Promise<void> {
  const { error } = await supabase.from('checklists').update({ title }).eq('id', id)
  if (error) throw error
}

// 卡片層級的狀態切換（上色 / 釘選 / 封存）
export async function setChecklistFlags(
  id: string,
  patch: Partial<Pick<Checklist, 'color' | 'is_pinned' | 'is_archived'>>,
): Promise<void> {
  const { error } = await supabase.from('checklists').update(patch).eq('id', id)
  if (error) throw error
}

export async function removeChecklist(id: string): Promise<void> {
  const { error } = await supabase.from('checklists').delete().eq('id', id)
  if (error) throw error
}

// 新建後沒寫東西就離開的自動丟棄：由資料庫鎖住清單列後確認仍空白才刪（schema.sql 第 14 節），
// 旅伴同時寫入時不會誤刪。回傳是否真的刪了。
export async function deleteChecklistIfBlank(id: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('delete_checklist_if_blank', { p_id: id })
  if (!error) return data === true
  // 第 14 節還沒跑（函式不存在）：退回只刪「標題仍空白」的那列。項目的競態擋不住，但至少旅伴補的標題不會被刪
  if (error.code === 'PGRST202' || error.code === '42883') {
    const { data: rows, error: delErr } = await supabase
      .from('checklists')
      .delete()
      .eq('id', id)
      .eq('title', '')
      .select('id')
    if (delErr) throw delErr
    return (rows ?? []).length > 0
  }
  throw error
}

// id 可由前端指定（crypto.randomUUID）：Keep 式編輯要在按下 Enter 的當下就有可打字的列，
// 若先用暫時 id 再換成 DB 回傳的 id，React key 一變該列就 remount、focus 與已打的字全丟。
export async function addChecklistItem(input: {
  id?: string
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
      ...(input.id ? { id: input.id } : {}),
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

// 在指定位置插入一列。sort_order 是 int、沒有中間值可用，故：末尾插入（最常見）只寫一筆，
// 插在中間才多跑一次全量重排——本專案清單量級（< 100 列）下這個成本可接受，
// 不值得為此把欄位改成浮點數（要動 schema 與既有資料）。
export async function insertChecklistItemAt(
  list: Pick<Checklist, 'id' | 'trip_id'>,
  items: ChecklistItem[], // 該清單目前的項目，已依 sort_order 排好
  index: number, // 0..items.length，等於 items.length 即接在最末
  draft: Pick<ChecklistItem, 'id' | 'kind' | 'text' | 'indent'>,
): Promise<ChecklistItem> {
  const atEnd = index >= items.length
  const created = await addChecklistItem({
    id: draft.id,
    checklist_id: list.id,
    trip_id: list.trip_id,
    kind: draft.kind,
    text: draft.text,
    indent: draft.indent,
    // 中間插入時先與後一列同序，緊接著的全量重排會修正
    sort_order: atEnd
      ? items.length > 0
        ? Math.max(...items.map((i) => i.sort_order)) + 1
        : 0
      : items[index].sort_order,
  })
  if (!atEnd) {
    const next = [...items]
    next.splice(index, 0, created)
    await reorderChecklistItems(next.map((i) => i.id))
  }
  return created
}

// 一次建立多列（貼上多行）：同一個 insert 送出，要嘛全部成立、要嘛全部沒有。
// 插在中間時序號由呼叫端接著用 reorderChecklistItems 補正
export async function insertChecklistRows(rows: ChecklistItem[]): Promise<void> {
  const { error } = await supabase.from('checklist_items').insert(
    rows.map((r) => ({
      id: r.id,
      checklist_id: r.checklist_id,
      trip_id: r.trip_id,
      kind: r.kind,
      text: r.text,
      indent: r.indent,
      sort_order: r.sort_order,
    })),
  )
  if (error) throw error
}

// 清掉新增後沒填字的列。條件帶 text=''：旅伴剛好填了字的那列不會被刪
export async function removeBlankItems(ids: string[]): Promise<void> {
  const { error } = await supabase.from('checklist_items').delete().in('id', ids).eq('text', '')
  if (error) throw error
}

export async function updateChecklistItem(
  id: string,
  patch: Partial<Pick<ChecklistItem, 'text' | 'is_checked' | 'indent' | 'kind'>>,
): Promise<void> {
  const { data, error } = await supabase.from('checklist_items').update(patch).eq('id', id).select('id')
  if (error) throw error
  // 0 筆＝這列不在伺服器上（旅伴刪了、或建立還沒成功）：不當成功，呼叫端才會保留草稿並顯示重試
  if (!data || data.length === 0) throw new Error('這一項已不在清單上，內容尚未儲存')
}

// 拆行與併行各在 DB 函式內一次完成（schema §11）：分兩步寫時第二步失敗會少字
export async function splitChecklistItem(args: {
  itemId: string
  before: string
  newId: string
  after: string
  indent: number
}): Promise<void> {
  const { error } = await supabase.rpc('split_checklist_item', {
    p_item: args.itemId,
    p_before: args.before,
    p_new_id: args.newId,
    p_after: args.after,
    p_indent: args.indent,
  })
  if (error) throw error
}

export async function mergeChecklistItem(itemId: string, prevId: string, merged: string): Promise<void> {
  const { error } = await supabase.rpc('merge_checklist_item', {
    p_item: itemId,
    p_prev: prevId,
    p_merged: merged,
  })
  if (error) throw error
}

// 復原刪除：用原本的 id 與欄位插回去（sort_order 照舊，與鄰列同號時依 created_at 排）
export async function restoreChecklistItem(item: ChecklistItem): Promise<void> {
  const { error } = await supabase.from('checklist_items').insert({
    id: item.id,
    checklist_id: item.checklist_id,
    trip_id: item.trip_id,
    kind: item.kind,
    text: item.text,
    indent: item.indent,
    is_checked: item.is_checked,
    sort_order: item.sort_order,
    created_at: item.created_at,
  })
  if (error) throw error
}

export async function removeChecklistItem(id: string): Promise<void> {
  const { error } = await supabase.from('checklist_items').delete().eq('id', id)
  if (error) throw error
}

// 條件走網址，太長的文字放不進去；超過就先讀出來比對，不放進條件
const MAX_FILTER_CHARS = 300

async function readRow(id: string): Promise<ChecklistItem | null> {
  const { data, error } = await supabase.from('checklist_items').select('*').eq('id', id).maybeSingle()
  if (error) throw error
  return data as ChecklistItem | null
}

// 復原貼上：這一列仍和貼上時一模一樣才刪。比對寫在刪除條件裡，旅伴的修改還沒通知到這裡也擋得住。
// 回傳留下來的那一列（旅伴改過），刪掉了或早已不在則回 null
export async function removeIfUntouched(row: ChecklistItem): Promise<ChecklistItem | null> {
  const long = row.text.length > MAX_FILTER_CHARS
  if (long) {
    const now = await readRow(row.id)
    if (!now || now.text !== row.text) return now
  }
  let del = supabase
    .from('checklist_items')
    .delete()
    .eq('id', row.id)
    .eq('kind', row.kind)
    .eq('indent', row.indent)
    .eq('is_checked', row.is_checked)
  if (!long) del = del.eq('text', row.text)
  const { data, error } = await del.select('id')
  if (error) throw error
  return data && data.length > 0 ? null : readRow(row.id)
}

// 把文字改回 next，但只在它還是自己寫的那幾個值之一時。旅伴改過就不動，回傳旅伴的字；改成功回 null
export async function revertText(id: string, mine: string[], next: string): Promise<string | null> {
  const now = await readRow(id)
  if (!now) throw new Error('這一項已不在清單上，內容尚未儲存')
  if (now.text === next) return null
  if (!mine.includes(now.text)) return now.text
  let q = supabase.from('checklist_items').update({ text: next }).eq('id', id)
  if (now.text.length <= MAX_FILTER_CHARS) q = q.eq('text', now.text)
  const { data, error } = await q.select('id')
  if (error) throw error
  if (data && data.length > 0) return null
  const after = await readRow(id)
  if (!after) throw new Error('這一項已不在清單上，內容尚未儲存')
  return after.text
}

// 批次動作（清單重用的兩個常見需求，對應 Keep 的同名選單項）
export async function uncheckAllItems(checklistId: string): Promise<void> {
  const { error } = await supabase
    .from('checklist_items')
    .update({ is_checked: false })
    .eq('checklist_id', checklistId)
    .eq('is_checked', true)
  if (error) throw error
}

export async function removeCheckedItems(checklistId: string): Promise<void> {
  const { error } = await supabase
    .from('checklist_items')
    .delete()
    .eq('checklist_id', checklistId)
    .eq('is_checked', true)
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

// 複製整份清單（可跨旅程）。勾選狀態一律重置——複製多半是為了下一趟重用。
// targetTripId 與來源不同時不加「（複製）」，因為在目標旅程裡不會撞名。
export async function copyChecklist(
  list: Checklist,
  items: ChecklistItem[],
  targetTripId: string,
  createdBy: string,
): Promise<Checklist> {
  const sameTrip = targetTripId === list.trip_id
  const created = await createChecklist(targetTripId, createdBy, {
    // 無標題的清單不硬加「（複製）」，否則會生出一張只叫「（複製）」的卡
    title: sameTrip && list.title ? `${list.title}（複製）` : list.title,
    color: list.color,
    // 釘選與封存是「當下的整理狀態」而非內容，不隨複製帶走
  })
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
