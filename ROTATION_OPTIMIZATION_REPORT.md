# Snow Globe 旋轉與渲染效能報告

已完成首頁旋轉控制與 CPU 熱路徑最佳化，保留 Codex 原本的水晶球、玻璃 shader、場景模型、光照、陰影、雪花及首頁 UI。同機、同 viewport、同 DPR 1 的正式建置測試中，持續拖曳的五輪中位數由 **10.1 FPS / P95 150 ms** 改善為 **60.0 FPS / P95 16.7 ms**，接近 Antigravity 的 60.0 FPS。四個固定角度的整頁截圖前後完全相同。實體手機與實體螢幕端到端延遲尚未量測。

## 版本與量測條件

- Codex 基線 commit：`7d9b34bcef98e68efe5dbba987000116eb74f695`；after 是此版本上的工作目錄修改，未提交或推送。
- Antigravity 唯讀參考 commit：`b75ffaaaf34b306c4fb2797c52858009432ded66`。閱讀了其旋轉、renderer、picking、station 及場景更新程式；原始參考 checkout 保持乾淨，沒有修改其遠端。
- 時間：2026-11-30（Asia/Taipei）；JSON 時間戳採 UTC。
- Windows 11 Home 10.0.26300、Intel Iris Xe、driver 30.0.101.1660；Chromium 159.0.8154.6，硬體 ANGLE D3D11，並非 SwiftShader。
- 實體面板 2880×1800、90 Hz、系統縮放 200%。本次 headless rAF 實際約 60 Hz，因此只能證明約 60 Hz 的測試路徑，不能宣稱實體 90 FPS。
- 每次只開一個被測 GPU 頁面，各版本依序測試。使用 production bundle，benchmark instrumentation 僅於明確的 benchmark mode 啟用。
- 桌面 viewport 1440×900。DPR 1 時 Codex canvas CSS 902.375×623、buffer 902×623；Antigravity CSS/buffer 656×702。保留各自原版構圖，兩者並非相同模型、材質與 canvas 面積的純 renderer API 實驗。Codex before/after 的構圖、buffer、DPR 完全一致。
- 額外 device DPR 2 測試對應系統 200%：Codex 桌面原上限 1.75、buffer 1579×1090；手機上限 1.5、buffer 585×570。Antigravity 桌面原上限 2、buffer 1312×1404。高 DPR 跨專案比較必須連同此差異閱讀。
- 手機為同一台電腦上的 390×844 touch emulation，**不是實體手機 GPU**。

環境原始資料見 [hardware.json](artifacts/rotation-optimization/hardware.json) 及每份 benchmark 的 `environments`。所有完整輸出都有 `completedAt`；中斷的 pilot 不作結論。

## 已確認的瓶頸

原版靜止時已接近 60 FPS，不能用舊的 idle FPS 推論拖曳體驗。持續旋轉時，`updateLabels()` 在判斷「拖曳中要隱藏標籤」之前，仍呼叫 `visible()`，對七種玩法執行大量實際三角形射線測試。render batching 合併了大型 non-indexed geometry，降低 draw calls，卻使未加速的 triangle picking 很昂貴。hover 也會同步觸發大量相同查詢。

本次主基線拖曳的 occlusion CPU 平均 **95.9 ms/frame**，CPU frame 平均 97.6 ms；有效 GPU timer 的 P50/P95 約 7.55/9.75 ms。最主要的限制是 CPU 查詢與主執行緒阻塞，而不是必須換成 WebGPU。

逐步實驗也支持此結論：保留舊 CPU 路徑，只替換控制器仍然卡頓；僅略過標籤查詢，或保留查詢但使用 BVH，皆恢復至約 60 FPS。這是實測結果，不是從 draw calls 數量猜測的排名。

