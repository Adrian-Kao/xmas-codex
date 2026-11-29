# Snow Globe 首頁實作與驗收

日期：2026-11-29（Asia/Taipei）

本次交付為可執行的 Vite + React + TypeScript 首頁。主視覺由 Three.js / WebGL 2 即時繪製，使用固定鏡頭與村落 Y 軸變換實現真正的 360° 旋轉。七個物件保留村落內固定、獨立的座標與 mode ID，世界座標隨村落變換計算，沒有以圖片、角度切頁或卡片輪播替代。

## vgpu 評估

- 已安裝 `.agents/skills/vgpu/SKILL.md`，閱讀 Skill、`scene.md` 及專案本機 vgpu 0.6.0 的入門、場景、相機、instances/picking、深度 pass 與 Three.js TSL 文件。
- 0.6.0 的原生場景功能提供變換、階層、相機、instance 資料與 GPU publication；材質、光照、WGSL、混合、picking 及 render loop 由應用程式負責。這不是帶有現成 PBR／玻璃與 raycaster 的完整 renderer。
- 依規格的替代方案，選 Three.js 0.187.0 完成材質、透明排序、陰影與深度選取。vgpu 作為 devDependency 保留本機文件查詢能力，未匯入 runtime，也沒有競爭的第二個 renderer。
- WebGPU 不可用時仍可使用完整 WebGL 2 3D。WebGL 2 初始化失敗或 context loss 則保留文字選單、玩法介紹／選擇與重試。重試會替換為新 canvas，已用 `WEBGL_lose_context` 實測真正 context loss 恢復。

## 修改檔案

| 檔案 | 內容 |
| --- | --- |
| `package.json`、`package-lock.json`、`vite.config.ts`、`tsconfig.json`、`eslint.config.js` | 前端、3D、字體、建置與驗收環境 |
| `src/data/gameModes.ts` | 七種玩法資料、規則、ID、角度與連續角度工具 |
| `src/scene/models.ts` | 七個實體模型、樹、木屋、雪地、底座、蝴蝶結、Fresnel 玻璃、暖光裝飾與球內粒子；不透明幾何按材質／mode 合併 |
| `src/scene/GlobeEngine.ts` | 單一 render loop、旋轉／慣性、觸控、ray picking、遮擋標籤、resize、動態偏好、資源清理與測試用唯讀診斷 |
| `src/scene/SnowGlobeCanvas.tsx` | React 生命週期、載入、GPU 錯誤與重試 |
| `src/App.tsx`、`src/styles.css`、`src/main.tsx` | 響應式首頁、介紹面板、玩法確認、輔助選單、操作說明與本地字體 |
| `tests/globe.spec.ts`、`playwright.config.ts` | 14 項真正瀏覽器驗收 |
| `scripts/smoke-production.mjs` | 正式 bundle 的獨立 smoke test |
| `public/favicon.svg`、`public/licenses/` | 自製網站圖示及隨網站交付的字體授權 |
| `README.md`、`artifacts/` | 安裝／操作／renderer 決策、實測數據與截圖證據 |

## P0 驗收

| 項目 | 結果與證據 |
| --- | --- |
| 真正 3D／一顆雪球 | 通過。即時幾何渲染，只有一個外殼；球內為實體村落物件。一般動畫畫面實測 129,460 triangles。 |
| 360° 自由旋轉 | 通過。滑鼠及實際 Chromium touch events，連續向兩側跨越 ±2π；方向鍵與左右按鈕使用相同角度狀態。 |
| 必須旋轉才能發現 | 通過。初始只顯示三個入口標籤；中央不透明樹與木屋實際遮擋後方物件。四張截圖與 `angles.json` 記錄同一村落的不同 transform。 |
| 七種玩法齊全 | 通過。七個模型依序轉到正面後，直接點擊實際三角形幾何，開啟正確 ID 與三條規則。 |
| Picking 正確 | 通過。對所有不透明村落 mesh 比較最近交點，未忽略中央遮擋；背面模式不能隔著樹點選。玻璃、雪花與光圈不截斷選取。 |
| 拖曳與選擇分離 | 通過。8 px 門檻、pointer capture／cancel 清理、放手後慣性；拖曳不開面板。按下時停止先前慣性，避免再次點選時持續滑動。 |
| 玩法選擇 | 通過。確認更新所選 mode、顯示已選狀態與「活動建立功能尚未開放」；關閉保留角度。 |
| 風格與空間配置 | 通過。紅綠白金、單一微縮村、七物件落在雪地，沒有高架展台、七顆小球或主要卡片網格。 |
| 桌面與手機 | 通過。1440×900、1920×1080、390×844、320×740；投影邊界數值斷言與截圖確認完整玻璃／底座入鏡，無水平溢出。手機橫向旋轉、垂直捲動與觸控點選已通過。 |
| 鍵盤與可存取性 | 通過。可聚焦控制、方向鍵、具名稱的手機圖示按鈕、Tab／Enter 選單、Escape、面板焦點與 resize 後選取。 |
| 錯誤與相容性 | 通過。模擬無 WebGL、文字選單／確認／重試，以及真實 `WEBGL_lose_context` 後新 canvas 恢復。 |
| 可執行 | `npm run typecheck`、`npm run lint`、`npm run build` 已成功，README 提供 npm ci、dev、build、preview 與測試步驟。 |

## 真實渲染證據

