import {defineConfig} from '@playwright/test';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
// 瀏覽器整合測試：用獨立的連接埠與暫存資料夾啟動伺服器（2568）與前端（5174），不會碰到開發中的資料。
const dataDir=mkdtempSync(join(tmpdir(),'giftexchange-ui-'));
export default defineConfig({testDir:'./tests',testMatch:'backend-ui.spec.ts',fullyParallel:false,workers:1,timeout:120000,expect:{timeout:12000},reporter:[['list'],['json',{outputFile:'artifacts/backend/ui-results.json'}]],use:{baseURL:'http://127.0.0.1:5174',viewport:{width:1280,height:900},screenshot:'only-on-failure',trace:'off'},
 webServer:[
  {command:'node --no-warnings server/index.ts',url:'http://127.0.0.1:2568/healthz',reuseExistingServer:false,env:{PORT:'2568',HOST:'127.0.0.1',DATA_DIR:dataDir,DIST_DIR:join(dataDir,'no-dist')}},
  {command:'npx vite --host 127.0.0.1 --port 5174 --strictPort',url:'http://127.0.0.1:5174',reuseExistingServer:false,env:{VITE_SERVER_URL:'http://127.0.0.1:2568'}},
 ]});
