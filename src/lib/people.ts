// 旅伴名額與顯示名稱（schema.sql 第 13 節 trip_people）。
// 沿用 api.ts 慣例：薄包裝 Supabase、出錯即 throw（訊息交給 errMessage 顯示）。
import { supabase } from './supabase'
import type { TripMemberWithProfile, TripPerson } from './types'

// 這趟旅程內顯示的人名：自訂名稱優先，其次帳號暱稱
export function memberName(m: TripMemberWithProfile | null | undefined, fallback = '旅伴'): string {
  return m?.trip_name || m?.profile?.display_name || fallback
}

export async function listTripPeople(tripId: string): Promise<TripPerson[]> {
  const { data, error } = await supabase
    .from('trip_people')
    .select('id, trip_id, name, user_id, sort')
    .eq('trip_id', tripId)
    .order('sort')
  if (error) throw error
  return (data ?? []) as TripPerson[]
}

export async function renameTripPerson(id: string, name: string): Promise<void> {
  const trimmed = name.trim()
  if (!trimmed) throw new Error('名稱不可空白')
  const { error } = await supabase.from('trip_people').update({ name: trimmed }).eq('id', id)
  if (error) throw error
}

// 加入者選自己是哪個名額（可順便改名）
export async function claimTripPerson(id: string, name?: string): Promise<void> {
  const { error } = await supabase.rpc('claim_trip_person', { p_person: id, p_name: name?.trim() || null })
  if (error) throw error
}

// 名額 → 顯示用（訂位代號「誰的」）：自己認領的＝紫，其他（含旅伴未加入）＝粉
export function personTone(p: TripPerson, meId: string): 'me' | 'pt' {
  return p.user_id === meId ? 'me' : 'pt'
}
