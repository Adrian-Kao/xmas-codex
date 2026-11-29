import { chromium, expect } from '@playwright/test';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';

const browser = await chromium.launch({ args: ['--enable-gpu'] });
const artifactRoot = 'artifacts/rotation-optimization/production';
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('http://127.0.0.1:4173/');
  const expectedModule = readFileSync('dist/index.html', 'utf8').match(/<script[^>]+src="([^"]+)"/)?.[1];
  expect(await page.locator('script[type="module"]').getAttribute('src')).toBe(expectedModule);
  await expect(page.locator('.globe-render')).toHaveAttribute('data-status', 'ready');
  await expect(page.locator('.scene-label[data-mode="heaven-hell"]')).toBeVisible();
  const debugExposed = await page.evaluate(() => typeof window.__globe !== 'undefined');
  const benchmarkExposed = await page.evaluate(() => typeof window.__GLOBE_BENCH__ !== 'undefined');
  expect(debugExposed).toBe(false);
  expect(benchmarkExposed).toBe(false);
  mkdirSync(artifactRoot, { recursive: true });
  await page.screenshot({ path: `${artifactRoot}/production.png`, fullPage: true });
  await page.locator('.scene-label[data-mode="heaven-hell"]').click();
  await expect(page.locator('.mode-panel')).toHaveAttribute('data-mode-id', 'heaven-hell');
  await page.getByRole('button', { name: '選擇此玩法', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('活動建立功能尚未開放');
  expect(errors).toEqual([]);
  const result = { status: 'passed', url: page.url(), title: await page.title(), expectedModule, debugExposed, benchmarkExposed, selected: 'heaven-hell', consoleErrors: errors, time: new Date().toISOString() };
  writeFileSync(`${artifactRoot}/production-smoke.json`, JSON.stringify(result, null, 2));
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
} finally { await browser.close(); }