| 五輪拖曳實驗，DPR 1 | FPS 中位數 | P95 frame ms | 說明 |
|---|---:|---:|---|
| 原版 Codex | 10.1 | 150.0 | 原始程式快照 |
| 僅 Antigravity 控制 profile，舊 CPU | 7.2 | 250.1 | 未解決主執行緒瓶頸 |
| 僅 responsive 控制，舊 CPU | 7.6 | 266.6 | 追蹤誤差變小，但仍卡頓 |
| 舊 CPU + labels-off 診斷 | 60.0 | 16.7 | 僅 benchmark ablation |
| 舊 CPU + 精確 BVH 診斷 | 60.0 | 16.7 | 保留 label 查詢 |
| 最終完整最佳化 | 60.0 | 16.7 | 正常標籤、玻璃、雪花、陰影 |

控制限定實驗的 FPS 比原版更低，沒有將其隱藏或解讀為改善。阻塞中的事件合併、較新的目標角度與不同旋轉路徑會影響工作量；此階段不能證明單一 damping 常數造成 FPS 差異。消除 CPU 瓶頸後，另在相同 Codex 場景比較兩個控制 profile。

## 最終控制與程式修改

| 檔案 | 改動及目的 |
|---|---|
| `src/scene/interaction/rotationConfig.ts` | 集中 legacy、antigravity、responsive 參數；支援 QA query A/B |
| `src/scene/interaction/RotationController.ts` | 與 dt 無關的指數阻尼、有界 impulse、取樣濾波、重抓與取消狀態 |
| `src/scene/interaction/ScenePicker.ts` | 精確 triangle BVH、有限距離 label ray、原生 picking parity、資源清理 |
| `src/scene/GlobeEngine.ts` | 拖曳略過隱藏標籤、hover 合併與節流、靜態矩陣快取、DOM 寫入去重、rolling metrics |
| `src/scene/SnowGlobeCanvas.tsx`、`src/scene/benchmark/*` | benchmark instrumentation 僅限 benchmark mode；正式版不暴露 globals |
| `scripts/benchmark-globe.mjs`、`prepare-benchmark.mjs`、`summarize-rotation.mjs` | 可重現正式版、唯讀快照、原始資料與彙整 |
| `scripts/compare-globe-screenshots.mjs`、tests、production smoke | 視覺、互動、選取深度與正式 bundle 回歸 |

採用 Antigravity 的 **0.0082 rad/px、最短速度取樣 4 ms、有界 target impulse（velocity×0.18，最多 ±1.05 rad）**。保留 Codex 的獨立 engine，而非改成 React render loop。預設 responsive 在拖曳中使用 damping 30，放手使用 11；35 ms EMA 平滑速度，速度方向反轉時立即採新方向。停止滑鼠超過 100 ms 才放手不會突然甩動。

pointerdown 以當前實際 yaw 接管，不跳回舊 target；跨過 8 px 閾值時納入完整累積位移。保留多圈旋轉、最短角度 focus、按鈕、鍵盤、click/drag 區分及觸控垂直捲動。pointercancel、lost capture、blur、隱藏分頁清除 gesture 與慣性；恢復時限制 dt。reduced motion 即時定位、無慣性且按需繪製。

`?rotation=legacy`、`?rotation=antigravity` 可手動比較，預設 responsive。`?cpu=legacy` 可重現較慢路徑；benchmark 的 `ablation=labels-off`、`ablation=bvh` 僅供隔離瓶頸。

### Picking 與 label

選擇 **three-mesh-bvh 0.10.0**，與本專案 Three 0.187 型別及 peer dependency 相容。使用實際版本的 `targetLeafSize`、CENTER 與 indirect tree；沒有以過大的低面數 proxy 取代物件輪廓，也沒有重新排序可見三角形。

所有原有不透明 pickables 都參與最近交點排序，中央聖誕樹與木屋仍擋住背後物件。玻璃、雪花不攔截點選。label ray 只查到樣本附近，成功後提早返回；下一次 pointer hit 明確重設 far=Infinity。Click 同步查詢當前精確交點，不沿用舊 hover。

