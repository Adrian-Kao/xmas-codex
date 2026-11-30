# Supabase 後端實作報告

日期：2026-11-30（Asia/Taipei）。依 `markdowns/XMAS_CODEX_BACKEND_SPEC.md` 實作，操作範圍僅為本機專案與本機 Supabase；沒有操作正式遠端資料庫或部署網站。

## 完成成果

已建立 Docker Supabase、20 張私有業務表、1 張安全同步表、七種玩法 RPC、Email OTP／訪客身分、持久化房間與歷史、私有圖片驗證／儲存、Canvas JSON＋PNG，以及實際串接的前端頁面。

原專案為 React 19＋TypeScript＋Vite，首頁使用 Three.js 自建場景與旋轉控制。新增路由沿用既有 App，以 lazy import 載入房間程式；本次後端工作未替換場景模型、玻璃、鏡頭、旋轉控制或空間 picking。首頁只接上「我的活動」、加入／創建房間導向，以及最後選擇的玩法。依使用者較新的指示，沒有恢復先前移除的玩法介紹面板。

本機資料庫已從零重放全部七份 migrations；驗證資料均為虛構帳號及活動。一般玩家測試走真實 Supabase SDK/JWT，沒有用 service_role 模擬一般玩家權限。

## 檔案與 migration 順序

| 檔案／目錄 | 內容 |
|---|---|
| `supabase/config.jsonc` | CLI 3 本機設定、僅公開 public schema、匿名 Auth、Email OTP、Edge 設定 |
| `20261130030000_schema.sql` | enums、20 張私有表、索引、19 個同房複合 FK、同步表、預設拒絕權限 |
| `20261130030100_helpers.sql` | 成員／房主驗證、鎖、輸入驗證、CSPRNG 配對、私有 DTO builders |
| `20261130030200_rooms.sql` | profile、建立／加入／列表、設定 CAS、成員管理、鎖定、配對、取消／封存 |
| `20261130030300_wishes_assignments.sql` | 六種願望、畫作 JSON、提交／撤回、指定線索、匿名池、猜測、準備狀態 |
| `20261130030400_draw_reveal.sql` | 天堂地獄雙抽、禮物標籤、交換、正式揭曉、正誤確認、歷史 |
| `20261130030500_media_storage.sql` | 私有 buckets、upload reservation、驗證 lease、commit、清理、Storage Policies、Realtime |
| `20261130030600_revision_and_inputs.sql` | 每房暱稱、單點畫筆、商品圖片 CAS 版本更新、URL port 驗證 |
| `supabase/functions/media-commit/index.ts` | 驗證真實 JWT、解碼圖片、去除 metadata、受控提交 |
| `supabase/templates/otp.html`、`seed.sql` | 本機六位 OTP 郵件；seed 不建立預設使用者或正式遊戲資料 |
| `src/types/` | 從本機 DB 生成的 public/RPC types，以及安全 Room/Game DTO discriminated unions |
| `src/lib/`、`src/services/`、`src/hooks/` | Supabase session、凍結身分的 RPC、各玩法 service、Realtime＋polling 恢復 |
| `src/Root.tsx`、`src/pages/` | 建立、加入、帳號、我的活動、lobby、各階段任務與歷史 |
| `src/components/DrawingCanvas/`、`src/components/backend/` | 可恢復畫板、願望表單、私有圖片下載、錯誤提示 |
| `scripts/backend-*.mjs`、`generate-database-types.mjs`、`cleanup-media.mjs` | 本機啟停／重建／env、型別生成、Storage API 補償清理 |
| `supabase/tests/database/`、`scripts/verify-backend*.mjs`、`tests/backend-ui.spec.ts` | pgTAP、真實 API／權限／併發、獨立瀏覽器整合測試 |

所有 SQL 檔案位於 `supabase/migrations/`。新增的 exposed functions 在同一交易完成權限設定；SECURITY DEFINER 函式固定空 search_path 並使用 qualified names。

## 最終資料關係

```mermaid
erDiagram
  auth_users ||--|| profiles : identity
  profiles ||--o{ rooms : hosts
  profiles ||--o{ room_members : joins
  rooms ||--|{ room_members : roster
  rooms ||--|| room_sync : safe_revision
  room_members ||--|| member_progress : progress
  rooms ||--o{ assignments : allocates
  room_members ||--o{ assignments : giver_receiver
  room_members ||--o| wishes : private_wish
  wishes ||--o| zhuyin_clues : clue
  wishes ||--o| emoji_clues : clue
  wishes ||--o| keyword_clues : clue
  wishes ||--o| secret_santa_preferences : preferences
  wishes ||--o{ wishlist_items : products
  wishes ||--o| drawings : strokes_png
  assignments ||--o| guesses : outgoing_guess
  room_members ||--o| sender_guesses : incoming_sender_guess
  room_members ||--o{ gifts : supplies
  gifts ||--|| draw_results : preallocated
  room_members ||--o{ draw_results : draws
  rooms ||--o{ room_events : history
  room_members ||--o{ media_uploads : reservation
  media_uploads ||--o| storage_objects : private_file
  profiles ||--o{ request_keys : idempotency
  auth_users ||--o{ rate_limits : join_attempts
```

