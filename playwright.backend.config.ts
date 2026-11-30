import {defineConfig} from '@playwright/test';
import {readFileSync} from 'node:fs';
const configuredUrl=process.env.VITE_SUPABASE_URL||readFileSync('.env.local','utf8').match(/^VITE_SUPABASE_URL=(.+)$/m)?.[1]?.trim();
if(configuredUrl!=='http://127.0.0.1:54321')throw new Error('Backend UI tests require this project local Supabase. Run npm run backend:env first.');
export default defineConfig({testDir:'./tests',testMatch:'backend-ui.spec.ts',fullyParallel:false,workers:1,timeout:120000,expect:{timeout:12000},reporter:[['list'],['json',{outputFile:'artifacts/backend/ui-results.json'}]],use:{baseURL:'http://127.0.0.1:5173',viewport:{width:1280,height:900},screenshot:'only-on-failure',trace:'off'},webServer:{command:'npm run dev -- --port 5173 --strictPort',url:'http://127.0.0.1:5173',reuseExistingServer:!process.env.CI}});