拖曳開始只隱藏一次標籤，拖曳與尚未停止的旋轉期間不做 label 遮擋；停止後恢復。靜止時僅 dirty 狀態才重算。hover 每個 rAF 至多一次、最高 30 Hz；相同 mode 不重複更新 cursor、ring、ARIA 或 DOM。投影向量與 hit 陣列重用，rect 於 resize/scroll 更新。

52 棵 BVH 新增 node/indirect buffer 共 **1,111,432 bytes，約 1.06 MiB**。完整測試的單次建樹約 150 ms，補測約 59–79 ms，均在 ready 前執行一次。`includingGeometryBytes=11,907,276` 含原有幾何，不能當作新增記憶體。新增 MIT 授權附於 `public/licenses/`。這是以少量啟動成本與記憶體換取持續互動效能的取捨。

## 前後效能比較

下表為**五輪各自統計值的中位數**，不是合併所有 frame 後再取 percentile。每輪約五秒，先冷互動再 warm up；持續拖曳為兩段各 2.5 秒、440 CSS px 的真實 pointer strokes，累計 880 px，超過一圈。其餘包括 idle、快速甩動、反向與重抓、hover/click、手機水平觸控及垂直捲動。

### 桌面 DPR 1 持續拖曳

| 指標 | Codex before | Antigravity 預設 | Antigravity 強制 GL | Codex after |
|---|---:|---:|---:|---:|
| 實際 backend | WebGL | **WebGL** | WebGL | WebGL |
| 平均 FPS | 10.06 | 60.00 | 59.81 | **60.00** |
| frame P50 ms | 116.6 | 16.7 | 16.7 | **16.7** |
| frame P95 ms | 150.0 | 16.7 | 16.7 | **16.7** |
| frame P99 ms | 166.7 | 16.8 | 16.8 | **16.8** |
| 1% low FPS | 6.00 | 59.52 | 47.79 | **59.52** |
| >33.3 ms 比例 | 80.39% | 0% | 0.33% | **0%** |
| >50 ms 比例 | 80.39% | 0% | 0% | **0%** |
| 輸入 capture→CPU render 完成 P95 ms | 148.2 | 9.2 | 9.0 | **12.5** |
| 拖曳角度追蹤誤差 P95 rad | 0.1685 | 0.1393 | 0.1372 | **0.0518** |

最終五輪 FPS 為 60.00、59.82、60.00、60.00、59.61；P95 為 16.7、16.8、16.7、16.7、16.7 ms。相較 Antigravity，frame pacing 已接近，追蹤誤差較小；本組輸入至 render 的估計值 12.5 ms 比其 9.2 ms 稍高，沒有宣稱每項指標都勝出。

1% low 定義固定為 `1000 / mean(最慢 ceil(N×1%) 個 frame intervals)`。輸入時間從 capture listener 到 CPU render 結束，**不含實體螢幕呈現與掃描延遲**，也不等同 GPU time。CDP planned/sent/ack、瀏覽器實際 pointer events 與逐幀 yaw 全部保存；主執行緒阻塞下的事件合併沒有被理想化輸入取代。

### 操作手感與其他情境

在同一個已最佳化 Codex 場景內，Antigravity profile 拖曳誤差 P95 為 **0.1338 rad**，responsive 補測為 **0.0457 rad**，減少約 66%；兩者皆約 60 FPS。這個 A/B 比跨專案比較更能分離 damping 的影響。

| 指標 | Codex before | Antigravity 原版 | Codex after |
|---|---:|---:|---:|
| 快速甩動後達到最終放手位移 90% | 559.6 ms | 207.8 ms | **210.8 ms** |
| 放手至誤差 <0.001 rad | 1982.9 ms | 660.0 ms | **658.5 ms** |
| 甩動後 yaw 位移 | −0.963 rad | −1.432 rad | −1.280 rad |
| 反向拖曳取樣反應 P95 | 103.1 ms | 81.8 ms | **16.0 ms** |
| 反向拖曳 FPS / frame P95 | 9.9 / 133.4 ms | 60.0 / 16.8 ms | **60.0 / 16.7 ms** |
| Hover/click FPS / frame P95 | 8.4 / 150.0 ms | 60.0 / 16.7 ms | **60.0 / 16.8 ms** |

