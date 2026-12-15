# CoTravel 交接（2026-12-15 第五輪：Codex 第四輪餘項＋地圖標記改版）

依據：`records/2026-12-15-Codex-第四輪修正驗證結果.md`（13 項：8 通過、4 部分、1 未通過）。
狀態：已改檔、tsc＋vite build 通過；**未 commit、未部署、未真機實測**。

## 1. 定案

| 項目 | 裁示 | 來源 |
|---|---|---|
| 已排入行程地點的標記樣式 | 「清單色+清單圖示。如果是已經排入的清單顏色就深一點，未排入的就淡一點」 | A 使用者原話（AskUserQuestion 自填） |
| 編號位置 | 「中間有icon的，然後數字放旁邊」 | A 使用者原話 |
| 已通知提醒的刪除 | 維持直接刪除 | B AskUserQuestion 選定 |
| 交付方式 | 「一次做完再交付」 | A 使用者原話 |
| 書籤愛心 | 「用現成的」——另由圖示盤點提出替代方案再裁 | A 使用者原話 |
| 加深 85%／調淡 72%、圓圈 34／28px、編號右上 | 模型判斷（使用者未表態） | C |
| 書籤圖示 | 「方案a」＝書籤 faBookmark（未存空心、已存實心）、分組 faTag（已實作） | A 使用者原話 |
| 圖示選用原則 | 「icon的語意盡量接近google map的，其次選用接近notion語意的」 | A 使用者原話 |
| 盤點其餘建議重排版（#3、#5–#20） | 照表全部做 | B 按鈕選定 |
| #21 分組圖示去重、#22 淡色 marker 對比 | 暫緩（前者需先定舊資料策略，後者待真實地圖目視） | C |

## 2. 本輪改動

| Codex 項 | 改法 | 檔案 |
|---|---|---|
| 1 清單連續修改漏送 | 根因：輸入框每打一字即寫本機草稿，前一筆成功時草稿≠送出值而不清，「已存值」只在無草稿時同步→停在最初值→改回原值被誤判未改。`drafts.ts` 新增「最後確認成功值」（`getConfirmed`），比對、退回、捨棄都以它為準；有較新一筆排隊時舊失敗不退回也不報錯 | `src/lib/drafts.ts`、`src/components/checklists/ChecklistDetail.tsx` |
| 7 時間重試後殘留錯誤 | 外層回填合法值時重新判定無效狀態 | `src/components/ui/Time24Field.tsx` |
| 6／13 縮圖焦點 | 點縮圖先把焦點交給名稱鈕再開詳情 | `src/components/map/BookmarkListSheet.tsx` |
| 9 已通知直接刪除 | 不改（定案維持直接刪除，列為刻意例外） | — |
| 地圖標記 | 水滴改圓圈＋中間實心清單圖示；已排入加深並在右上掛編號，書籤調淡 | `src/components/map/TripMap.tsx` |
| 圖示盤點 #1、#2、#4（方案 A） | 書籤本體 6 處 heart→bookmark、分組 4 處 bookmark→tag、`DEFAULT_LIST_ICON`→bookmark；`Icon.tsx` 加 bookmark regular 與 tag 鍵。Logo 品牌愛心與 LIST_ICONS 的 heart 保留 | `Icon.tsx`、`bookmarkLists.ts`、`ListPickerSheet.tsx`、`PlaceSearch.tsx`、`PoiPopup.tsx`、`DaySidebar.tsx`、`BookmarkDetailSheet.tsx`、`BookmarkListSheet.tsx` |

| 圖示盤點 #3、#5–#18、#20 | `Icon.tsx` 新增 unschedule／locate／directions／route／saved／grip／area／folder／folderOpen／note／history。旅程 pin→bag；導航 nav→directions；我的位置→locate；路線開關、自訂交通、交通標題→route；行程警示 clock→warn；「已下載」與「下載供離線」cloud→saved；握把 move→grip；複製邀請碼、複製景點→copy；區域 layers→area；變更分類→folderOpen；分類「其他」→folder；備忘錄 edit→note；過往旅程→history；分組選單圖示格加 fill。#19 經核對已是 Notion 式（chevD 收合時旋轉 -90°），不改；`DocsTab:520` 雲＝線上狀態，報告誤列，不改 | 約 25 檔 |


## 2b. 第六輪（依 `records/2026-12-15-Codex-同行第五輪修正與圖示覆核.md`，使用者「全部照這個方向改」）

| 項目 | 改法 | 檔案 |
|---|---|---|
| 清單存好仍顯示舊失敗 | 錯誤記下來源欄位 key；同欄位存成功、改回已存、捨棄時只清自己的錯誤 | `ChecklistDetail.tsx` |
| 分組選擇器報讀代碼 | 40 圖示、10 色票加中文名（`LIST_ICON_LABELS`／`LIST_COLOR_LABELS`）＋`aria-pressed`、`role="group"` | `bookmarkLists.ts`、`ListsPanel.tsx` |
| 連結文件備忘錄失去型別 | 比照 `LinkedDocs` 顯示便利貼＋「· 備忘錄」 | `DocLinkSheet.tsx` |
| 淡色 marker 圖示看不清（原 #22） | `readableOn()` 依底色在白與 `--ink` 取對比高者；marker、預覽徽章、色票勾號共用。`tmp/contrast.mjs` 實測 30 組最低 4.04∶1 | `bookmarkLists.ts`、`TripMap.tsx`、`ListsPanel.tsx` |
| 複製邀請碼失敗無回饋 | 顯示「複製失敗，請手動輸入這 6 碼」 | `InviteCodeCard.tsx` |
| 展開鈕缺狀態 | 補 `aria-expanded`（過往旅程另補對象名） | `LinkedDocs.tsx`、`GroupHeader.tsx` |

## 3. 待辦

- 圖示盤點報告：`docs/tasks/2026-12-15-圖示盤點與建議.md`（待使用者逐條裁決）
- 真機／登入後實測：地圖標記、清單連改、時間重試、縮圖 Esc
