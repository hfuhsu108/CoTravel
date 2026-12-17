import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { updateItem } from '../../lib/itinerary'
import { deepenForContrast } from '../../lib/bookmarkLists'
import { badgeKeyOf, badgeOf } from '../../lib/placeCategory'
import Icon from '../Icon'

// 地點照片：Places API (New) 的照片網址內含 photo name，Google 明訂不可快取且會過期，
// 存進 DB 的舊網址日後會 404，瀏覽器就改顯示 alt 文字（地名）。
// 這裡載入失敗時用 google_place_id 重抓一張新網址並寫回 DB；仍失敗就顯示 fallback 佔位。

interface PhotoItem {
  id: string
  photo_url: string | null
  google_place_id: string | null
}

// 詳情頁沒有照片時的頂部（Codex 2026-12-17）：原本 210px 斜紋佔位只重複地名、把內容往下推。
// 改成約 96px 的類型色帶＋類型圖示，返回鈕（頂部 14～54px）仍放得下
export function NoPhotoHero({ item }: { item: { type: string; place_category: string | null; lodging_id?: string | null } }) {
  const { icon, color, label } = badgeOf(badgeKeyOf(item))
  return (
    <div
      className="flex items-center justify-center"
      style={{
        height: 'calc(env(safe-area-inset-top) + 96px)',
        paddingTop: 'env(safe-area-inset-top)',
        background: `color-mix(in srgb, ${color} 16%, var(--surface))`,
      }}
    >
      <span
        className="flex h-12 w-12 items-center justify-center rounded-full text-white shadow-1"
        style={{ background: deepenForContrast(color, '#ffffff') }}
        aria-label={label}
        role="img"
      >
        <Icon name={icon} size={22} fill />
      </span>
    </div>
  )
}

// 同一個地點在多處同時渲染（卡片、小卡、詳情）時只查一次
const refreshing = new Map<string, Promise<string | null>>()

async function fetchFreshPhoto(placeId: string): Promise<string | null> {
  const maps = (window as { google?: typeof google }).google?.maps
  if (!maps?.importLibrary) return null // 地圖腳本尚未載入（例：離線）→ 不重抓
  const lib = (await maps.importLibrary('places')) as google.maps.PlacesLibrary
  const place = new lib.Place({ id: placeId })
  await place.fetchFields({ fields: ['photos'] })
  return place.photos?.[0]?.getURI({ maxWidth: 400 }) ?? null
}

function refreshPhoto(item: PhotoItem): Promise<string | null> {
  const placeId = item.google_place_id as string
  let p = refreshing.get(placeId)
  if (!p) {
    p = fetchFreshPhoto(placeId)
      .then((url) => {
        // 寫回失敗不影響這次顯示，下次載入失敗會再重抓
        if (url) void updateItem(item.id, { photo_url: url }).catch((e) => console.warn('[PlacePhoto] 照片網址寫回失敗', e))
        return url
      })
      .catch((e) => {
        console.warn('[PlacePhoto] 重新取得照片失敗', e)
        return null
      })
    refreshing.set(placeId, p)
  }
  return p
}

export default function PlacePhoto({
  item,
  alt,
  className,
  style,
  fallback,
  overlay,
}: {
  item: PhotoItem
  alt: string
  className?: string
  style?: CSSProperties
  fallback: ReactNode
  overlay?: ReactNode // 只在真的顯示照片時一起渲染（例：類型角標）；無照片時由 fallback 自己呈現
}) {
  const [src, setSrc] = useState(item.photo_url)
  const [failed, setFailed] = useState(false)
  const [retried, setRetried] = useState(false)
  const [pending, setPending] = useState(false)

  useEffect(() => {
    setSrc(item.photo_url)
    setFailed(false)
    setRetried(false)
    setPending(false)
  }, [item.photo_url])

  if (!src || failed || pending) return <>{fallback}</>

  return (
    <>
    <img
      src={src}
      alt={alt}
      className={className}
      style={style}
      onError={() => {
        if (retried || !item.google_place_id) {
          setFailed(true)
          return
        }
        setRetried(true)
        setPending(true)
        void refreshPhoto(item).then((url) => {
          setPending(false)
          if (url && url !== src) setSrc(url)
          else setFailed(true)
        })
      }}
    />
    {overlay}
    </>
  )
}
