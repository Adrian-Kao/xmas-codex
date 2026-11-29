# Codex Snow Globe — Rotation & Rendering Optimization

## 0. 任務指令（請 Code Agent 直接實作）

在現有 `xmas-codex` 專案內改善 3D 雪景球的旋轉體驗。使用者已實際操作兩個版本，**偏好 Codex 的水晶球設計，但認為 Antigravity 的轉動流暢度好很多**。請把這個實測感受視為需求，不要因 Codex 目前具有 geometry batching 或先前效能報告而否定它。

- 修改目標：https://github.com/Adrian-Kao/xmas-codex
- 互動與效能參考：https://github.com/Adrian-Kao/xmas-antigravity
- 原始設計規格：`SNOW_GLOBE_HOMEPAGE_SPEC.md`
- 原始視覺參考：`snow_globe_reference.png`

**只修改 xmas-codex。Antigravity 是唯讀參考，不要改動其遠端 repository。** 保留使用者偏好的 Codex 外觀與場景，移植或重做有助於流暢度的互動、渲染與效能策略。請先量測，實際修改程式碼、執行測試、保存前後數據；不要只撰寫分析或建議。

> 本文件依兩個 repository 已檢視的原始碼與使用者的操作回饋撰寫，尚未在同一台實體裝置量測兩者。下列瓶頸為有程式碼依據的待驗證假設；不能將 WebGPU 或任何單一因素直接認定為根因。開始前請以工作目錄與參考 repo 的實際版本為準，記錄兩者 commit SHA，若程式已更新則調整實作方案。

## 1. 核心目標與不變條件

### 1.1 核心目標

讓 Codex 雪景球保持原本設計，同時達到接近或優於 Antigravity 的拖曳跟手性、持續旋轉流暢度、慣性與停止手感，降低卡頓、長幀和輸入延遲。

使用者所說的「流暢」包括兩個不同維度：

1. **渲染流暢度**：FPS、frame pacing、長幀、CPU/GPU 時間。
2. **操作流暢度**：pointer 輸入至畫面反應、拖曳追蹤、轉速變化、放手後的慣性及停止時的連續性。

兩者都要改善，而不是只提高 FPS 或只修改 easing 數值。

### 1.2 禁止更動的設計

保留目前 Codex 版本的：

- 水晶球外形、玻璃高光與透明感、紅色底座及蝴蝶結。
- 聖誕樹、木屋、雪地、燈光、七種玩法模型的造型、比例、配色與場景美術。
- 整體首頁版面、繁體中文 UI、按鈕、玩法介紹 panel 與既有可及性入口。
- 七個真實 3D 物件的 mode ID、空間位置及 Y 軸 360° 探索機制。
- 遮擋關係：背後物件不得穿透聖誕樹顯示標籤或被點選；正常視角只看得到部分玩法。
- 玻璃、雪花及裝飾不能攔截有效點選；中央不透明遮蔽物仍應擋住後方點選。
- 桌面滑鼠、手機觸控、鍵盤與既有選取流程。

不接受以下做法：直接搬入 Antigravity 模型、改成 2D 圖片輪播、將七種玩法排成正面卡片、為了 FPS 刪掉主要美術物件、永久關閉雪花或陰影、預設自動轉動導致使用者無法控制、重寫與本任務無關的網站功能。

允許低階 GPU 的自適應畫質及拖曳期間不影響玩法的暫時性最佳化，但要有合理畫質下限、恢復機制與測試證據。若需要明顯改變視覺，先保留原版作為預設，不得直接替換。

## 2. 兩個專案的已知差異

