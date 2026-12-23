import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { config, type IconDefinition } from '@fortawesome/fontawesome-svg-core'
import '@fortawesome/fontawesome-svg-core/styles.css'
import {
  faMap,
  faFileLines,
  faSuitcaseRolling,
  faBell,
  faArrowLeft,
  faPlus,
  faGear,
  faChevronRight,
  faChevronDown,
  faStar,
  faClock,
  faLocationDot,
  faPersonWalking,
  faTrainSubway,
  faCar,
  faBus,
  faRightFromBracket,
  faMagnifyingGlass,
  faListUl,
  faLayerGroup,
  faLocationArrow,
  faLink,
  faArrowUpFromBracket,
  faCloud,
  faSlash,
  faCheck,
  faXmark,
  faPlaneUp,
  faBed,
  faIdCard,
  faTicket,
  faHeart,
  faBookmark,
  faPenToSquare,
  faTrashCan,
  faEllipsisVertical,
  faUpDownLeftRight,
  faWandMagicSparkles,
  faUsers,
  faCamera,
  faEnvelope,
  faUtensils,
  faMugSaucer,
  faMountainSun,
  faUmbrellaBeach,
  faHotTubPerson,
  faStore,
  faMasksTheater,
  faArrowsRotate,
  faDownload,
  faCircleInfo,
  faEye,
  faCircleMinus,
  faMinus,
  faPlaneDeparture,
  faHotel,
  faWineGlass,
  faIceCream,
  faPizzaSlice,
  faBowlFood,
  faTree,
  faWater,
  faCampground,
  faSeedling,
  faLandmark,
  faToriiGate,
  faMonument,
  faBuildingColumns,
  faPalette,
  faBagShopping,
  faGift,
  faGem,
  faSpa,
  faTent,
  faFerry,
  faBicycle,
  faCameraRetro,
  faPanorama,
  faBinoculars,
  faFlag,
  faCompass,
  faTriangleExclamation,
  faListCheck,
  faIndent,
  faOutdent,
  faCopy,
  faHeading,
  faThumbtack,
  faBoxArchive,
  faBoxOpen,
  faTag,
  faCalendarXmark,
  faChevronLeft,
  faKeyboard,
  faPaperclip,
  faLocationCrosshairs,
  faDiamondTurnRight,
  faRoute,
  faCircleDown,
  faGripVertical,
  faBullseye,
  faFolder,
  faFolderOpen,
  faNoteSticky,
  faClockRotateLeft,
} from '@fortawesome/free-solid-svg-icons'
import {
  faBookmark as faBookmarkReg,
  faHeart as faHeartReg,
  faStar as faStarReg,
  faSquare as faSquareReg,
  faCalendar as faCalendarReg,
} from '@fortawesome/free-regular-svg-icons'
import { faGoogle } from '@fortawesome/free-brands-svg-icons'

// 全域唯一圖示來源＝Font Awesome 6（免費版）。先前手繪 SVG 易畫歪、粗細不一，改用 FA 求一致。
// 改用 bundle 進來的 FA CSS（而非 FA 執行期注入 <style>），避免首屏圖示瞬間放大再縮回的閃爍。
config.autoAddCss = false

