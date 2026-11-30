import { spawnSync } from 'node:child_process';
import { readFileSync,writeFileSync,mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
const config=readFileSync('supabase/config.jsonc','utf8');if(!config.includes('"project_id": "xmas-codex"'))throw new Error('Unexpected local project');
const commands={start:['start','--exclude','logflare,vector,imgproxy,supavisor'],stop:['stop'],reset:['db','reset'],test:['test','db'],functions:['functions','serve','media-commit']};
const action=process.argv[2];if(!(action in commands))throw new Error('Unknown local action');
if(action==='reset'&&!process.argv.includes('--confirm-local-data-loss')){console.error('本機重建會清除現有房間、帳號與測試資料。確認後執行 npm run backend:reset -- --confirm-local-data-loss');process.exit(1);}
// No remote/link/project-ref/db-url flags are accepted by this wrapper.
const result=spawnSync(process.execPath,[resolve('node_modules/supabase/dist/supabase.js'),...commands[action]],{stdio:action==='start'?['inherit','pipe','inherit']:action==='test'?['inherit','pipe','pipe']:'inherit',encoding:'utf8'});
if(result.error)throw result.error;
if(action==='start'&&result.status===0)console.log('本機 Supabase 已啟動。API :54321、Studio :54323、Mailpit :54324。請執行 npm run backend:env 寫入環境設定。');
if(action==='test'){const output=(result.stdout||'')+(result.stderr||'');process.stdout.write(output);mkdirSync('artifacts/backend',{recursive:true});writeFileSync('artifacts/backend/db-test.txt',output);}
process.exit(result.status??1);
