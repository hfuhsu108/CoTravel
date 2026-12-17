import TripHeader from '../TripHeader'

// 地圖分頁的浮層頂列：只負責浮在地圖上方的定位，內容與其他分頁共用 TripHeader（旅程名切換、頭像、最近改動）。
export default function MapTopBar() {
  return (
    <div
      className="pointer-events-none absolute inset-x-0 top-0 z-30 px-3"
      style={{ paddingTop: 'calc(env(safe-area-inset-top) + 12px)' }}
    >
      <div className="pointer-events-auto">
        <TripHeader variant="floating" />
      </div>
    </div>
  )
}
