import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export function localConfig() {
  const cli = resolve('node_modules/supabase/dist/supabase.js');
  const output = execFileSync(process.execPath, [cli, 'status', '--output', 'json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const data = JSON.parse(output.slice(output.indexOf('{')));
  const url = data.API_URL || data.api_url;
  if (new URL(url).hostname !== '127.0.0.1' || new URL(url).port !== '54321') throw new Error('Only this project local stack is allowed.');
  return { url, key: data.PUBLISHABLE_KEY || data.ANON_KEY || data.anon_key, serviceKey: data.SECRET_KEY || data.SERVICE_ROLE_KEY || data.service_role_key, db: data.DB_URL || data.db_url };
}
export function writeLocalEnvironment() {
  const c = localConfig();
  if (!c.key || !c.serviceKey || !c.db) throw new Error('Supabase local status is incomplete.');
  mkdirSync('.context/backend', { recursive: true });
  writeFileSync('.context/backend/local-config.json', JSON.stringify(c));
  const path = '.env.local';
  let existing = ''; try { existing = readFileSync(path, 'utf8'); } catch { /* new local setup */ }
  const entries = existing.split(/\r?\n/).filter(line => line && !/^VITE_SUPABASE_(URL|PUBLISHABLE_KEY)=/.test(line));
  entries.push(`VITE_SUPABASE_URL=${c.url}`, `VITE_SUPABASE_PUBLISHABLE_KEY=${c.key}`);
  writeFileSync(path, entries.join('\n') + '\n');
  process.stdout.write('本機 Supabase 環境已寫入 .env.local；伺服器測試設定保存在忽略的 .context/backend/，未輸出金鑰。\n');
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) writeLocalEnvironment();
