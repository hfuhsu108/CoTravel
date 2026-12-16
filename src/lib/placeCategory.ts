// 地點類型（items.place_category）：由 Google Places 的 primaryType / types 對照成中文類別。
// 為什麼不用 LLM：Google 已回傳結構化類型，查表即可，免費、即時、結果穩定（2026-12 定案）。
// 與「書籤分組」（items.tags，使用者手動）是兩件事：類型自動判斷、一個地點只有一個。
import type { IconName } from '../components/Icon'

// 分類比照 Google 地圖（2026-12-16 定案 11 類）；陣列順序＝選擇器與篩選列的顯示順序
export const PLACE_CATEGORIES = [
  'food',
  'cafe',
  'sight',
  'nature',
  'culture',
  'shopping',
  'grocery',
  'lodging',
  'station',
  'airport',
  'other',
] as const

export type PlaceCategory = (typeof PLACE_CATEGORIES)[number]

export const CATEGORY_LABELS: Record<PlaceCategory, string> = {
  food: '美食',
  cafe: '咖啡甜點',
  sight: '景點',
  nature: '自然',
  culture: '文化',
  shopping: '購物',
  grocery: '超市便利商店',
  lodging: '住宿',
  station: '車站',
  airport: '機場',
  other: '其他',
}

export const CATEGORY_ICONS: Record<PlaceCategory, IconName> = {
  food: 'food',
  cafe: 'coffee',
  sight: 'cameraRetro',
  nature: 'tree',
  culture: 'museum',
  shopping: 'shopping',
  grocery: 'mall',
  lodging: 'bed', // 與文件分類、分組「住宿」同用床，跨頁一眼配對（Codex 2026-12-16）
  station: 'train',
  airport: 'plane',
  other: 'pin',
}

// 地圖標記底色：比照 Google 地圖地標色系（餐飲橘、景點藍綠、自然綠、購物藍、住宿粉、交通灰藍），
// 和底圖上 Google 自己的地標圖示放在一起才協調。實際畫的深淺由 TripMap 依對比再調。
export const CATEGORY_COLORS: Record<PlaceCategory, string> = {
  food: '#e8710a',
  cafe: '#e8710a',
  sight: '#12a4af',
  nature: '#34a853',
  culture: '#12a4af',
  shopping: '#4285f4',
  grocery: '#4285f4',
  lodging: '#e8418c',
  station: '#5f7a99',
  airport: '#5f7a99',
  other: '#80868b',
}

const EXACT: Record<string, PlaceCategory> = {
  airport: 'airport',
  international_airport: 'airport',
  airstrip: 'airport',

  train_station: 'station',
  subway_station: 'station',
  transit_station: 'station',
  bus_station: 'station',
  light_rail_station: 'station',
  transit_depot: 'station',
  ferry_terminal: 'station',

  cafe: 'cafe',
  coffee_shop: 'cafe',
  bakery: 'cafe',
  dessert_shop: 'cafe',
  dessert_restaurant: 'cafe',
  ice_cream_shop: 'cafe',
  tea_house: 'cafe',
  cake_shop: 'cafe',
  donut_shop: 'cafe',
  juice_shop: 'cafe',
  chocolate_shop: 'cafe',
  confectionery: 'cafe',

  restaurant: 'food',
  food: 'food',
  food_court: 'food',
  meal_takeaway: 'food',
  meal_delivery: 'food',
  cafeteria: 'food',
  diner: 'food',
  bar: 'food',
  pub: 'food',
  wine_bar: 'food',
  bar_and_grill: 'food',
  deli: 'food',
  sandwich_shop: 'food',
  bagel_shop: 'food',
  night_market: 'food',

  lodging: 'lodging',
  hotel: 'lodging',
  hostel: 'lodging',
  motel: 'lodging',
  resort_hotel: 'lodging',
  bed_and_breakfast: 'lodging',
  guest_house: 'lodging',
  inn: 'lodging',
  japanese_inn: 'lodging',
  budget_japanese_inn: 'lodging',
  extended_stay_hotel: 'lodging',
  cottage: 'lodging',
  farmstay: 'lodging',
  private_guest_room: 'lodging',
  campground: 'lodging',

  shopping_mall: 'shopping',
  department_store: 'shopping',
  market: 'shopping',
  gift_shop: 'shopping',
  store: 'shopping',

  supermarket: 'grocery',
  grocery_store: 'grocery',
  convenience_store: 'grocery',
  drugstore: 'grocery',
  pharmacy: 'grocery',

  tourist_attraction: 'sight',
  amusement_park: 'sight',
  water_park: 'sight',
  aquarium: 'sight',
  zoo: 'sight',
  sculpture: 'sight',
  observation_deck: 'sight',
  plaza: 'sight',
  visitor_center: 'sight',
  hot_spring: 'sight',

  park: 'nature',
  national_park: 'nature',
  state_park: 'nature',
  botanical_garden: 'nature',
  garden: 'nature',
  beach: 'nature',
  hiking_area: 'nature',
  nature_preserve: 'nature',
  wildlife_park: 'nature',

  museum: 'culture',
  art_gallery: 'culture',
  historical_landmark: 'culture',
  historical_place: 'culture',
  cultural_landmark: 'culture',
  monument: 'culture',
  place_of_worship: 'culture',
  church: 'culture',
  hindu_temple: 'culture',
  mosque: 'culture',
  synagogue: 'culture',
  shrine: 'culture',
  buddhist_temple: 'culture',
  castle: 'culture',
  performing_arts_theater: 'culture',
  cultural_center: 'culture',
}

