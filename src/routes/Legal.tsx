import { useNavigate } from 'react-router-dom'
import Icon from '../components/Icon'

// 登入頁「登入即表示同意」指向的兩份文件。內容必須與 App 實際行為一致：
// 新增外部服務、改變資料存放或分享方式時要同步改這裡與 UPDATED。
const UPDATED = '2026 年 12 月 22 日'

type Section = { title: string; body: string[] }

const TERMS: Section[] = [
  {
    title: '這是什麼服務',
    body: [
      '「同行」是讓兩位旅伴一起編排行程、存放旅行文件與清單的工具，由個人開發維護，免費使用。',
      'App 內的訂房、訂票、叫車按鈕只會開啟對方的網站或 App。交易由你和該服務直接完成，與「同行」無關。',
    ],
  },
  {
    title: '帳號與旅伴',
    body: [
      '你可以用 Google 帳號或 Email 登入，並請自行保管帳號。',
      '拿到邀請碼的人可以加入旅程。加入後，兩人都能看到、修改和刪除這趟旅程的行程、文件與清單，請只把邀請碼給信任的人。',
    ],
  },
  {
    title: '使用時請注意',
    body: [
      '營業時間、路線、車程與時差來自第三方資料或系統推算，可能過期或有誤。出發前請以店家、航空公司與交通單位公布的資訊為準。',
      '提醒需要裝置有網路並允許通知，不保證一定準時送達。搭機、訂位等重要時間，請另外設定鬧鐘。',
      '服務可能中斷或停止，資料也可能遺失。機票、證件等重要檔案，請自行保留另一份。',
    ],
  },
  {
    title: '請不要這樣使用',
    body: ['上傳違法或侵害他人權利的內容、嘗試取得別人的旅程資料，或干擾服務運作。'],
  },
  { title: '條款更新', body: ['內容有變動時會更新這一頁與上方日期。更新後繼續使用，表示你同意新的內容。'] },
]

const PRIVACY: Section[] = [
  {
    title: '我們存了哪些資料',
    body: [
      '帳號：Email、顯示名稱與頭像網址。使用 Google 登入時由 Google 提供。',
      '旅程內容：行程、地點、備註、航班與住宿、訂位代號、清單、提醒，以及你上傳的檔案（可能包含機票與證件）。',
      '改動紀錄：誰在什麼時候改了什麼，用來通知旅伴。',
      '開啟提醒時：這台裝置的推播識別碼。',
    ],
  },
  {
    title: '誰看得到',
    body: [
      '只有同一趟旅程的成員。旅伴也看得到你的顯示名稱與頭像。',
      '開發者負責維護資料庫，技術上能存取資料，只會在排除問題時使用。資料不會出售，也不用於廣告。',
    ],
  },
  {
    title: '用到的外部服務',
    body: [
      'Supabase：登入、資料庫與檔案存放。',
      'Google 地圖：顯示地圖、搜尋地點與規劃路線。你搜尋的文字、地圖位置，以及行程中的地點會傳給 Google。',
      'Transit API（transit.ls8h.com）：查日本大眾運輸班次的非官方服務。查詢時會傳送起點與終點的座標、出發日期和時間，也會得知你的 IP 位址。',
      'Google Fonts 與 GitHub Pages：載入字型與 App 本身，會得知你的 IP 位址。',
      '瀏覽器的推播服務（例如 Google、Apple）：開啟提醒後用來傳送通知。',
    ],
  },
  {
    title: '你的位置',
    body: ['只有按下地圖上的定位按鈕時才會取得，用來在地圖上標示你在哪裡，不會存進資料庫。'],
  },
  {
    title: '存在你裝置上的資料',
    body: [
      '為了沒有網路時也能看，行程、清單與你下載的文件會存一份在這台裝置。',
      '登出時會全部移除。使用共用電腦時，請記得登出。',
    ],
  },
  {
    title: '刪除資料',
    body: [
      '行程、文件與清單可以在 App 內直接刪除。旅程的建立者刪除旅程時，內容與檔案會一併刪除。',
      '想刪除整個帳號，請向邀請你使用的人或開發者提出。',
    ],
  },
]

export default function Legal({ kind }: { kind: 'terms' | 'privacy' }) {
  const navigate = useNavigate()
  const sections = kind === 'terms' ? TERMS : PRIVACY
  return (
    <div className="flex h-full flex-col bg-bg" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
      <div className="flex flex-none items-center gap-2 border-b border-line px-3 py-2">
        <button
          type="button"
          onClick={() => navigate('/login')}
          aria-label="返回登入頁"
          className="flex h-10 w-10 flex-none items-center justify-center rounded-md text-ink-2 active:bg-surface-2"
        >
          <Icon name="back" size={19} />
        </button>
        <h1 className="text-lg font-bold">{kind === 'terms' ? '服務條款' : '隱私權政策'}</h1>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-10 pt-4">
        <p className="text-sm text-ink-3">最後更新：{UPDATED}</p>
        {sections.map((s) => (
          <section key={s.title} className="mt-5">
            <h2 className="text-base font-bold">{s.title}</h2>
            {s.body.map((p) => (
              <p key={p} className="mt-2 text-base leading-[1.75] text-ink-2">
                {p}
              </p>
            ))}
          </section>
        ))}
      </div>
    </div>
  )
}