放手位移包含尚未追上的 drag target，故總位移可大於新增 impulse 的 1.05 rad 上限。90% 以放手當下到本輪最後 yaw 的位移定義。反向反應以按住時 pointer dx 改變符號，到後續第一個 yaw 差分同方向的 rAF 樣本估算；不是實體輸入延遲。原始轉折與逐輪結果見 [motion-analysis.json](artifacts/rotation-optimization/motion-analysis.json)。同場景 Antigravity profile 的反向反應約 81.7 ms。

### 高 DPR 與觸控模擬

| 條件 | Before FPS / P95 ms | After FPS / P95 ms |
|---|---:|---:|
| 桌面 device DPR 2，實際 1.75，持續拖曳 | 6.0 / 433.3 | **60.0 / 16.7** |
| 390×844，實際 DPR 1，觸控情境 | 29.8 / 133.3 | **59.4 / 16.8** |
| 390×844，device DPR 2，實際 1.5，觸控情境 | 18.6 / 216.7 | **57.6 / 16.8** |

沒有降低 render scale。高 DPR Antigravity 原上限為 2，拖曳中位數 35.7 FPS / P95 50 ms；因其 canvas、材質、模型與實際 DPR 不同，不能把此差距歸因於單一引擎 API。

**例外樣本完整保留：**最終高 DPR 桌面有一輪 49.7 FPS / P95 33.4 ms，其餘四輪約 60。最終 DPR 1 觸控第五輪為 **21.7 FPS / P95 116.7 ms**，另四輪為 59.4、59.8、59.6、56.6。該慢輪 CPU frame P95 10.3 ms，但有效 GPU query P95 58.6 ms，顯示此輪另有 GPU 端壓力；外部原因未確認，不能武斷歸因於溫度或省電模式。不能宣稱所有試次、所有裝置均穩定 60 FPS。

### CPU、GPU 與繪製成本

為補齊移動中 draw calls 與明確 village matrix 計時，另各做五輪 `baseline-cpu-detail`、`final-cpu-detail`。下表只比較這對補測，不混用主表的 frame window；CPU 計時有量測與瀏覽器排程誤差。

| 持續拖曳成本 | Before | After |
|---|---:|---:|
| CPU frame 平均 | 117.339 ms | **2.397 ms** |
| CPU occlusion 平均 / P95 | 115.333 / 217.9 ms | **0.002 / 0 ms** |
| CPU matrix 平均 | 0.123 ms | 0.078 ms |
| CPU rotation 平均 | 0.002 ms | 0.003 ms |
| CPU scene animation 平均 | 0.017 ms | 0.027 ms |
| CPU render submission P95 | 2.4 ms | 3.2 ms |
| 真正 GPU elapsed P50 / P95 | 7.74 / 10.64 ms | 10.04 / 12.78 ms |
| 移動中 draw calls / triangles 中位數 | **154 / 251,304** | **154 / 251,304** |
| 靜止 draw calls / triangles | **82 / 129,460** | **82 / 129,460** |
| Mesh / material 數 | **88 / 55** | **88 / 55** |

After 主動拖曳期間的 occlusion 次數為 **0**；表中極小平均值來自 scenario 開始、重抓與停止邊界。Hover 情境的 input hit 平均由 13.585 降至 0.067 ms/frame。label projection、labelsTotal、hit、rotation、matrix、animation 與 render 的逐幀分段均見原始 JSON；labelsTotal 包含 occlusion，某些 matrix 工作亦在 render 內，因此不能把各欄簡單相加。

GPU 是 `EXT_disjoint_timer_query_webgl2` 每八幀的非同步 query，僅收集已完成且非 disjoint 結果，沒有同步 readback。CPU `renderer.render()` 耗時另列，沒有冒充 GPU time。After GPU time 沒有降低；實際持續繪製、相位、陰影與排程不同，這次收益主要在 CPU。原有陰影仍於場景移動時更新，沒有為數字永久關閉陰影或粒子。