function matchOne(type: string): PlaceCategory | null {
  const hit = EXACT[type]
  if (hit) return hit
  // Google 的餐廳類型有上百種（ramen_restaurant、sushi_restaurant…），用字尾收斂
  if (type.endsWith('_restaurant')) return 'food'
  if (type.endsWith('_store') || type.endsWith('_mall')) return 'shopping'
  return null
}

// primaryType 最能代表該地點，先比；沒中再依 types 的順序找第一個認得的
export function categoryFromGoogleTypes(
  primaryType: string | null | undefined,
  types: readonly string[] | null | undefined,
): PlaceCategory {
  if (primaryType) {
    const c = matchOne(primaryType)
    if (c) return c
  }
  for (const t of types ?? []) {
    const c = matchOne(t)
    if (c) return c
  }
  return 'other'
}

export function isPlaceCategory(v: unknown): v is PlaceCategory {
  return typeof v === 'string' && (PLACE_CATEGORIES as readonly string[]).includes(v)
}

// 顯示用：DB 存的值不合法或尚未辨識（null）一律當「其他」
export function categoryOf(item: { place_category: string | null }): PlaceCategory {
  return isPlaceCategory(item.place_category) ? item.place_category : 'other'
}

// 畫面上的「類型標記」：區域（type=area）沒有 Google 類型，固定顯示區域，免得被歸成「其他＋圖釘」
export type BadgeKey = PlaceCategory | 'area'
// 篩選列順序：區域排在「其他」之前
export const BADGE_ORDER: readonly BadgeKey[] = [...PLACE_CATEGORIES.slice(0, -1), 'area', 'other']

const AREA_BADGE = { icon: 'area' as IconName, label: '區域', color: '#7a6cf0' } // --primary

export function badgeKeyOf(item: {
  type: string
  place_category: string | null
  lodging_id?: string | null
}): BadgeKey {
  if (item.type === 'area') return 'area'
  // 住宿項目一律算住宿（取代原本的「住宿」膠囊），不受 Google 類型或手動修改影響
  if (item.lodging_id) return 'lodging'
  return categoryOf(item)
}

export function badgeOf(key: BadgeKey): { icon: IconName; label: string; color: string } {
  if (key === 'area') return AREA_BADGE
  return { icon: CATEGORY_ICONS[key], label: CATEGORY_LABELS[key], color: CATEGORY_COLORS[key] }
}

// 背景補抓用：只要類型欄位
export async function fetchPlaceCategory(
  placesLib: google.maps.PlacesLibrary,
  placeId: string,
): Promise<PlaceCategory> {
  const place = new placesLib.Place({ id: placeId })
  await place.fetchFields({ fields: ['primaryType', 'types'] })
  return categoryFromGoogleTypes(place.primaryType, place.types)
}