除 Auth/profile 身分鍵外，遊戲對象均使用房間內的 member UUID。同房關聯以 `(room_id,id)` 複合 FK 約束；`draw_results` 額外約束 gift_type。媒體的多型 resource ID 由受控 RPC 再驗證房間、擁有者、階段及 revision，不開放直接寫入。刪除 Auth user／成員不會 cascade 抹除活動歷史。

## RPC 與前端對照

| 操作／service | Public RPC |
|---|---|
| 身分 `auth.service` | Auth SDK anonymous/Email OTP、`ensure_profile` |
| 房間 `room.service` | `create_room`、`join_room`、`get_room_state`、`get_my_rooms`、`update_room_settings` |
| lobby／管理 | `set_member_ready`、`leave_room`、`remove_member`、`lock_room`、`extend_wish_deadline`、`cancel_room`、`archive_room` |
| 願望 `wish.service` | `get_my_wish`、`save_wish`、`submit_wish`、`withdraw_wish` |
| 畫板 `drawing.service` | `save_drawing`；透過媒體流程正式提交，`finalize_drawing` 不允許自我驗證 |
| 配對／任務 `assignment.service` | `generate_assignments`、`start_preparing`、`get_my_assignment`、`get_my_target_clue`、`get_anonymous_wishlist`、`mark_assignment_viewed`、`mark_gift_ready` |
| 猜測 `guess.service` | `submit_guess`、`submit_sender_guess` |
| 天堂地獄 `heavenHell.service` | `get_my_gift_labels`、`update_my_gift`、`get_draw_status`、`get_my_draw_results`、`draw_heaven_hell` |
| 交換／歷史 `reveal.service` | `begin_exchange`、`mark_exchanged`、`reveal_results`、`get_room_history`、`confirm_guess_accuracy`、`mark_reveal_viewed` |
| 媒體 `media.service` | `reserve_media_upload`、`get_my_upload`、`get_media_access`、`abandon_media_upload`、`commit_media_upload`；Edge 驗證後才可 commit |
| 僅伺服器 | `backend_begin_media_commit`、`backend_commit_media`、`backend_cleanup_media`、`backend_finish_cleanup`；拒絕 anon／authenticated 執行 |

一般 client RPC 僅授予 authenticated。沒有 JWT 的 public API key 不能呼叫；匿名登入後的訪客是 authenticated user。各 API 都重新驗證 Auth、active membership，管理操作額外驗證房主。

## 七種玩法與狀態

| 玩法 ID | 已實作且實測的流程 |
|---|---|
| `heaven-hell` | waiting → lock 時產生各 N 個 H/D 禮物及兩套獨立分配 → drawing → 交易原子揭開自己兩份結果 → exchange → reveal；N=2/3/8/50 全員併發、連點及重試皆固定 |
| `zhuyin` | 1–20 個合法短注音 token＋私有答案 → 提交 → derangement → 指定送禮者讀注音／可選提示 → 文字猜測 → 揭曉與收禮者確認 |
| `emoji` | 短 Unicode Emoji 序列，支援 ZWJ／膚色／旗幟 → 同上；實測 `☕👍🏽👨‍👩‍👧‍👦🇹🇼` |
| `keyword` | 恰好三個非空、不同且不等於答案的關鍵字 → 配對／猜測 → 揭曉；三個獨立瀏覽器完成端到端流程與斷線恢復 |
| `secret-santa` | 可先提交偏好，或鎖定後直接配對；送禮者只知道自己的小主人；偏好不在全體揭曉歷史廣播；可猜小天使 |
| `anonymous-wishlist` | 每人 1–3 商品、HTTP(S) URL、選填價格／圖片 → 鎖定後匿名混池 → 選 item 猜對象願望 → 正式揭曉後由後端判定 owner 是否等於指定 receiver |
| `draw-wishlist` | 白底 800×500 Canvas → JSON CAS 自動存檔／恢復 → 同版本 PNG 上傳、實際解碼與正式提交 → 指定送禮者只讀 locked PNG → 文字猜測／揭曉 |

