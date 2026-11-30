# 本機 Supabase 後端安裝與操作

此專案已串接真正的 PostgreSQL、Auth、Storage、Realtime 與檔案驗證 Edge Function。首頁仍使用既有水晶球；瀏覽首頁不會建立匿名帳號。所有正式配對、抽籤、猜測與揭曉由後端保存及授權。

## 1. 需求

- Node.js 22 以上、npm、已啟動 Linux containers 的 Docker Desktop。
- 實測環境：Windows、Node 24.19、Docker 29.9.2、Supabase CLI 3.4.0、PostgreSQL 17。
- 54320–54324 等 Supabase 預設本機連接埠、5173 前端連接埠可使用。
- 第一次啟動會下載 Docker images，需要網路與數 GB 可用空間。CLI 與 SDK 已列入 lockfile，不需要全域安裝 Supabase 或在 Windows 安裝 Deno。

本版 CLI 產生的是 `supabase/config.jsonc`。不要另外建立互相衝突的 `config.toml`。CLI 3 的 `db reset`、`migration up`、`gen types` 預設使用本機；舊版文件的 `--local` 不適用本次安裝版本。

## 2. 初次啟動

在專案根目錄執行：

Windows 若已經啟動此專案，請先在各服務終端按 Ctrl+C，停止 Vite dev／preview 與 `backend:functions`，再執行 `npm ci`。重新安裝會重建 `node_modules`；仍在執行的 Vite 會鎖住 Rolldown 原生 `.node` 檔案，Functions runner 也可能鎖住 Supabase CLI 執行檔，造成 `EPERM unlink`。完成安裝後再依下列步驟啟動服務。

```powershell
npm ci
npm run backend:start
npm run backend:env
npm run backend:types
```

`backend:start` 啟動本專案的 Docker stack，第一次會自動套用 migrations。為減少本機負擔，啟動腳本不開 Analytics、Vector、ImgProxy、Supavisor；Auth、DB、API、Storage、Realtime、Studio、Mailpit、Edge Runtime 均保留。

`backend:env` 從正在執行的本機 stack 讀取設定，寫入：

| 檔案 | 用途 |
|---|---|
| `.env.local` | `VITE_SUPABASE_URL`、`VITE_SUPABASE_PUBLISHABLE_KEY`，僅公開連線設定 |
| `.context/backend/local-config.json` | 本機整合測試與維護需要的伺服器設定，已忽略、不進 bundle、不輸出金鑰 |
| `.env.example` | 可提交的公開環境變數範本，不含真實私密金鑰 |

另一個終端啟動圖片驗證服務，並保持執行：

```powershell
npm run backend:functions
```

第三個終端啟動前端：

```powershell
npm run dev -- --port 5173 --strictPort
```

環境變數變更後須重新啟動 Vite；production preview 須重新 build。

| 服務 | 位址 |
|---|---|
| 網站 | http://127.0.0.1:5173 |
| Data/Auth/Storage/Functions API | http://127.0.0.1:54321 |
| Studio | http://127.0.0.1:54323 |
| Mailpit 本機收信匣 | http://127.0.0.1:54324 |
| PostgreSQL | `127.0.0.1:54322`，本機預設 `postgres` database/user/password |

未設定後端時，水晶球仍可探索；房間入口會明示尚未設定，不會假裝保存成功。圖片提交需要 `media-commit` function；僅啟動 PostgreSQL 無法略過檔案驗證。

## 3. 實際操作

1. 首頁探索七種物件，點「創建房間」會帶入最後選擇的玩法；也可在建立表單改選。填暱稱、活動名稱、人數、預算與日期，確認揭曉規則。
2. 分享房主頁的邀請碼／邀請連結。朋友使用自己的瀏覽器身分加入。測多人時使用不同瀏覽器或瀏覽器個人資料；同一個瀏覽器的不同分頁通常共用同一登入身分。
3. 房主鎖定至少 2 人的名單。未滿額須明確確認；鎖定後不能增減成員。
4. 天堂地獄立即進入抽籤，每人取得自己的實體禮物 H/D 標籤，按鈕或已授權的手機搖晃觸發伺服器揭開兩個結果。重整不會重抽。
5. 其他玩法先收集自己的願望，再由房主產生正式配對。小天使模式可選擇略過偏好收集。送禮者只取得自己的對象與允許的線索。
6. 房主開始準備階段後，可提交願望猜測、選擇匿名商品、標記禮物準備完成。交換階段仍保密，可猜送禮者。
7. 房主按「正式揭曉所有結果」才公開配對與答案。文字類猜測由收禮者確認正誤；願望池與猜小天使由後端判定。
8. 「我的活動」列出進行中、已揭曉、已封存、已取消的持久化房間。原房間連結與已保存進度在重整、房主關頁後仍可恢復。

2 人活動的配對在邏輯上可推知，介面會提醒。暱稱、房間代碼都不是身分復原憑證。

## 4. 訪客與 Email OTP

- 只有主動建立／加入房間才會在沒有 session 時登入匿名訪客；已有 session 會沿用。
- 訪客可在「綁定 Email」輸入信箱，從 Mailpit 取得六位驗證碼。這是本機收信，不會寄到外部網際網路信箱。
- 匿名升級使用 `updateUser` + Email Change OTP，保留原 Auth user UUID、房間成員與進度。
- 已綁定帳號可在另一個瀏覽器以同一 Email OTP 登入並恢復房間。
- 訪客清除瀏覽器資料或登出可能永久失去身分。新訪客不會因暱稱／邀請碼相同而取得舊進度。既有不同帳號不自動合併，也不轉移房間。

