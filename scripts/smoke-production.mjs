import { chromium, expect } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

const browser = await chromium.launch({ args: ['--enable-gpu'] });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('http://127.0.0.1:4173/');
  await expect(page.locator('.globe-render')).toHaveAttribute('data-status', 'ready');
  await expect(page.locator('.scene-label[data-mode="heaven-hell"]')).toBeVisible();
  const debugExposed = await page.evaluate(() => typeof window.__globe !== 'undefined');
  expect(debugExposed).toBe(false);
  mkdirSync('artifacts', { recursive: true });
  await page.screenshot({ path: 'artifacts/production.png', fullPage: true });
  await page.locator('.scene-label[data-mode="heaven-hell"]').click();
  await expect(page.locator('.mode-panel')).toHaveAttribute('data-mode-id', 'heaven-hell');
  await page.getByRole('button', { name: '選擇此玩法', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('活動建立功能尚未開放');
  expect(errors).toEqual([]);
  const result = { status: 'passed', url: page.url(), title: await page.title(), debugExposed, selected: 'heaven-hell', consoleErrors: errors, time: new Date().toISOString() };
  writeFileSync('artifacts/production-smoke.json', JSON.stringify(result, null, 2));
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
} finally { await browser.close(); }