配對使用 pgcrypto 隨機 bytes、消除 modulo bias 的抽樣、Fisher–Yates 及拒絕固定點的重抽；不是只產生單一循環的 Sattolo。資料庫 unique/check/FK 與每房 row lock 保證每人一送一收、不自配、不重複。天堂／地獄的分配在 lock 時保存，抽取時只揭開已分配結果，最後一人不會無禮可抽。

`revealing` 只代表交換階段。只有 `revealed_at IS NOT NULL` 才可取得全體配對、答案及正誤。取消後封存仍只有 summary，不會因 archived 而解密。文字正誤限實際收禮者確認；願望池與小天使正誤由後端計算。

## 匿名性與權限

- `app_private` 不暴露在 Data API，所有業務表啟用 RLS 並撤回 client 直接存取；沒有可拿全體原始資料的 client view。
- 房主也只取得自己的 outgoing assignment／允許的 target clue；不提供「指定另一個 member 取答案」的 RPC。
- 匿名池只有商品 DTO，沒有 owner/member/wish/auth IDs、暱稱或提交時間；以隨機 UUID 排序，指定對象 clue 只回 `{mode}`。
- 客戶端不會先抓答案再隱藏。自己的 wish DTO 與送禮者 clue DTO 分開；PNG 不包含真正答案。
- join 失敗使用交易內 error DTO，保留每身分每分鐘 20 次嘗試的計數，不因 raise rollback 而失效。
- create request_id 以身分＋operation 唯一，payload 不同不得重用；併發重試僅建立一間房。
- wish/drawing/settings/guess 使用 expected revision；商品圖片提交也更新 wish revision。舊分頁不能靜默覆寫新草稿。
- RPC request 凍結當下 token；畫板佇列額外綁定原 user UUID，切換帳號後不會把未送出的畫作寫到另一個身分。
- Realtime 僅發布 `public.room_sync(room_id,revision)`，RLS 限同房 active member。訂閱前明確設定 session JWT；通知後重取安全 DTO。提供 6 秒 polling、focus／online／visibility 恢復。

## 媒體完整流程

1. 伺服器確認 resource、phase、owner 與 revision，產生 15 分鐘 pending reservation。每身分最多 5 筆有效 pending、每小時最多 30 筆 reservation，檔案大小另由 bucket 限制。
2. client 只能 INSERT 該 reservation 的確切 immutable bucket/key。客戶端不能 UPDATE／DELETE／move／list／sign。
3. Edge 使用 Auth `getUser` 驗證 JWT；服務端 RPC 在房間鎖內取得獨占 validation token。重複處理回傳 MEDIA_PROCESSING，避免同一檔案併發轉碼。
4. 不信任 MIME；檢查真實 PNG/JPEG/WebP magic bytes、以 ImageScript 4 解碼（解碼前 4 MP 上限）、驗證尺寸／畫作墨跡，再重新編碼清除原 metadata。SVG／HTML／偽造圖片／空白畫作拒絕。
5. 受控儲存正規化 bytes，再於同一 DB 交易重新驗證階段、lease、擁有者與 revision，寫入 hash／尺寸／引用與提交狀態。失敗標 abandoned，保留原正式 PNG。
6. 下載必須通過 resource 權限與 Storage authenticated download；僅正確引用的 committed 物件向授權對象開放。沒有可轉傳的永久 public URL。
7. 補償清理先撤銷可提交狀態、重查引用，再透過 Storage API remove，完成後記錄 deleted_at；未引用舊 committed 檔保留至少 24 小時。

## 真實驗證結果

| 驗證 | 結果／證據 |
|---|---|
| 乾淨 migrations replay | 七份完整重放成功，僅刪除本次虛構本機測試資料 |
| `npm run test:backend:db` | 20/20 pgTAP PASS；`artifacts/backend/db-test.txt` |
| `npm run test:backend:api` | 核心 27/27＋延伸 10/10 PASS；`api-results.json`、`extended-results.json` |
| `npm run test:backend:ui` | 8/8 PASS；`ui-results.json`，包含所有玩法的真實表單、觸控畫板與商品圖片 |
| TypeScript／ESLint | PASS |
| Production build | PASS；沿用 Three.js bundle 大於 500 kB 的既有提示，無編譯錯誤 |
| 既有首頁 22 項回歸 | 22/22 PASS；含旋轉、聚焦、七物件、遮擋 parity、resize、實際觸控、context loss 恢復 |
| Production smoke | PASS；真正 dist module、無 debug globals、聚焦、創建房間導向、返回首頁、0 自動匿名註冊、0 console errors |

核心 API 使用 **54 個獨立匿名 authenticated sessions**，另有無 JWT client；延伸測試建立真正 Email OTP 帳號。測試包含：

