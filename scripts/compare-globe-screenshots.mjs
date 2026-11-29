import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { PNG } from 'pngjs';

const directory = 'artifacts/rotation-optimization/screenshots';
const comparisons = [];
for (const angle of [0, 90, 180, 270]) {
  const beforePath = `${directory}/baseline-codex-${angle}.png`;
  const afterPath = `${directory}/final-codex-${angle}.png`;
  const beforeBytes = readFileSync(beforePath), afterBytes = readFileSync(afterPath);
  const before = PNG.sync.read(beforeBytes), after = PNG.sync.read(afterBytes);
  if (before.width !== after.width || before.height !== after.height) throw new Error(`Viewport changed at ${angle}°`);
  let changed = 0, squared = 0, maxDelta = 0;
  for (let i = 0; i < before.data.length; i += 4) {
    let delta = 0;
    for (let channel = 0; channel < 3; channel++) { const d = Math.abs(before.data[i + channel] - after.data[i + channel]); squared += d * d; delta = Math.max(delta, d); }
    if (delta > 12) changed++;
    maxDelta = Math.max(maxDelta, delta);
  }
  const pixels = before.width * before.height;
  comparisons.push({ angle, beforePath, afterPath, width: before.width, height: before.height, changedPixelsOver12: changed, changedPercent: 100 * changed / pixels, rms: Math.sqrt(squared / (pixels * 3)), maxDelta, beforeSha256: createHash('sha256').update(beforeBytes).digest('hex'), afterSha256: createHash('sha256').update(afterBytes).digest('hex') });
}
const result = { method: 'Whole-page RGBA comparison at fixed yaw, reduced motion, settled shadows, matching viewport and DPR; threshold 12/channel, no masking', passed: comparisons.every(c => c.changedPercent <= .05), comparisons };
writeFileSync('artifacts/rotation-optimization/visual-regression.json', JSON.stringify(result, null, 2));
process.stdout.write(JSON.stringify(result, null, 2) + '\n');
if (!result.passed) process.exitCode = 1;