| 項目 | xmas-codex（目標） | xmas-antigravity（參考） |
| --- | --- | --- |
| Three.js 版本（已檢視 package.json） | ^0.187.0 | ^0.180.0 |
| 渲染後端 | `THREE.WebGLRenderer` | 優先 `three/webgpu` 的 `WebGPURenderer`，不可用時標準 WebGL fallback |
| vgpu | devDependency，先前報告表示未匯入 runtime | `vgpu/three` 的 `tslExports` 用於 WGSL 雪地材質，Vite 使用 `wgslVitePlugin` |
| 場景 | 不透明幾何依材質及玩法合併 | 多個獨立 mesh，另有點選 proxy |
| 旋轉主檔案 | `src/scene/GlobeEngine.ts` | `src/scene/SnowGlobeCanvas.tsx`、`src/hooks/useGlobeInteraction.ts` |
| 拖曳靈敏度 | 0.008 rad/px | 0.0082 rad/px |
| 指數插值係數 | 15 s^-1 | 11 s^-1 |
| 放手慣性 | velocity 逐幀積分，`exp(-7*dt)` 衰減，速度 clamp ±3 rad/s | 依最後拖曳速度增加 targetYaw，`clamp(velocity*0.18, -1.05, 1.05)`，再平滑接近目標 |
| 速度取樣時間下限 | 16ms | 4ms |
| 遮擋與 HTML label | 約 70ms 節流，但拖曳中仍可能執行 visibility raycast | 每幀計算投影及遮擋，有 2 個 sample points |
| 陰影 | `autoUpdate=false`，旋轉時更新 | 預設啟用陰影，未限制每幀更新 |
| DPR 上限 | 桌面 1.75／手機 1.5 | 桌面 2／手機 1.5 |
| 玻璃 | 自訂 Fresnel GLSL `ShaderMaterial` | 透明 `MeshPhysicalMaterial` |

這些差異**不是排名**。Codex 在某些方面已有最佳化，Antigravity 在使用者裝置的實際體驗卻更好。必須尋找真正限制 Codex 的瓶頸。

已知 Codex repository 的 `artifacts/performance.json`：Intel Iris Xe、1440×900、DPR 1、82 draw calls、129,460 triangles、平均約 54.15 FPS（111 筆 samples）；其 `IMPLEMENTATION_REPORT.md` 提到軟體渲染 SwiftShader 曾只有約 5 FPS。此資料只代表舊測試，不是這次兩專案的公平比較，也不保證是持續拖曳期間的效能。請另存新的 benchmark，不覆蓋既有證據。

### 原始碼閱讀清單

Codex：

- `src/scene/GlobeEngine.ts`：初始化、rAF、pointer handlers、`hit()`、`visible()`、`updateLabels()`、diagnostics、dispose。
- `src/scene/models.ts`：`batch()`、`pickables`、玻璃 GLSL、雪花動畫、模型與資源管理。
- `src/scene/SnowGlobeCanvas.tsx`：engine lifecycle、callbacks、retry、QA hook。
- `src/App.tsx`、`src/styles.css`：React UI、canvas 尺寸、標籤樣式、外部 CSS 動畫。
- `tests/globe.spec.ts`、`playwright.config.ts`、`scripts/smoke-production.mjs`、`artifacts/performance.json`、`IMPLEMENTATION_REPORT.md`。

Antigravity（參考）：