- 已知／虛構房間同樣拒絕、外房 direct API、private schema/relation、room_sync 修改、privileged RPC 及跨房 FK 攻擊。
- 爭最後名額、重複加入、join 與 lock 競爭、重複 create、同 revision 併發保存、兩次 generate、兩次 reveal。
- N=2/3/8/50 各 100 組 derangement 不變量、可生成多個循環；天堂地獄 50 人同時抽，另 8 次同人重試完全相同。
- 每種模式完整合法流程，以及非法線索／狀態／提交資料；期限與 CAS、未揭曉歷史、取消後封存、揭曉重試。
- 私有 media exact-key 攻擊、未授權下載、list/sign/upsert/delete、假 PNG、MIME、超限、空白畫作、metadata 清除、PNG/JPEG/WebP 真正解碼、清理保留正式 PNG。
- Email OTP、匿名升級 UUID 不變、既有帳號不合併、另一個 session 的正式帳號恢復。
- Realtime 成員確實收到變更，外部人完全未收到，payload new 只有 room_id/revision。
- 瀏覽器三人活動、離線／重新上線、房主關頁、刷新及我的活動恢復。手機 CDP 真實 touch events、Undo/Redo、JSON 恢復、舊稿拒絕、正式 PNG 提交；天堂地獄 reload 固定結果。
- build 後 JS 與 `.env.example` 未包含本機 server secret。

這些是本機整合測試，沒有把 mock、只用 SQL SET ROLE 或 service_role 的成功算成多玩家成功。圖片與 Mailpit 測試也實際連線執行。

首頁量測使用 HeadlessChrome 159／Windows D3D11／Intel Iris Xe，1440×900、DPR 1：82 draw calls、129,460 triangles，107 個實際 frame samples，平均約 **60.00 FPS**、P95 **16.7 ms**。證據位於 `artifacts/homepage-layout/regression/performance.json`；這是目前機器的回歸量測，不是實體手機或其他 GPU 的保證。原先 rotation-optimization 的比較資料保留。刻意測試 WebGL 初始化失敗時的 console 訊息屬測試注入，恢復測試通過。

Production 證據位於 `artifacts/homepage-layout/production/production-smoke.json` 與兩張首頁截圖。後端桌面／手機 UI 圖片位於 `artifacts/backend/history-desktop.png`、`drawing-mobile.png`、`draw-mobile.png`。

## 限制與未完成項目

- **未部署遠端**。正式 SMTP、Google OAuth、HTTPS hosting／SPA rewrite、provider/CAPTCHA、Edge CORS/secrets、遠端備份／配額與維運排程由使用者部署時設定。Email OTP 本機已實測，沒有設定 Google OAuth（規格要求至少一種正式登入已由 OTP 完成）。
- Emoji 後端採短 Unicode 白名單與長度限制，前端使用 Intl.Segmenter；支援已測常見組合，不宣稱完整驗證所有 Unicode grapheme／版本。
- 商品 URL 採保守網域與合法 port 白名單，拒絕 credentials／控制字元；不爬商品資料，也不防止使用者自行在描述或商品內容暴露身分。
- 手機畫板使用 Chromium 行動 viewport 與 touch events 實測；**尚未用實體 iOS／Android 陀螺儀或觸控筆測試**。手機搖晃需使用者授權、HTTPS／安全來源及瀏覽器支援，始終有按鈕替代。
- 天堂地獄提供最小可測的紅綠 CSS 3D 禮盒掉落，依 server response 展示結果；沒有在本次後端工作另建大型 Three.js 抽獎機美術。
- 草稿未收到成功回應前的內容仍可能因瀏覽器強制終止而遺失；斷線會明示未同步。衝突時保留頁面內容，可下載 PNG，但不自動合併跨裝置筆畫。
- 本機限流設定為整合測試調高 Auth 匿名／收信額度。測試涵蓋 50 人併發正確性，**不是正式部署容量或跨網路延遲的負載保證**。
- Cleanup 已完成且實測，預設 dry-run／每批 100；未設定自動排程。資料匯出、刪除帳號／活動的受控流程及保存期限未新增產品介面，需部署時制定；DB backup 不等同 Storage 檔案 backup。
- 本期不自動合併既有帳號、不提供訪客清除 session 後的身分認領。已保存資料可依原身分恢復，無法以暱稱或邀請碼接管另一身分。

安裝、啟停、環境變數、重建與測試指令詳見 [BACKEND_SETUP.md](BACKEND_SETUP.md)。安全設計依循官方 [Database Functions](https://supabase.com/docs/guides/database/functions)、[Auth Anonymous](https://supabase.com/docs/guides/auth/auth-anonymous)、[Storage Policies](https://supabase.com/docs/guides/storage/security/access-control)；圖片解碼上限與 metadata 行為採用已安裝 [ImageScript 4 官方實作](https://github.com/imagescript/ImageScript)。