### 第一次互動

warm-up 前另存 `cold`，沒有併入五輪穩態結果：桌面首次 swipe 的 before 最大 frame **283.3 ms**、P95 150 ms；after 最大/P95 **16.8 ms**。模擬手機首次 touch 的 before 最大 200 ms、P95 166.7 ms；after 最大 **133.3 ms**、P95 16.8 ms，仍有首次觸控長幀。這是 ready 後第一輪互動，不包含載入與上面的 BVH 建樹時間；不是完整 navigation-to-interactive 指標。

## Renderer、vgpu、WGSL 決策

閱讀已安裝的 `.agents/skills/vgpu/SKILL.md`、`scene.md` 及本機 vgpu 0.6.0 的 performance/browser testing 文件。評估了 Antigravity 的 Three WebGPURenderer 優先初始化、失敗後 fresh canvas 的 WebGL fallback、`vgpu/three` TSL exports 與 WGSL 雪地材質。

本機雖能取得 WebGPU adapter，但 **Antigravity 預設實際跑的是 WebGL fallback**；強制 WebGL 的效能亦接近。沒有量到其 WebGPU 成功路徑，因此不宣稱 WebGPU 加速，也不替它吞掉的初始化例外臆測原因。

最終維持 **Three.js 0.187 / WebGL 2 / 原 Fresnel GLSL ShaderMaterial**，vgpu 仍是開發文件工具，沒有 runtime import。未新增 WGSL 或第二個 renderer。CPU 最佳化已達到同環境的參考流暢度，沒有規格所述需進一步 spike 的顯著差距；遷移還需重做 GLSL glass 的 TSL/NodeMaterial 等價實作與相容測試，目前沒有量測依據支持這項成本。也未採用 adaptive DPR、降低 shadow map 或刪模型，避免不必要的畫質改變。

