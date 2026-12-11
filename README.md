# GiftExchange · 3D Snow Globe

可旋轉的聖誕微縮村首頁。七種交換禮物玩法都是位於同一座 3D 村落中的實體物件，沿完整圓周分布；初始只顯示天堂地獄、注音猜謎及你畫我猜，其餘玩法必須旋轉發現。

首頁目前採置中水晶球與房間入口，已依後續需求移除左側文案、左右控制列、頁尾及點擊開啟的玩法介紹。下方效能報告記錄的是最佳化當時的版本；本次介面調整保留相同的 3D 模型、旋轉控制與遮擋判定。

點選玩法物件、名稱或「玩法一覽」會鎖定視角，以最短角度轉到正面並平滑拉近鏡頭。放大依實際物件範圍與 viewport 比例構圖，使用真正 3D 相機並保留精確遮擋。拖曳、方向鍵、Esc、點擊空白處或「返回全景」可解除鎖定；不開啟介紹卡片。

## 旋轉效能更新

保留原有模型、玻璃 shader、材質、光照、版面與 DPR 上限。新增精確 BVH 三角形選取、拖曳中略過原本已隱藏的標籤遮擋工作、每幀至多一次／最高 30 Hz 的 hover 查詢，以及靜態矩陣快取。控制採拖曳 damping 30、放手 damping 11，搭配有界慣性 impulse、35 ms 速度濾波與過期輸入保護。

手動 A/B 可加上 `?rotation=legacy` 或 `?rotation=antigravity`，預設為 `responsive`。`?cpu=legacy` 僅用於重現未加速的 CPU 路徑。這些參數不改變場景美術；不需要 WebGPU。

新的完整比較見 [ROTATION_OPTIMIZATION_REPORT.md](ROTATION_OPTIMIZATION_REPORT.md)，原始樣本、五輪數據與前後截圖位於 `artifacts/rotation-optimization/`。原本 `artifacts/` 根目錄及旋轉最佳化的驗收證據保留不覆寫；現在 `npm test` 的截圖與效能回歸資料寫入 `artifacts/homepage-layout/regression/`，正式版 smoke test 寫入 `artifacts/homepage-layout/production/`。

### 重跑正式版 benchmark

```sh
npm run build -- --mode benchmark --outDir .context/rotation/final-dist
npm run preview -- --outDir .context/rotation/final-dist --port 4177 --bypass-lock
```

另開終端機：

```sh
npm run benchmark -- --url=http://127.0.0.1:4177 --out=artifacts/rotation-optimization/local-retest.json --label=local-retest --trials=5
```

`--dpr=2` 重測高 DPR；`--scenarios=drag,swipe,reverse` 僅執行控制情境。benchmark 使用真實 CDP pointer/touch 輸入，收集每輪原始 frame interval、CPU 分段、有效時的非同步 GPU timestamp queries、輸入軌跡及追蹤誤差。Windows 測試瀏覽器使用硬體 ANGLE D3D11，輸出包含實際 renderer。硬體不可用時應依輸出的 GPU 字串判讀。

只有明確的 `--mode benchmark` 建置會啟用 `window.__GLOBE_BENCH__`，一般正式建置不包含全域診斷入口。`ablation=labels-off`／`ablation=bvh` 亦僅供 benchmark build 隔離瓶頸；正常預設畫面保留雪花、玻璃與陰影。`benchmark:visual` 比較既存 before/after 四角度 PNG，不修改圖片。

## 啟動

需要 Node.js 22.18 以上（本機使用 24）。不需要 Docker、資料庫服務或環境變數。

```sh
npm install
npm run dev
```

`npm run dev` 會同時啟動遊戲伺服器（http://127.0.0.1:2567）與前端（http://127.0.0.1:5173/），打開 5173 即可使用。按 Ctrl+C 一起關閉。

正式模式（一個程式同時提供網頁、API 與即時房間）：

```sh
npm run build
npm start          # http://127.0.0.1:2567
```

資料存在 `data/`（SQLite 檔 `giftexchange.db` 與上傳圖片 `media/`），已列入 `.gitignore`。刪掉這個資料夾就是清空所有活動。

## 架構