// name → solid（預設）＋ regular（僅 heart/star/bookmark：fill=false 時用空心線稿，fill 時實心強調）。
// bookmark 比照 Google 地圖「儲存」：未存＝空心、已存＝實心。
// key 是資料契約：bookmark_lists.icon 存的就是這些字串（見 src/lib/bookmarkLists.ts 的
// LIST_ICONS），故所有 key 不可更名或刪除；新增則安全。
type IconEntry = { solid: IconDefinition; regular?: IconDefinition }
const ICONS = {
  map: { solid: faMap },
  doc: { solid: faFileLines },
  bag: { solid: faSuitcaseRolling },
  bell: { solid: faBell },
  back: { solid: faArrowLeft },
  plus: { solid: faPlus },
  gear: { solid: faGear },
  chevR: { solid: faChevronRight },
  chevD: { solid: faChevronDown },
  star: { solid: faStar, regular: faStarReg },
  clock: { solid: faClock },
  warn: { solid: faTriangleExclamation },
  checklist: { solid: faListCheck },
  indent: { solid: faIndent },
  outdent: { solid: faOutdent },
  copy: { solid: faCopy },
  heading: { solid: faHeading },
  pin: { solid: faLocationDot },
  walk: { solid: faPersonWalking },
  train: { solid: faTrainSubway },
  car: { solid: faCar },
  bus: { solid: faBus },
  leave: { solid: faRightFromBracket },
  uncheck: { solid: faSquareReg }, // 取消全選用空框：實心勾號看起來像「全部勾選」
  search: { solid: faMagnifyingGlass },
  list: { solid: faListUl },
  layers: { solid: faLayerGroup },
  nav: { solid: faLocationArrow },
  link: { solid: faLink },
  upload: { solid: faArrowUpFromBracket },
  cloud: { solid: faCloud },
  cloudoff: { solid: faCloud }, // 實際以 layering（雲＋斜線）渲染，見下方特例
  check: { solid: faCheck },
  x: { solid: faXmark },
  plane: { solid: faPlaneUp },
  bed: { solid: faBed },
  id: { solid: faIdCard },
  ticket: { solid: faTicket },
  heart: { solid: faHeart, regular: faHeartReg },
  bookmark: { solid: faBookmark, regular: faBookmarkReg },
  edit: { solid: faPenToSquare },
  trash: { solid: faTrashCan },
  more: { solid: faEllipsisVertical },
  move: { solid: faUpDownLeftRight },
  google: { solid: faGoogle },
  sparkle: { solid: faWandMagicSparkles },
  users: { solid: faUsers },
  camera: { solid: faCamera },
  mail: { solid: faEnvelope },
  food: { solid: faUtensils },
  coffee: { solid: faMugSaucer },
  mountain: { solid: faMountainSun },
  beach: { solid: faUmbrellaBeach },
  onsen: { solid: faHotTubPerson },
  mall: { solid: faStore },
  ferris: { solid: faMasksTheater }, // FA6 免費無摩天輪；以「娛樂」面具代表此分類
  // 以下為設定頁 PWA 工具新增（純新增、無資料遷移）
  refresh: { solid: faArrowsRotate },
  download: { solid: faDownload },
  info: { solid: faCircleInfo },
  // 文件匣離線：預覽用眼睛、移除本機下載用減號；斜線雲只留給「真的離線了」（使用者 2026-12-16 選定）
  eye: { solid: faEye },
  minusCircle: { solid: faCircleMinus },
  minus: { solid: faMinus },
  // 提醒功能用
  planeDep: { solid: faPlaneDeparture },
  hotel: { solid: faHotel },
  // 書籤清單擴充圖示
  wine: { solid: faWineGlass },
  icecream: { solid: faIceCream },
  pizza: { solid: faPizzaSlice },
  bowl: { solid: faBowlFood },
  tree: { solid: faTree },
  water: { solid: faWater },
  camp: { solid: faCampground },
  seedling: { solid: faSeedling },
  landmark: { solid: faLandmark },
  torii: { solid: faToriiGate },
  monument: { solid: faMonument },
  museum: { solid: faBuildingColumns },
  palette: { solid: faPalette },
  shopping: { solid: faBagShopping },
  gift: { solid: faGift },
  gem: { solid: faGem },
  spa: { solid: faSpa },
  tent: { solid: faTent },
  ferry: { solid: faFerry },
  bicycle: { solid: faBicycle },
  cameraRetro: { solid: faCameraRetro },
  panorama: { solid: faPanorama },
  binoculars: { solid: faBinoculars },
  flag: { solid: faFlag },
  compass: { solid: faCompass },
  // 清單（Keep 化）新增。注意 pin 已被地圖的 faLocationDot 佔用，釘選另取名 pinned。
  pinned: { solid: faThumbtack },
  archive: { solid: faBoxArchive },
  unarchive: { solid: faBoxOpen },
  // 書籤分組：分組實作上就是 items.tags，比照 Notion 多選標籤用 tag；bookmark 留給書籤本體
  tag: { solid: faTag },
  // 2026-12 圖示語意整理：一個概念一個圖，優先比照 Google 地圖、其次 Notion
  unschedule: { solid: faCalendarXmark }, // 移出這天
  // 改排日期：空心日曆，和「移出這天」的實心日曆叉叉分得開（使用者 2026-12-16 選定；取代四向箭頭）
  calendar: { solid: faCalendarReg },
  locate: { solid: faLocationCrosshairs }, // 我的位置（Google 地圖定位鈕）
  directions: { solid: faDiamondTurnRight }, // 導航（Google 地圖「路線」鈕）
  route: { solid: faRoute }, // 路線顯示、交通、自訂交通
  saved: { solid: faCircleDown }, // 已下載到這台／下載供離線使用
  grip: { solid: faGripVertical }, // 拖曳握把（Notion ⋮⋮）
  area: { solid: faBullseye }, // 區域（圈範圍）
  folder: { solid: faFolder }, // 文件分類「其他」
  folderOpen: { solid: faFolderOpen }, // 變更文件分類
  note: { solid: faNoteSticky }, // 備忘錄（與「編輯」動作分開）
  history: { solid: faClockRotateLeft }, // 過往旅程
  chevL: { solid: faChevronLeft }, // 月曆上一個月
  keyboard: { solid: faKeyboard }, // 錶盤切換成直接打字
  attach: { solid: faPaperclip }, // 住宿卡「查看訂房單」
} satisfies Record<string, IconEntry>

export type IconName = keyof typeof ICONS

interface IconProps {
  name: IconName
  size?: number // 像素高度（寬度依字形比例，預設 22）
  fill?: boolean // true=實心 solid；false 且該圖示有線稿版時=regular（預設 false）
  className?: string
}

export default function Icon({ name, size = 22, fill = false, className }: IconProps) {
  // 只設 fontSize：FA 的 svg 高度=1em、寬度依 viewBox 比例自動，避免強制等寬高把非方形圖示壓扁
  const style = { fontSize: `${size}px` }

  // cloudoff 特例：FA6 免費無 cloud-slash，用 layering 疊「雲＋斜線」表達離線
  if (name === 'cloudoff') {
    return (
      <span className={`fa-layers ${className ?? ''}`} style={style} aria-hidden="true">
        <FontAwesomeIcon icon={faCloud} />
        <FontAwesomeIcon icon={faSlash} />
      </span>
    )
  }

  const entry: IconEntry = ICONS[name]
  const def = fill ? entry.solid : (entry.regular ?? entry.solid)
  return <FontAwesomeIcon icon={def} className={className} style={style} />
}
