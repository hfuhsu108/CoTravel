import TripHeader from '../TripHeader'

// 地圖分頁的浮層頂列：內容與其他分頁共用 TripHeader（旅程名切換、頭像、最近改動）。
// 浮在地圖上的定位外框由 TripHeader 的 floating 版自己包，面板才能留在外框外、以整個地圖區為底升起。
// 必須放在地圖區的 relative 容器內。
export default function MapTopBar() {
  return <TripHeader variant="floating" />
}