| 部分 | 做法 |
|---|---|
| 即時房間 | [Colyseus](https://colyseus.io) 0.18：一個活動對應一個房間；房間內所有操作走 `room.request('rpc')`，由伺服器依序處理；有變動時主動推送每個人自己能看的狀態 |
| HTTP | Express：建立身分、建立／加入活動、我的活動列表、圖片上傳與下載 |
| 資料 | Node 內建 `node:sqlite`；活動整份存成 JSON，筆畫另存 |
| 身分 | 輸入暱稱即建立；瀏覽器保存身分碼，可在「我的身分」複製到其他裝置恢復 |
| 圖片 | 伺服器檢查格式與大小，重新編碼去除 EXIF 等中繼資料；只有有權限的人能讀取 |

主要程式：`server/game/logic.ts`（七種玩法規則）、`server/GiftRoom.ts`（Colyseus 房間）、`server/http.ts`（HTTP 路由）、`server/store.ts`（SQLite）、`src/lib/server.ts`（前端連線）。

## 部署給朋友使用

任何能跑 Node.js、而且有**永久磁碟**的平台都可以（例如 Render、Railway、Fly.io）：

- Build 指令：`npm install && npm run build`
- Start 指令：`npm start`
- 掛一個永久磁碟，設定環境變數 `DATA_DIR` 指向它（否則重新部署會清空活動）
- 平台會自動設定 `PORT`

部署後的網址就是邀請連結的網址，朋友直接打開即可。

## 測試

```sh
npm run test:server   # 伺服器端對端測試（真實伺服器 + Colyseus 連線，七種玩法完整流程）
npm run test:ui       # 瀏覽器整合測試（獨立連接埠與暫存資料，不影響開發資料）
npm test              # 首頁 3D 測試
```

## 操作

- 滑鼠／手指水平拖曳，可連續向兩側旋轉多圈；放開有短暫慣性。
- 聚焦雪景球時，左右方向鍵每次旋轉 360/7 度。
- 點選可見物件或物件下方標籤，轉到正面並放大，同時記錄探索進度。拖曳超過 8 CSS px 不會誤觸點選。
- 頂部「玩法一覽」是可用 Tab／Enter 操作的輔助入口，選取時球體平滑轉向對應物件。
- 「如何開始」提供操作說明。手機仍可在球體上垂直捲動頁面。
- 下方保留奶油白「加入房間」與深綠「創建房間」入口，目前顯示即將開放提示。
- 放大後可用「返回全景」、Esc、方向鍵或直接拖曳解除鎖定；減少動態模式立即定位。
- 系統開啟「減少動態效果」時，關閉雪花、慣性與非必要動畫；仍能主動旋轉及選取。

## Renderer 與 vgpu 決策

已執行使用者指定的 `npx skills add vercel-labs/vgpu`。受限制網路中的初次下載未完成，之後以 `npx --yes skills add vercel-labs/vgpu --yes --agent codex` 成功安裝於 `.agents/skills/vgpu/`。

已閱讀 `SKILL.md`、`scene.md`，並安裝專案本機的 **vgpu 0.6.0**，透過鎖定版本 CLI 查閱 getting started、scene composition、camera、instances/picking、two-pass rendering 與 Three.js TSL 文件：

```sh
npm exec --no -- vgpu --version
npm exec --no -- vgpu docs --help
npm exec --no -- vgpu docs ls
npm exec --no -- vgpu docs cat getting-started.md
npm exec --no -- vgpu docs cat /guides/scene-composition.docs.md
npm exec --no -- vgpu docs cat /guides/threejs.docs.md
npm exec --no -- vgpu docs cat /guides/two-pass-rendering.docs.md
npm exec --no -- vgpu docs find camera
npm exec --no -- vgpu docs find picking
```

該版本的 `vgpu/scene` 提供 CPU 場景階層、相機、instance transforms；`vgpu/scene/gpu` 提供 GPU publication。官方文件明確由應用程式負責 WGSL、材質、光照、混合、picking 與 render loop，沒有可直接採用的完整 PBR 材質／玻璃／射線選取 renderer。原生路線可自行開發這些系統，但對本階段的七種模型、透明玻璃與可靠遮擋選取需要額外建立整套 renderer。

依規格允許的替代路線，採用 **Three.js 0.187.0 / WebGL 2** 作為唯一 runtime renderer；vgpu 僅保留為開發文件工具，沒有匯入瀏覽器 bundle，也沒有第二個渲染迴圈。沒有實質 WGSL 擴充需求，因此未形式性加入 TSL adapter。使用 WebGL 2，故 WebGPU 不可用時仍可使用完整 3D；若 WebGL 2 也不可用，顯示錯誤訊息、重試及同一份玩法資料驅動的無障礙選單。

`@modelcontextprotocol/server` override 使用修補版本，修復 vgpu CLI 間接依賴的已知公告；未啟動 MCP server，也不需要允許其選用 Node GPU postinstall scripts。

## 場景與互動實作

- `src/data/gameModes.ts`：七種玩法、ID、規則與環形角度的單一資料來源。
- `src/scene/models.ts`：完全自製的程式化幾何，包括樹、木屋、郵筒、雪人、注音積木、畫架、聖誕老人、路牌、天使／惡魔禮盒、底座、玻璃、雪花。沒有將參考圖當背景或 sprite。
- `src/scene/GlobeEngine.ts`：固定鏡頭、村落 Y 軸旋轉、delta-time damping、慣性、pointer capture、ray picking、標籤投影及遮擋判定。
- 對所有實際不透明村落幾何 raycast，只有最近命中的 mesh 可觸發。玻璃、雪花與選取光圈不加入 picking 集合。七個物件的身分與座標在旋轉中保持不變。
- 不透明幾何按材質及 mode 合併以減少 draw calls，保留每個 mode 的獨立座標、幾何及 picking ID。
- `src/scene/SnowGlobeCanvas.tsx`：React 與 renderer 的生命週期、初始化／context loss 錯誤、重試及 loading。
- `src/App.tsx`：置中水晶球首頁、房間入口、操作說明、可存取選單與探索進度；不顯示玩法介紹面板。
- ResizeObserver 依容器比例重新構圖；DPR 桌面上限 1.75、手機上限 1.5；陰影 1024²；球內雪花桌面 210、手機 110。減少動態效果時採按需繪製，背景頁籤暫停 animation frame。
- unmount 清理 listeners、observer、animation frame、幾何、材質、貼圖、環境圖與 renderer。開發時使用 React StrictMode 檢查重複掛載。

## 驗收測試與證據

```sh
npx --no-install playwright install chromium
npm test
```

也可在 `npm run preview -- --port 4173` 執行時，另開終端機執行 `npm run test:production`，驗證正式 bundle 的實際 3D、探索進度、點擊不開啟介紹、房間入口、console errors 與診斷介面未外洩。

預設 Chromium headless shell 可能使用 SwiftShader 軟體 GPU。Windows 如需嘗試硬體量測，可在 PowerShell 執行 `$env:SNOW_GLOBE_HARDWARE_GPU='1'`，再執行 `npm test -- --grep "measure actual"`。此時僅為測試瀏覽器加入 `--enable-gpu --use-angle=d3d11`；以輸出的實際 GPU 字串判斷是否成功，測試完成可執行 `Remove-Item Env:SNOW_GLOBE_HARDWARE_GPU`。

Playwright 會啟動／沿用 5173 上的開發伺服器，操作真正的 canvas，並產生 `artifacts/` 證據；需要執行環境允許本機 HTTP 及 Chromium 子程序。診斷介面 `window.__globe` 僅存在於開發／測試環境，供測試讀取實際世界座標與可見性，沒有寫入角度的測試捷徑。

- `artifacts/homepage-layout/regression/angle-*.png`：同一場景以實際 pointer 拖曳旋轉的四角度。
- `artifacts/homepage-layout/regression/angles.json`：截圖時的真實 yaw、各 mode 世界座標、可見入口。
- `artifacts/homepage-layout/regression/viewport-*.png`、`explored-*.png`：1920×1080、390×844、320×740 的首頁及探索後畫面。
- `artifacts/homepage-layout/regression/performance.json`：實際瀏覽器、GPU、draw calls、triangles、幀時間樣本與 P95。這是當前測試機數據，不能推論所有桌面或實體手機都達標。
- `tests/globe.spec.ts`：七種 mesh 及標籤點擊不開啟介紹、背面遮擋、拖曳不誤點、多圈跨零、方向鍵、減少動態、GPU 初始化失敗及 context loss 恢復、不同尺寸與效能量測。
- `tests/focus-view.spec.ts`：正面置中與放大、七個物件構圖、最短旋轉、快速切換、放大後 picking parity、返回全景、手機觸控解除及尺寸切換；截圖位於 `artifacts/focus-view/`。

詳細結果見 `IMPLEMENTATION_REPORT.md`。截圖測試以 reduced motion 凍結非必要雪花及慣性，確保記錄精確角度；一般使用者預設仍有雪花及慣性。

## 資產與授權

- 所有模型、程序紋理及玻璃高光均由本專案程式生成，沒有下載第三方模型或使用參考圖裁切素材。
- `snow_globe_reference.png` 是使用者提供的視覺參考，未打包進網站。
- Noto Sans TC Variable、Noto Serif TC Variable 經 Fontsource 本地打包，SIL Open Font License 1.1；完整授權隨附於 `public/licenses/`，亦包含在正式 `dist/licenses/`。不需要 Google Fonts CDN。
- Three.js、React、Vite 使用 MIT；Lucide icons 使用 ISC。詳見套件隨附授權。

## 範圍與限制

首頁的 3D 探索、旋轉與聚焦保留原本實作。後端為 Colyseus + SQLite，支援暱稱身分與身分碼恢復、持久化房間、七種玩法、匿名配對、畫板、圖片上傳、即時同步與揭曉歷史。未加入交易或音效。玻璃採 Fresnel shader 與曲面反光的低成本近似；模型仍為原有一致風格的程式化微縮物件。