- [SnowGlobeCanvas.tsx](https://github.com/Adrian-Kao/xmas-antigravity/blob/main/src/scene/SnowGlobeCanvas.tsx)：pointer 取樣、慣性 impulse、damping、rAF。
- [useGlobeInteraction.ts](https://github.com/Adrian-Kao/xmas-antigravity/blob/main/src/hooks/useGlobeInteraction.ts)：yaw ref、步進、shortest yaw delta。
- [createRenderer.ts](https://github.com/Adrian-Kao/xmas-antigravity/blob/main/src/scene/renderer/createRenderer.ts)：WebGPU 初始化與 fallback。
- [globePicking.ts](https://github.com/Adrian-Kao/xmas-antigravity/blob/main/src/scene/interaction/globePicking.ts)：有限距離 raycast、遮擋判斷。
- [buildGameModeStations.ts](https://github.com/Adrian-Kao/xmas-antigravity/blob/main/src/scene/models/buildGameModeStations.ts)：點選 proxy、sample points、hover 動畫。
- [createGlobeScene.ts](https://github.com/Adrian-Kao/xmas-antigravity/blob/main/src/scene/createGlobeScene.ts)：場景更新。
- `src/pages/HomePage.tsx`：QA hooks 與 `?renderer=webgl` 切換。

可使用 GitHub 讀取參考檔案，或 clone 到目標專案之外的暫存目錄；不得把參考 repo 的整個 `src` 覆蓋到 Codex 中。

## 3. Phase A — 先建立公平的效能基線

### A1. 檢查實際渲染後端與環境

在同一台裝置、同一個瀏覽器、相同視窗尺寸與實際 DPR 下，以 production build 比較。記錄瀏覽器版本、作業系統、GPU adapter／renderer、硬體加速、更新率（能取得時）、canvas CSS 尺寸與 drawing buffer 尺寸。避免同時開多個 WebGPU/WebGL 頁面影響 GPU 資源。不要比較不同 GPU、開發模式和正式模式的結果而宣稱改善。

建議測試 1440×900 且固定 DPR=1（先對齊舊資料），再測使用者實際預設 DPR。保留現有 DPR 行為；測試用 query/config 可覆寫。若本機 Agent 無法取得硬體 GPU，明確記錄 SwiftShader 或其他軟體路徑，不得拿它的 FPS 作為實體硬體達標證據。

現有可用的診斷入口：

```js
// Codex
window.__globe?.diagnostics()

// Antigravity
window.__GIFT_GLOBE__?.getDiagnostics()
```

Antigravity 的 WebGL fallback 可在網址附加 `?renderer=webgl`。先量測 Antigravity 預設後端與強制 WebGL 兩種情況；確認預設是否真的使用 WebGPU。注意其 WebGL fallback 同時替換雪地材質，所以這組比較不能完全隔離 API 的影響。

### A2. 增加可重現的 benchmark

建議新增 `scripts/benchmark-globe.mjs` 或沿用 Playwright test harness。實作可重複執行的 benchmark 指令，不要只截圖 FPS counter。各 repo 使用同樣的互動腳本、速度、時長與固定 viewport；如需對參考 repo 做暫時測試儀器，僅在本機副本修改，並清楚紀錄。

測試情境：

| Scenario | 內容 |
| --- | --- |
| Idle | 雪景球載入並穩定後，無操作至少 5 秒 |
| Continuous drag | 相同 pointer 位移與時間序列，連續拖曳約 5 秒，累積至少一圈 |
| Fast swipe | 快速拖曳、放手並記錄慣性與停止過程 |
| Reverse drag | 短時間內反方向拖曳、重新抓住旋轉中的場景 |
| Hover/pick | 滑過玩法物件、遮蔽物與玻璃，再點選正面玩法 |
| Touch | 手機尺寸及觸控：水平拖曳、垂直頁面捲動、tap 點選、pointercancel |

每個情境先 warm up（載入模型、環境貼圖及 shader，排除首次編譯），再至少量測 5 次，記錄實際輸入軌跡、每次結果與中位數。首次互動的冷啟動長幀另列，不能因 warm up 而隱藏。使用真實 pointer handlers；測試 API 可以讀取狀態或設定初始角度，但不可透過直接設定 yaw 來代替拖曳測試。

### A3. 指標與程式儀器

至少紀錄：

- frame intervals（rAF timestamps）、平均 FPS、P50／P95／P99 frame time、最慢 1% frame time 平均值的倒數換算 FPS（定義並固定使用）、最大長幀、超過 33.3ms 和 50ms 的比例。
- renderer draw calls、triangles、mesh count、material count、drawing buffer size、DPR、render backend。
- CPU main-thread 分段時間：input/hover hit、rotation update、matrix update、label projection、occlusion raycast、scene animation、render submission。用 `performance.now()` 或 Performance API 分段，留意 instrumentation overhead。
- GPU frame time：只有在 timestamp query 或瀏覽器 GPU profiling 確實可用且有效時量測。`renderer.render()` 的 JS 耗時是 CPU submission time，不等於 GPU time；不可混淆。
- 輸入事件至下一次呈現該旋轉狀態的 rAF/render 的時間估計（不是實體螢幕 end-to-end latency），以及 `targetYaw-currentYaw` 的角度追蹤誤差、達到目標 90% 的時間、放手後位移、停止時間、反向拖曳反應。
- 請重置 sample window，或採固定長度 rolling buffer。現有 Codex `frameTimes` 只保存前 600 個 samples，會將載入／靜止幀混入後續測試，不足以代表本次拖曳。
- WebGL 可嘗試 `WEBGL_debug_renderer_info`（可用時）確認 unmasked renderer；WebGPU 可用時記錄 adapter info，否則標記 unavailable。

避免每幀 `console.log`、高頻 React state 更新或同步 GPU readback。效能診斷在 QA/benchmark 模式才啟用詳細分段量測；正式使用僅保留必要低頻統計。

## 4. Phase B — 優先改善旋轉控制（保留 Codex 渲染後端）

### B1. 重現 Antigravity 的控制手感，做 A/B 而不是盲目套用

保持 Codex `GlobeEngine` 的獨立 engine 架構，不需為此改用 React Hook。將旋轉參數集中到 `src/scene/interaction/rotationConfig.ts`（或同等結構），保留 legacy profile 作為比較基準，新增 `antigravity-like` profile。

下列只是與已檢視原始碼對照的起始參數，可依實測調整，不是硬體最佳值。

```ts
export const rotationProfiles = {
  legacy: {
    radiansPerPixel: 0.008,
    damping: 15,
    minSampleSeconds: 0.016,
    inertia: 'velocity-decay',
    velocityDecay: 7,
    maxVelocity: 3,
  },
  antigravityLike: {
    radiansPerPixel: 0.0082,
    damping: 11,
    minSampleSeconds: 0.004,
    inertia: 'target-impulse',
    impulseFactor: 0.18,
    maxImpulse: 1.05,
    minReleaseVelocity: 0.25,
  },
} as const;
```

例如 `?rotation=legacy` 和 `?rotation=antigravity` 可作 QA 開關（不需要永久增加 UI）。第一輪保持渲染、模型、材質與 DPR 不變，只改控制演算法，測試是否單純改善手感。

- `pointerdown` 取消先前慣性，以目前實際 yaw 為基礎接管旋轉；不得跳回上一個 target。
- 指標取樣使用一致時間基準（`event.timeStamp` 或 `performance.now()` 擇一），按實際時間間隔計算速度；可使用 bounded EMA 或短窗口取樣改善尖峰，但先與 Antigravity 的原始取樣比較。
- 拖曳超過閾值時處理累積位移，避免第一段移動被吃掉或突然跳轉。保留 click vs drag 閾值與手機水平／垂直手勢判斷。
- rAF 中依 deltaTime 更新 yaw，不能固定每幀 lerp 係數；大 dt 或背景分頁恢復時防止跳動。正常拖曳應與螢幕更新率無關。
- 若實測仍有拖曳延遲，可另外測試直接跟手或較高 damping（如 20–30）於 drag 階段、較低 damping 於 release；不得預先假定數值越高或越低必定更好。
- 放手後試用 Antigravity 的 bounded target impulse，或保留 velocity-decay 取其較自然結果。兩者不可同時加總造成過度旋轉。使用最新有效速度，停住滑鼠再放手時不得突然甩動。
- `pointercancel`、`lostpointercapture`、blur、隱藏分頁、reduced motion 要正確清除慣性與 gesture 狀態。
- 保持 360° 無限旋轉、按鈕步進、focusMode 的最短角度、鍵盤與原先動畫方向；避免 0/360° 交界跳動。

參考核心數學（需要整合到現有 lifecycle，非直接貼上完整替代）：

```ts
// During drag: update targetYaw from pointer delta.
const deltaYaw = deltaX * radiansPerPixel;
targetYaw += deltaYaw;
lastVelocity = deltaYaw / Math.max(sampleDt, minSampleSeconds);

// Release, if the target-impulse profile is active and the sample is fresh.
if (!reducedMotion && Math.abs(lastVelocity) > 0.25) {
  targetYaw += THREE.MathUtils.clamp(lastVelocity * 0.18, -1.05, 1.05);
}
lastVelocity = 0;

// rAF: stable exponential damping.
const alpha = reducedMotion ? 1 : 1 - Math.exp(-damping * dt);
yaw += (targetYaw - yaw) * alpha;
if (Math.abs(targetYaw - yaw) < 0.0001) yaw = targetYaw;
```

若使用 velocity-decay profile，獨立處理 release velocity 積分與衰減。保留 reduced-motion 的無慣性／立即定位行為。將最終選擇與比較結果寫進報告。

## 5. Phase C — 降低 Codex 渲染與 CPU 負擔

根據 Phase A profiling 逐項實作、量測；每項最好能透過 QA 開關或獨立 commit 比較其效果。不要一次打開所有最佳化後便猜測根因。

### C1. 優先檢查 Raycasting 與 geometry batching 的交互影響

目前 `models.ts` 將同材質的 mesh 轉為 non-indexed geometry 並合併，能減少 draw calls。但 `pickables` 同時採用村落中的實際 mesh；合併後的大型 geometry 可能增加每次 CPU 三角形交點檢查成本。這是合理的待驗證假設，不代表 batching 本身一定有問題。

- 保留已完成的渲染 batching，不要無故拆回大量 draw calls。
- 分離 render geometry 與 interaction geometry。可為每種玩法建立低面數 click proxy，保留 mode ID；聖誕樹、木屋與雪地等遮蔽物使用貼合輪廓的低面數 occluder，或在需要時對實際幾何做窄相位精確 raycast。
- Proxy 只供 picking（獨立清單／layer，不必渲染），不得寫入可見畫面的顏色、深度或陰影，不應超出物件輪廓太多。
- broad phase 可先用世界座標、bounding sphere/box、前半球篩選；狹窄處、重疊與不確定結果再做精確檢查。可評估 `three-mesh-bvh` 但先量測，若採用請評估版本相容、建置時間與記憶體。
- label visibility 的 ray 只需要檢查到樣本點附近，使用有限 `far`；若共享 Raycaster，後續 pointer hit 必須重設 `near`/`far`，避免沿用 visibility ray 的距離限制。
- 不得只用 z 值就認定物件可點選。必須仍以真實遮擋關係判斷，禁止隔著樹或木屋點選背面玩法。
- 針對 0°、90°、180°、270° 與遮擋交界測試 picking parity；精確點選優先於 proxy 的速度。

### C2. 停止拖曳期間不必要的 label 工作

已檢視的 Codex `updateLabels()` 先執行 `visible()` 再判斷是否正在拖曳；即使最後隱藏標籤，仍可能為七種玩法進行 raycast。請確認目前版本，若仍存在則移除這項浪費。

- pointer drag start 時一次性隱藏標籤；拖曳中不執行完整 label occlusion 或更新 hidden DOM。
- 慣性期間可以低頻率計算或維持隱藏，待減速／停止後及時刷新。若產品保留可見標籤，投影與遮擋可分頻執行，但不可讓被遮擋的標籤仍能點擊。
- 靜止時只在 camera、yaw、viewport、selected/hovered 等相關資料改變時重新計算；一般雪花動畫不需觸發 label visibility。
- 鼠標未拖曳時，hover raycast 至多每個 rAF 一次，或依量測降至 15–30 Hz；使用最後 pointer 座標。相同 mode ID 不重複設定 cursor、ring visibility 或 dirty flag。
- Click 時同步確認當前精確 hit，不能使用過期 hover 結果。
- 只在 DOM transform、visibility、ARIA 真正變化時更新；禁止 label 每幀觸發 React re-render。選取、鍵盤及可及性入口照常運作。

### C3. Matrix updates 與 frame loop

- 檢查 `scene.updateMatrixWorld(true)` 是否在每個 rAF、每個 raycast 與 renderer 內部重複執行；只在 world transform 需要時更新，並確保 picking 前 matrix 最新。
- 靜態子物件與共享幾何適合快取；如果使用 `matrixAutoUpdate=false`，初始及必要更新仍要明確呼叫，且村落子樹須正確繼承旋轉矩陣。
- 重用暫存 Vector2/Vector3/Matrix、ray hit 陣列，避免熱路徑大量 allocation 與 GC spike。`getBoundingClientRect()` 等可快取的 layout 讀取應於 resize 或需要時刷新，不要與大量 DOM 寫入交錯造成 layout thrashing。
- 保持單一動畫 loop，避免 StrictMode 重建 engine 或 fallback/retry 時留下第二個 rAF、listener、GPU 資源；確保 cleanup 完整。
- reduced motion 或背景頁籤不做無意義連續繪製；雪花開啟時仍維持正常動畫。

### C4. Shadow、glass、DPR 與 GPU 成本

保留 Codex 原本的 Fresnel 玻璃外觀和其 shader 效果，不要直接改成 Antigravity 的玻璃。若 profiling 顯示 GPU 才是瓶頸，依次比較：

1. 在相同 DPR 下暫時關閉 shadow 以隔離成本（僅診斷），再決定是否降低 shadow map resolution、減少不必要的 shadow casters、使用 bake/contact shadow，或在拖曳期間分頻更新。停止後刷新完整陰影；預設不刪除陰影。
2. 暫時停用玻璃／雪花及各 light pass 比較成本（僅診斷），保留正式美術。如果玻璃 shader 或 overdraw 昂貴，維持相同視覺進行 shader simplification。
3. 對高 DPR／低階 GPU 實作 adaptive quality：維持現有 1.75/1.5 上限，視長時間 frame-time 壓力降低 render scale，初始建議測試 DPR 1.0–1.75；避免逐幀改變 DPR 造成 render target 重建或解析度閃爍。使用 hysteresis、冷卻時間與逐步恢復，輸入事件座標與 canvas CSS 尺寸不受影響。報告必須區分固定 DPR 最佳化收益與畫質調整收益。
4. 依 profiling 評估 InstancedMesh、靜態 geometry caching 或 texture baking。Codex 已有 batching 與單一 `THREE.Points` 雪花，不要把既有功能重寫成多個 Mesh，也不要僅為使用 vgpu 而將 210 個雪花強制改成 compute shader。

## 6. Phase D — 評估 WebGPU/vgpu，但不強制遷移

使用者觀察 Antigravity 比較順，WebGPU 是值得測試的可能因素，而非必然答案。Antigravity 使用 vgpu 的主要證據是 `vgpu/three` + WGSL 雪地材質；其場景管理與 render backend 仍由 Three.js 負責。Codex 目前已是 WebGL renderer，安裝 skill 不會自動啟用 WebGPU。

### D1. 確認 vgpu 的使用方式

專案目前含 `.agents/skills/vgpu/SKILL.md` 與相關文件，先閱讀已安裝的 skill；若缺少，才在目標專案執行：

```bash
npx skills add vercel-labs/vgpu
```

必要時讀取已安裝套件的文件與型別，按實際版本選擇 `vgpu`/Three.js 相容的 API，避免直接使用不確定的函式或盲目更新依賴。`npm install vgpu` 是函式庫安裝，不等於 skill 安裝。

參考：https://github.com/vercel-labs/vgpu 。**不需要部署到 Vercel。** WebGPU 在支援且啟用硬體加速的瀏覽器 secure context 可用，一般本機 `localhost` 或 `127.0.0.1` 即可；其他裝置使用普通 HTTP LAN IP 時可能沒有 secure context。正式部署可以在任何合適的 HTTPS 主機上。

### D2. 何時才新增 WebGPU 路徑

當 Phase A–C 後仍有顯著差距，或 Antigravity 預設 WebGPU 與其 WebGL fallback 有明確差距時，建立小型 WebGPU spike。現有 WebGL 路徑必須繼續可用，先不要改變預設 renderer。

- 建議新增 `src/scene/renderer/createRenderer.ts` 或同等 renderer adapter，保留 Codex `GlobeEngine` 的 scene、camera、rotation、picking 與 UI 接口。
- `navigator.gpu.requestAdapter()` 與 `WebGPURenderer.init()` 都需完整錯誤處理，確認實際 backend 而非僅 constructor 名稱。使用新的 canvas 建立 fallback；WebGPU/WebGL context 不應競爭同一 canvas。處理 resize、dispose、device/context loss 與 async initialization cancellation。
- 用 `?renderer=webgl`、`?renderer=webgpu` 或同等 QA 選項控制後端；WebGPU unavailable 時回退到 WebGL 並呈現實際 backend。若原有 `GlobeEngine` 是同步 constructor，需安全處理 asynchronous renderer 初始化，並保留 `onReady` / retry 的語義。
- Codex 目前玻璃是自訂 GLSL `ShaderMaterial`，**不能直接假設在 WebGPURenderer 下相容**。如需 WebGPU，使用版本相容的 TSL/NodeMaterial 或 `vgpu/three` WGSL exports 重建相同 Fresnel 與反光效果，並檢查 shader 色彩管理、透明混合、depthWrite、renderOrder、PMREM environment 與陰影支援。保留原 WebGL shader。
- WebGPU 與 WebGL 比較應盡量維持相同幾何、相機、解析度、陰影、材質效果、粒子數、輸入 profile，避免把改畫質誤判成 API 加速。
- 只有 benchmark 證明 WebGPU 在目標裝置有收益，且視覺一致、相容與 fallback 測試通過，才考慮設為預設。若 WebGL 最佳化已達目標，保持 WebGL 預設即可，無須為使用 vgpu 重寫引擎。

## 7. 測試與驗收

### 7.1 功能／視覺（硬性條件）

- [ ] 預設顯示 Codex 的既有水晶球造型，非 Antigravity 場景。
- [ ] 以固定 yaw 0°、90°、180°、270° 比較修改前後 screenshots；完整底座、玻璃、七種模型、色彩、場景相對位置與 UI 保持一致。雪花隨機性及暫時畫質變化須分開看待，必要時固定 random seed／time 以利比較。
- [ ] 滑鼠左右拖曳、快速反向、抓住尚在旋轉的村落、放手滑行均平順，不瞬移、不突然倒轉、不無限漂移。
- [ ] 連續旋轉超過一圈，可找到七種不同玩法；初始視角不呈現七種玩法的正面列表（可及性選單不受限制）。
- [ ] 中央遮擋與點選規則正確；drag 不誤判 click、透過標籤與模型皆可正常選取。
- [ ] 手機水平拖曳不破壞垂直捲動、tap 正確、reduced motion 與鍵盤支援未退化。
- [ ] 既有 RWD、panel、fallback、context loss/retry 測試通過，console 無未處理錯誤、無 renderer lifecycle leak。
- [ ] 若引入 WebGPU，兩種 backend 都通過功能測試，WebGPU unavailable/device lost 時可回到可用 WebGL 或既有可及性入口。

### 7.2 效能（以測得數據為準）

- 桌面參考目標：60Hz 裝置上持續拖曳平均接近 60 FPS、P95 frame time 不超過約 20ms，減少 33.3ms 以上長幀。高更新率裝置另依實際更新率報告；不能聲稱所有硬體穩定 60 FPS。
- 手機參考目標：實體裝置至少接近 30 FPS；僅有 mobile viewport 或模擬觸控不等於實體手機效能驗收。
- 在同樣的裝置、後端資訊、viewport、DPR 與畫質下，優先以 Antigravity 的持續拖曳結果作為目標：P95 frame time、長幀率、輸入追蹤誤差與停止手感接近或更好。若 Antigravity 實測也有瓶頸，仍以改善 Codex 體驗為目的，不須刻意複製缺點。
- 保留 before/after 每一輪結果；改善至少應在某一項關鍵瓶頸與拖曳體驗指標有一致證據，並列出其他指標是否退化。
- 若無法取得相同實體裝置、GPU 或參考 repo 執行環境，完成本機可驗證項目並明確標記未驗證的對比，提供使用者可以重現的指令。不得捏造 benchmark 或宣布未完成的驗收已通過。

### 7.3 執行既有檢查

```bash
npm run typecheck
npm run lint
npm run build
npm test
npm run test:production
```

先查看實際 `package.json`，若 script 名稱已改則使用目前對應命令。正常依賴安裝用 lockfile 可重現的 `npm ci`；只有確定必要時新增／更新 dependency 並更新 lockfile。若 Playwright browser 缺失，依官方流程安裝可用 browser；若環境受限，記錄失敗及原因，不跳過測試並宣稱全部通過。

## 8. 交付物與工作順序

建議依序實作：

1. 基線：同環境 benchmark，確認 GPU backend，記錄兩個 commit，找出 CPU、GPU 或操作演算法問題。
2. 控制：在 Codex engine 中 A/B Antigravity 旋轉 profile；驗證 drag、release、反向、touch。
3. CPU：避免拖曳 label raycast、節流 hover、精簡 matrix updates，必要時新增 picking proxy／BVH。
4. GPU：按 profiler 結果改善陰影、render scale、shader、幾何處理；保持原設計。
5. 視需要測試 WebGPU/vgpu；只採用證實有益且能維持視覺的實作。
6. 重新 benchmark、執行既有及新增測試、保存截圖與報告。

要求產出（檔名可依 repo 慣例調整）：

```text
artifacts/rotation-optimization/
  baseline-codex.json
  baseline-antigravity.json
  after-rotation.json
  after-cpu.json
  after-gpu.json                 # 若執行
  backend-comparison.json        # 若執行
  final-codex.json
  screenshots/                   # fixed yaw before/after
scripts/benchmark-globe.mjs      # 或等效 Playwright benchmark
tests/rotation-performance.spec.ts # 或整合既有測試
ROTATION_OPTIMIZATION_REPORT.md
```

不能取得的測試不要創造假的 JSON；在報告以 `not measured` / `unavailable` 標示原因。Benchmark 輸出至少包含 repo commit、環境、scenario、profile、backend、實際 DPR、樣本數、frame-time 指標、draw calls/triangles、可用時的分段耗時與原始 samples。新增指令應在 README 或報告中有執行方式。

最終報告應包含：

- Codex 原本比較卡的已確認原因，以及尚未確認的假設。
- 修改檔案與各項最佳化，保留／未採用 Antigravity 機制的理由。
- 前後 benchmark 比較表（不同畫質或不同硬體需明確標示，不混成同一結論）。
- 最終使用的 renderer、rotation profile、是否使用 vgpu runtime，以及其選擇依據。
- 視覺回歸截圖、功能測試結果、尚存限制、使用者本機重測方法。

## 9. Definition of Done

本任務成功的判準不是「用了 WebGPU」或「使用了 vgpu」，而是：

**使用者看到的仍是原本喜歡的 Codex 水晶球，但轉起來具有接近或優於 Antigravity 的流暢度與手感；所有七種玩法、真實 3D 遮擋、視覺風格、手機及桌面操作均得到保留。改善有可重現的量測支持。**

目前不需要登入、多人房間、後端資料庫或任何新的遊戲玩法。本次只處理首頁旋轉與渲染效能。
