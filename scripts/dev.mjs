// npm run dev：同時啟動伺服器（2567，存檔自動重啟）與前端 Vite（5173）。按 Ctrl+C 一起關閉。
import { spawn } from 'node:child_process';

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const children = [
  spawn(npm, ['run', 'dev:server'], { stdio: 'inherit', shell: process.platform === 'win32' }),
  spawn(npm, ['run', 'dev:web', '--', ...process.argv.slice(2)], { stdio: 'inherit', shell: process.platform === 'win32' }),
];
let stopping = false;
const stop = code => {
  if (stopping) return;
  stopping = true;
  for (const child of children) if (child.exitCode === null) child.kill();
  process.exit(code ?? 0);
};
for (const child of children) child.on('exit', code => stop(code));
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