| 角度 | 未遮擋、可操作的入口 | 截圖 |
| --- | --- | --- |
| 0° | 天堂地獄、注音猜謎、你畫我猜 | [angle-0.png](artifacts/angle-0.png) |
| 約 90° | 注音猜謎、Emoji 猜謎、關鍵字猜謎 | [angle-90.png](artifacts/angle-90.png) |
| 約 180° | Emoji 猜謎、關鍵字猜謎、小天使小主人、匿名願望池 | [angle-180.png](artifacts/angle-180.png) |
| 約 270° | 小天使小主人、匿名願望池、你畫我猜 | [angle-270.png](artifacts/angle-270.png) |

180° 時側邊物件也可能部分可見，這是連續場景的真實深度結果，沒有依固定角度硬切換物件。標籤另外要求前方範圍、未遮擋取樣與不重疊。截圖使用 reduced motion，凍結雪花與慣性以記錄精確角度。

其他證據：[各角度世界座標](artifacts/angles.json)、[手機首頁](artifacts/viewport-390.png)、[手機玩法介紹](artifacts/panel-390.png)、[小螢幕](artifacts/viewport-320.png)、[大螢幕](artifacts/viewport-1920.png)。

## 瀏覽器測試

```text
npm test -- --fully-parallel --workers=2 --grep-invert "measure actual"
13 passed (3.3m)

$env:SNOW_GLOBE_HARDWARE_GPU='1'
npm test -- --grep "measure actual"
1 passed (15.5s)
```

功能驗收使用隔離的 Playwright Chromium context，正常路徑沒有未處理的 runtime／shader console errors。無 GPU 測試會刻意產生 WebGL 初始化錯誤訊息，應用程式已接住並顯示替代入口。

正式 `dist/` 另以 `npm run preview -- --port 4173 --strictPort` 啟動，`npm run test:production` 已通過：真正 3D 畫面就緒、可見天堂地獄入口可開啟與確認、無 console errors，且正式版 `window.__globe` 不存在。[正式版截圖](artifacts/production.png)、[機器產生的 smoke 結果](artifacts/production-smoke.json)。本機正式預覽保留於 `http://127.0.0.1:4173/`。

測試過程修正了手機導覽名稱被隱藏、底座裁切、重試使用舊 canvas、pointer capture 結束的慣性清理，以及靜止時重複計算標籤／陰影的問題。最後功能驗收與四角度證據均來自修正後的版本。

## 效能與 P1

測試主機：Windows 11（10.0.26300）、Intel Iris Xe Graphics、驅動 30.0.101.1660、Node.js 24.19.0；瀏覽器 Chromium 159.0.8154.6，ANGLE Direct3D11。

以單一瀏覽器獨立量測，1440×900、DPR 1、一般動態模式、雪花啟用，扣除最前 20 幀後收集 111 幀：

| 指標 | 實測 |
| --- | ---: |
| 平均 FPS | 54.15 |
| 平均幀時間 | 18.47 ms |
| P95 幀時間 | 16.8 ms |
| Draw calls | 82 |
| Triangles | 129,460 |

原始數據：[performance.json](artifacts/performance.json)。平均包含少數長幀，因此可能高於 P95；沒有將平均宣稱為穩定 60 FPS。

策略：材質／mode 幾何合併、共享球面幾何與材質、單一 Points 雪花、1024² 單一陰影光源、僅村落改變時重算陰影／遮擋標籤、DPR 上限桌面 1.75／手機 1.5、粒子桌面 210／手機 110、reduced motion 關閉粒子／慣性並按需繪製、隱藏頁籤暫停迴圈。

正式建置的 Three.js chunk 約 584.5 kB（gzip 146.6 kB），觸發 Vite 預設 500 kB 的大小提示；建置成功。完整繁中字體依 unicode-range 分段本地載入，核心場景沒有 CDN 依賴。

玻璃使用透明 Fresnel shader 與曲面高光近似；沒有昂貴的多 pass 折射。暖色樹燈、窗光、柔和方向光與接觸陰影均已加入。hover／所選光圈保留深度測試，不透過遮擋物發光。

預設 headless shell 原先選到 SwiftShader；短期診斷約 5 FPS，因此另依 Chromium 官方 [headless GPU 指引](https://chromium.googlesource.com/chromium/src.git/+/main/docs/gpu/using-gpu-hardware-in-headless-chrome.md) 啟用 `--enable-gpu --use-angle=d3d11`，確認實際 GPU 字串為 Intel 後才採用上述量測。實體手機的 GPU、耗電與長時間穩定性尚未測量；手機 viewport／觸控驗收不等同於實體手機 FPS 測試。

## 資產與已知範圍

- 模型、模型上的程序紋理與玻璃效果為本專案自製；未下載第三方 3D 資產。參考圖只作視覺方向，沒有嵌入首頁、裁成 sprites 或打包至 dist。
- Noto Sans TC／Noto Serif TC 字體以 Fontsource 自託管，OFL 1.1，授權隨 `public/licenses/` 交付。Three.js／React／Vite 為 MIT，Lucide 為 ISC。
- 未開發後端、登入、多人房間、活動建立、配對、願望提交或交易。玩法選擇是本頁互動狀態，不假裝已建立活動，也不導向不存在的路由。
- 尚可逐步提升為更精緻的手工模型／授權 GLB 與光學玻璃；現有 mode ID、資料結構與互動層可沿用。WebGL 2 不可用時的文字入口是相容性降級，主要交付仍為實際 3D。