BVH 官方 API 參考：[three-mesh-bvh README](https://github.com/gkjohnson/three-mesh-bvh)，實作用已安裝 0.10.0 型別核對。

## 視覺與功能驗收

0°、90°、180°、270° 的 before/after 整頁 PNG 採相同 viewport、DPR、reduced motion 與穩定陰影，沒有遮罩。四對 **changed pixels=0、RMS=0、max delta=0，PNG SHA-256 亦相同**。動態雪花不在這個凍結畫面比較內；正式預設雪花及慣性仍啟用。

| 角度 | 原版 | 最終 |
|---|---|---|
| 0° | [before](artifacts/rotation-optimization/screenshots/baseline-codex-0.png) | [after](artifacts/rotation-optimization/screenshots/final-codex-0.png) |
| 90° | [before](artifacts/rotation-optimization/screenshots/baseline-codex-90.png) | [after](artifacts/rotation-optimization/screenshots/final-codex-90.png) |
| 180° | [before](artifacts/rotation-optimization/screenshots/baseline-codex-180.png) | [after](artifacts/rotation-optimization/screenshots/final-codex-180.png) |
| 270° | [before](artifacts/rotation-optimization/screenshots/baseline-codex-270.png) | [after](artifacts/rotation-optimization/screenshots/final-codex-270.png) |

[visual-regression.json](artifacts/rotation-optimization/visual-regression.json) 保存完整比較。[source-manifest.json](artifacts/rotation-optimization/source-manifest.json) 證明 `models.ts`、`App.tsx`、`styles.css`、`gameModes.ts` 與基線內容雜湊相同，沒有搬入 Antigravity 模型或改七種玩法資料。

已執行並通過：

- `npm run typecheck`、`npm run lint`、`npm run build`、`git diff --check`。
- **`npm test`：19 項通過，0 失敗**。保留原 14 項七玩法實際 mesh 選取、360°、遮擋、拖曳不誤點、鍵盤、reduced motion、手機捲動/tap/cancel、RWD panel、初始化失敗及 context loss/retry；另加控制穩定性、30/60/120 Hz、一段閾值累積、blur 重抓、BVH parity。
- BVH parity 在 **14 個角度、490 條 ray** 對原生 Three 精確選取比較 ID 與距離，包括精確 0/90/180/270° 及遮擋邊界。
- `npm run test:production` 通過：真正載入目前 `dist` 的 `index-BqoAYEh5.js`、選取及確認玩法，console errors 為空；`__globe`、`__GLOBE_BENCH__` 均不存在。
- `npm run benchmark:visual` 通過四角度整頁比較。

測試圖與新效能回歸資料在 `artifacts/rotation-optimization/regression/`，production smoke 在 `artifacts/rotation-optimization/production/`。舊 `artifacts/` 根目錄證據及 `IMPLEMENTATION_REPORT.md` 未覆寫。舊報告約 54 FPS 的不同樣本窗口不作本次持續拖曳基線。

## 重現方式與資料索引

一般功能與正式版：

```sh
npm ci
npm run typecheck
npm run lint
npm run build
npm test
npm run preview -- --port 4173
# 另一終端機
npm run test:production
```

正式最佳化 benchmark（詳細儀器僅於此 mode 編譯）：

```sh
npm run build -- --mode benchmark --outDir .context/rotation/final-dist
npm run preview -- --outDir .context/rotation/final-dist --port 4177 --bypass-lock
# 另一終端機；一次只執行一組 benchmark
npm run benchmark -- --url=http://127.0.0.1:4177 --out=artifacts/rotation-optimization/local-retest.json --label=local-retest --trials=5
# 高 DPR，可換輸出檔名避免覆寫
npm run benchmark -- --url=http://127.0.0.1:4177 --out=artifacts/rotation-optimization/local-dpr2.json --label=local-dpr2 --trials=5 --dpr=2
```

同場景控制 A/B 的 URL 加 `?rotation=antigravity`；舊 CPU 路徑加 `?cpu=legacy`。完整 before 使用指定 commit 的 `git archive` 快照（勿 checkout 覆蓋目前修改），參考也使用獨立 archive。`node scripts/prepare-benchmark.mjs .context/rotation/baseline` 或 `node scripts/prepare-benchmark.mjs .context/rotation/antigravity --reference` 只允許修改 `.context/rotation/` 內的測試副本，加入 probe 後用該副本的 Vite 建置；不更動原 repo。benchmark 的 `--sha=<快照 SHA>` 記錄被測版本。原始 baseline 以當時獨立快照依賴建置，並非把新控制器設為 legacy 就冒充原始程式。

```sh
node scripts/summarize-rotation.mjs
npm run benchmark:visual
```

資料全部位於 [artifacts/rotation-optimization](artifacts/rotation-optimization/)：

- `baseline-codex.json`、`baseline-antigravity.json`、`baseline-antigravity-webgl.json`：各六情境×五輪，含冷互動。
- `after-rotation-antigravity.json`、`after-rotation.json`：各三情境×五輪，舊 CPU 的控制 A/B。
- `ablation-labels.json`、`ablation-bvh.json`：各瓶頸隔離的五輪測試。
- `final-codex.json`：最終六情境×五輪；`*-dpr2.json` 為高 DPR。
- `optimized-antigravity-profile.json`：已最佳化場景的另一控制 profile。
- `baseline-cpu-detail.json`、`final-cpu-detail.json`：各 drag/hover×五輪，含移動 draw counters 與完整 matrix 計時。
- `comparison.json`、`comparison-table.md`、`motion-analysis.json`：可由原始樣本重新彙整，沒有刪掉慢輪。

本機驗收支持「原有 Codex 視覺保留，桌面同機約 60 Hz 旋轉達到參考版本水準」。實體手機效能、面板 90 Hz 路徑及硬體 end-to-end latency **not measured**；沒有以模擬觸控替代這些實體驗收。
