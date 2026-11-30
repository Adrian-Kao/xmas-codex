import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const source = execFileSync(process.execPath, [resolve('node_modules/supabase/dist/supabase.js'), 'gen', 'types', '--schema', 'public'], { encoding: 'utf8', stdio: ['ignore','pipe','pipe'] });
if (!source.includes('export type Database')) throw new Error('Type generation returned an unexpected format.');
mkdirSync('src/types', { recursive: true });
writeFileSync('src/types/database.types.ts', source);
process.stdout.write('Generated public schema/RPC types from the running local database.\n');
