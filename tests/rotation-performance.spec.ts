import { test, expect } from '@playwright/test';
import { RotationController } from '../src/scene/interaction/RotationController';
import { rotationProfiles } from '../src/scene/interaction/rotationConfig';

test('responsive drag reduces tracking lag without changing release impulse', () => {
  const results: Record<string, number> = {};
  for (const name of ['antigravity', 'responsive'] as const) {
    const rotation = new RotationController(rotationProfiles[name]); rotation.grab();
    for (let i = 1; i <= 120; i++) { rotation.drag(2, 1 / 120, i * 1000 / 120, false); rotation.update(1 / 120, false); }
    results[name] = rotation.targetYaw - rotation.yaw;
    const before = rotation.targetYaw; rotation.release(1005, true, false);
    expect(rotation.targetYaw - before).toBeLessThanOrEqual(1.05);
    expect(rotation.targetYaw - before).toBeGreaterThan(0);
  }
  expect(results.responsive).toBeLessThan(results.antigravity * .5);
});

test('damping, regrip, held release, cancellation and reduced motion are stable', () => {
  const final: number[] = [];
  for (const hz of [30, 60, 120]) {
    const rotation = new RotationController(rotationProfiles.responsive); rotation.targetYaw = 4;
    for (let i = 0; i < hz; i++) rotation.update(1 / hz, false);
    final.push(rotation.yaw);
    rotation.grab(); expect(rotation.targetYaw).toBe(rotation.yaw);
    rotation.drag(50, .01, 100, false); const target = rotation.targetYaw;
    rotation.release(250, true, false); expect(rotation.targetYaw).toBe(target);
    rotation.cancel(); const stopped = rotation.yaw; rotation.update(20, false); expect(rotation.yaw).toBe(stopped);
    rotation.grab(); rotation.drag(10, .016, 400, true); rotation.release(401, true, true); rotation.update(.016, true);
    expect(rotation.yaw).toBe(rotation.targetYaw); expect(rotation.velocity).toBe(0);
  }
  expect(Math.max(...final) - Math.min(...final)).toBeLessThan(.0001);
});

test('small pointer movements accumulate across the drag threshold', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); await page.goto('/');
  await expect(page.locator('.globe-render')).toHaveAttribute('data-status', 'ready');
  const bounds = (await page.locator('canvas').boundingBox())!;
  const x = bounds.x + bounds.width * .5, y = bounds.y + bounds.height * .4;
  await page.mouse.move(x, y); await page.mouse.down();
  for (const delta of [3, 6, 9]) await page.mouse.move(x + delta, y);
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.__globe!.diagnostics().yaw)).toBeCloseTo(9 * .0082, 4);
  await expect(page.locator('.mode-panel')).toHaveCount(0);
});

test('BVH matches original triangle picking at cardinal and occlusion boundary angles', async ({ page }) => {
  test.setTimeout(180000);
  await page.emulateMedia({ reducedMotion: 'reduce' }); await page.goto('/');
  await expect(page.locator('.globe-render')).toHaveAttribute('data-status', 'ready');
  const samples: [number, number][] = [];
  for (const x of [-.65, -.4, -.2, 0, .2, .4, .65]) for (const y of [-.7, -.5, -.3, -.1, .1]) samples.push([x, y]);
  const angles = [0, 90, 180, 270, 40, 62, 91, 114, 143, 165, 194, 216, 246, 268];
  const bounds = (await page.locator('canvas').boundingBox())!;
  for (const angle of angles) {
    const current = await page.evaluate(() => window.__globe!.diagnostics().yaw);
    const desired = -angle * Math.PI / 180;
    const delta = Math.atan2(Math.sin(desired - current), Math.cos(desired - current));
    if (Math.abs(delta) > .0001) {
      const x = bounds.x + bounds.width * .5, y = bounds.y + bounds.height * .4;
      await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + delta / .0082, y, { steps: 3 }); await page.mouse.up();
      await page.waitForTimeout(60);
    }
    const results = await page.evaluate(points => window.__globe!.checkPickingParity(points), samples);
    for (const result of results) {
      expect(result.accelerated.id).toBe(result.original.id);
      if (result.original.distance !== null) expect(result.accelerated.distance).toBeCloseTo(result.original.distance, 4);
    }
  }
});

test('blur stops a drag and inertia, then the next gesture remains usable', async ({ page }) => {
  await page.goto('/'); await expect(page.locator('.globe-render')).toHaveAttribute('data-status', 'ready');
  const bounds = (await page.locator('canvas').boundingBox())!;
  const x = bounds.x + bounds.width * .5, y = bounds.y + bounds.height * .4;
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 160, y, { steps: 4 });
  await page.evaluate(() => window.dispatchEvent(new Event('blur'))); await page.mouse.up();
  const yaw = await page.evaluate(() => window.__globe!.diagnostics().yaw);
  await page.waitForTimeout(350);
  expect(await page.evaluate(() => window.__globe!.diagnostics().yaw)).toBeCloseTo(yaw, 5);
  await page.locator('canvas').focus(); await page.keyboard.press('ArrowRight');
  await expect.poll(() => page.evaluate(() => window.__globe!.diagnostics().yaw)).toBeLessThan(yaw - .5);
});
