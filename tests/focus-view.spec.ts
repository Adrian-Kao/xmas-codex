import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const artifacts = 'artifacts/focus-view';
mkdirSync(artifacts, { recursive: true });
async function ready(page: Page) {
  await page.goto('/');
  await expect(page.locator('.globe-render')).toHaveAttribute('data-status', 'ready');
  await page.evaluate(() => document.fonts.ready);
}
async function settled(page: Page, id: string) {
  await expect.poll(() => page.evaluate(id => {
    const d = window.__globe!.diagnostics();
    return d.focus.mode === id && !d.focus.transitioning && Math.abs(d.targetYaw - d.yaw) < .001;
  }, id)).toBe(true);
  return page.evaluate(() => window.__globe!.diagnostics());
}
function expectFramed(d: Awaited<ReturnType<typeof settled>>, id: string) {
  const object = d.objects.find(o => o.id === id)!;
  expect(Math.abs(object.position[0])).toBeLessThan(.01);
  expect(object.position[2]).toBeCloseTo(3.25, 2);
  expect(d.focus.position[2]).toBeLessThan(d.focus.homePosition[2] * .7);
  const bounds = d.focus.screenBounds!;
  expect(bounds.left).toBeGreaterThan(0); expect(bounds.right).toBeLessThan(d.bounds.width);
  expect(bounds.top).toBeGreaterThan(0); expect(bounds.bottom).toBeLessThan(d.bounds.height);
  expect(Math.abs((bounds.left + bounds.right) / 2 - d.bounds.width / 2)).toBeLessThan(d.bounds.width * .08);
  expect(Math.abs((bounds.top + bounds.bottom) / 2 - d.bounds.height / 2)).toBeLessThan(d.bounds.height * .08);
  expect(bounds.height).toBeGreaterThan(d.bounds.height * .25);
}

test('clicking a visible label rotates it to the front and smoothly zooms, with no description', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await ready(page);
  await page.screenshot({ path: `${artifacts}/desktop-overview.png`, fullPage: true });
  await page.locator('.scene-label[data-mode="zhuyin"]').click();
  await expect(page.locator('.globe-render')).toHaveAttribute('data-focus-mode', 'zhuyin');
  await expect(page.getByRole('button', { name: '返回雪景球全景' })).toBeVisible();
  const d = await settled(page, 'zhuyin'); expectFramed(d, 'zhuyin');
  await expect(page.locator('.mode-panel')).toHaveCount(0);
  const yaw = d.yaw; await page.waitForTimeout(250);
  expect((await page.evaluate(() => window.__globe!.diagnostics())).yaw).toBeCloseTo(yaw, 3);
  const parity = await page.evaluate(() => window.__globe!.checkPickingParity([[-.3, -.3], [0, 0], [.3, .3]]));
  for (const result of parity) {
    expect(result.accelerated.id).toBe(result.original.id);
    if (result.original.distance !== null) expect(result.accelerated.distance).toBeCloseTo(result.original.distance, 4);
  }
  await page.screenshot({ path: `${artifacts}/desktop-focused.png`, fullPage: true });
  await page.getByRole('button', { name: '返回雪景球全景' }).click();
  await expect(page.locator('.globe-render')).toHaveAttribute('data-focus-mode', 'overview');
  await expect.poll(() => page.evaluate(() => {
    const d = window.__globe!.diagnostics(); return Math.abs(d.focus.position[2] - d.focus.homePosition[2]);
  })).toBeLessThan(.01);
  expect(errors).toEqual([]);
});

test('all seven menu targets fit the focused camera and rapid retargeting takes the shortest turn', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); await ready(page);
  const ids = ['heaven-hell', 'zhuyin', 'emoji', 'keyword', 'secret-santa', 'anonymous-wishlist', 'draw-wishlist'];
  for (let i = 0; i < ids.length; i++) {
    const before = await page.evaluate(() => window.__globe!.diagnostics());
    await page.getByRole('button', { name: '玩法一覽', exact: true }).click();
    await page.locator('.mode-menu-item').nth(i).click();
    const d = await settled(page, ids[i]); expectFramed(d, ids[i]);
    expect(Math.abs(d.yaw - before.yaw)).toBeLessThanOrEqual(Math.PI + .001);
  }
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.getByRole('button', { name: '玩法一覽', exact: true }).click();
  await page.locator('.mode-menu-item').nth(2).click();
  await page.getByRole('button', { name: '玩法一覽', exact: true }).click();
  await page.locator('.mode-menu-item').nth(5).click();
  expectFramed(await settled(page, 'anonymous-wishlist'), 'anonymous-wishlist');
  await page.keyboard.press('Escape');
  await expect(page.locator('.globe-render')).toHaveAttribute('data-focus-mode', 'overview');
  await expect(page.getByRole('button', { name: '返回雪景球全景' })).toHaveCount(0);
});

test('touch picking focuses the object, survives resize, and horizontal dragging unlocks it', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
  const page = await context.newPage();
  try {
    await ready(page);
    const d = await page.evaluate(() => window.__globe!.diagnostics());
    const object = d.objects.find(o => o.id === 'zhuyin')!;
    const canvas = (await page.locator('canvas').boundingBox())!;
    await page.touchscreen.tap(canvas.x + object.screen.x, canvas.y + object.screen.y);
    expectFramed(await settled(page, 'zhuyin'), 'zhuyin');
    await page.screenshot({ path: `${artifacts}/mobile-focused.png`, fullPage: true });
    await page.setViewportSize({ width: 844, height: 390 });
    await expect.poll(() => page.evaluate(() => window.__globe!.diagnostics().bounds.width)).toBeGreaterThan(600);
    expectFramed(await settled(page, 'zhuyin'), 'zhuyin');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => page.evaluate(() => window.__globe!.diagnostics().bounds.width)).toBeLessThan(500);
    const bounds = (await page.locator('canvas').boundingBox())!;
    const cdp = await context.newCDPSession(page), y = bounds.y + bounds.height * .45;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 290, y }] });
    for (const x of [265, 240, 215, 190]) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(page.locator('.globe-render')).toHaveAttribute('data-focus-mode', 'overview');
    await expect.poll(() => page.evaluate(() => {
      const d = window.__globe!.diagnostics(); return Math.abs(d.focus.position[2] - d.focus.homePosition[2]);
    })).toBeLessThan(.01);
    await expect(page.locator('.mode-panel')).toHaveCount(0);
  } finally { await context.close(); }
});