## 5. 畫作與圖片

- 畫板邏輯尺寸固定 800×500、白底，使用 Pointer Events 支援滑鼠、觸控筆與觸控。筆色、粗細、橡皮擦、復原、重做、清空均可用。
- 筆畫 JSON 在編輯後約 900 ms 自動儲存，請等到「已儲存至伺服器」再關閉瀏覽器。網路失敗不會顯示已保存。
- 提交會依序完成儲存佇列、匯出相同版本的 PNG、上傳、伺服器解碼驗證及正式提交。送禮者只取得 PNG，不取得答案或原始筆畫。
- 舊分頁儲存會收到 `REVISION_CONFLICT`。未同步內容仍保留，須自行確認重新載入；可先下載此頁 PNG。
- 願望商品先儲存草稿取得 item ID，才能上傳圖片。瀏覽器會縮圖，Edge 仍會獨立檢查檔頭、實際解碼、尺寸及內容，重新編碼清除 EXIF／作者資料。
- 私有 buckets：`drawings` 2 MiB/PNG；`wishlist-images` 與 `gift-images` 5 MiB/PNG/JPEG/WebP。伺服器解碼上限 4,194,304 pixels、單邊 4096；畫作須為 800×500 且有墨跡。
- 客戶端不可覆寫、搬移、刪除、list 或建立 signed URL。授權下載使用 session + Blob URL；取消房間不會公開秘密。
- 商品 URL 僅保存有效 HTTP(S) 網域連結，不抓取任意網站、不產生爬蟲或商品代理服務。國際化網域由瀏覽器轉成 punycode；本版不接受 IP/localhost 商品 URL。

## 6. 測試

先啟動本機 stack、寫入 env、啟動 `backend:functions`，再執行：

```powershell
npm run typecheck
npm run lint
npm run build
npm run test:backend:db
npm run test:backend:api
npm run test:backend:ui
$env:SNOW_GLOBE_HARDWARE_GPU='1'
npm test
npm run test:production
```

`test:production` 需要另一個終端執行 `npm run preview -- --port 4173 --strictPort`。首頁測試保留既有旋轉、聚焦、遮擋與手機驗收；Windows 的 GPU 參數沿用原專案設定。

後端測試使用真實 SDK/Auth、PostgreSQL、Storage、Mailpit、Realtime 與 Edge，建立虛構帳號／房間，沒有以 mock 或 service_role 冒充一般玩家。API/維護腳本限制本機位址，測試不會自動 reset DB。SQL pgTAP 在 transaction 中 rollback。

結果保存在 `artifacts/backend/`：`api-results.json`、`extended-results.json`、`ui-results.json`、SQL 測試輸出與桌面／手機截圖。API 測試中的特權 PG 連線只用於結構、固定測試時鐘、約束及白箱不變量檢查。

## 7. 重建、更新與停止

一般更新新 migrations：

```powershell
npm exec --no -- supabase migration up
npm run backend:types
```

需要清空**本機**帳號、活動、進度、Storage metadata 時，才執行：

```powershell
npm run backend:reset -- --confirm-local-data-loss
npm run backend:env
npm run backend:types
```

Reset 是破壞性測試操作；不要拿來作為平常啟動或重新連線的方法。有自己要保留的本機活動時先備份 DB 與 Storage 實體檔案。所有 migrations 位於 `supabase/migrations/`，seed 不建立假正式玩家或預設密碼帳號。

正常停止先在 function/Vite 終端按 Ctrl+C，再執行 `npm run backend:stop`；保留 Docker 的本機持久化資料供下次啟動，勿自行刪除專案 volumes。

## 8. 檔案補償清理

```powershell
npm run backend:cleanup
# 預設 dry run，只顯示數量
npm run backend:cleanup -- --apply
```

只清理已過期 pending、abandoned，以及超過 24 小時且無引用的舊 committed 物件；每批最多 100 個。伺服器先持有房間鎖重新檢查引用並撤銷可提交狀態，再以 Storage API 刪除檔案，最後記錄 `deleted_at`。正式引用的 PNG 不清除。批次失敗可安全重試，不直接 DELETE `storage.objects`。此維護腳本僅允許本機，尚未設定自動排程。

## 9. 正式部署前由使用者設定

本次沒有建立 hosted project、link 遠端、db push 或部署到 Vercel。正式部署仍須設定實際 SMTP/OTP、HTTPS callbacks、匿名登入防濫用/CAPTCHA、限流、Edge secrets/CORS、DB/Storage 備份、配額與保存政策。前端只放公開 URL/key，絕不能加入 `VITE_*SERVICE_ROLE*` 或 secret key。SPA hosting 需 rewrite `/room/:id` 等路由到 `index.html`。

目前 `media-commit` 在 gateway 設為 `verify_jwt:false`，因為函式會自行透過 Auth `getUser(token)` 驗證新式 JWT；沒有 token 或驗證失敗會拒絕，不能移除此驗證。正式環境需設定 `APP_ORIGINS` 並依實際 Supabase Functions gateway 版本確認 JWT 設定。

官方文件：[本機開發](https://supabase.com/docs/guides/local-development)、[Migrations](https://supabase.com/docs/guides/local-development/database-migrations)、[匿名身分升級](https://supabase.com/docs/guides/auth/auth-anonymous)、[Storage 存取控制](https://supabase.com/docs/guides/storage/security/access-control)。
