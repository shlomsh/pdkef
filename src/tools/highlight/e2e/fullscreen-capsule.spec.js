import { test, expect } from '@playwright/test';
import { openTool } from '../../../../e2e/support/tool.js';
import { makePdfBuffer } from '../../../../e2e/support/pdf.js';
import { expectControlsSized } from '../../../../e2e/support/layout.js';
import { enterFullscreen } from './fullscreen.js';

/* READ-05: full screen's capsule is fixed at --capsule-center, which the mount sets to the page column's middle
   (falling back to the screen's). The page column is the first [data-page-overlay], the box the reader looks at. The
   capsule must sit on it, and waking, dozing or opening a menu must not move the page. jsdom lays nothing out, so
   only a browser can say. */

test.use({ serviceWorkers: 'block' });

const lines = [{ text: 'A line of text a student would highlight', y: 700 }];
const open = async (page) => {
  const buffer = await makePdfBuffer(null, { pages: 3, title: false, lines });
  await openTool(page, '/highlight-pdf/', { file: { name: 'fullscreen.pdf', buffer }, overlaySelector: '[data-page-overlay]' });
  await enterFullscreen(page);
  const capsule = page.getByRole('toolbar', { name: 'Reading lamp' });
  await expect(capsule).toBeVisible();
  return capsule;
};
const maxDelta = (a, b) => Math.max(...['x', 'y', 'width', 'height'].map((k) => Math.abs(a[k] - b[k])));

for (const size of [{ width: 1440, height: 900 }, { width: 1280, height: 720 }]) {
  test(`the capsule sits centred on the page column at ${size.width}px, and the page stays still when it wakes, dozes or opens a menu`, async ({ page }) => {
    await page.setViewportSize(size);
    const capsule = await open(page);
    const pageBox = () => page.locator('[data-page-overlay]').first().boundingBox();

    const c = await capsule.boundingBox();
    const p = await pageBox();
    // The page sits whole in the viewport, so its centre is the column's.
    expect(p.x).toBeGreaterThanOrEqual(0);
    expect(p.x + p.width).toBeLessThanOrEqual(size.width);
    expect(Math.abs(c.x + c.width / 2 - (p.x + p.width / 2))).toBeLessThanOrEqual(1);

    const still = async (step) => {
      expect(maxDelta(await pageBox(), p), step).toBeLessThanOrEqual(0.5);
    };

    // Wake: reaching for the capsule.
    await capsule.hover();
    await expect(capsule).toHaveAttribute('data-mode', 'awake');
    await still('wake');

    // Open then close the zoom menu (it holds the capsule awake while open).
    const zoom = capsule.locator('button[aria-haspopup="menu"][aria-label^="Zoom"]');
    await zoom.click();
    await expect(zoom).toHaveAttribute('aria-expanded', 'true');
    await still('zoom open');
    await page.keyboard.press('Escape');
    await expect(zoom).toHaveAttribute('aria-expanded', 'false');
    await still('zoom closed');

    // Doze: the pointer leaves and the reader presses the page (a press at the page's lower-left corner, inside the
    // viewport, moves nothing). Closing the menu left focus on its trigger; the press dozes it all the same.
    const pressAt = { x: p.x + 4, y: size.height - 4 };
    await page.mouse.move(pressAt.x, pressAt.y);
    await page.mouse.down();
    await page.mouse.up();
    await expect(capsule).toHaveAttribute('data-mode', 'dozing');
    await still('doze');
  });
}

test('arming a tool in full screen does not move the capsule', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const capsule = await open(page);
  await capsule.hover();
  await expect(capsule).toHaveAttribute('data-mode', 'awake');
  const marker = capsule.getByRole('button', { name: 'Marker' });
  const before = await capsule.boundingBox();
  const startPressed = await marker.getAttribute('aria-pressed');
  expect(['true', 'false']).toContain(startPressed);
  for (const step of ['first', 'second']) {
    const was = await marker.getAttribute('aria-pressed');
    await marker.click();
    await expect(marker).not.toHaveAttribute('aria-pressed', was);
    expect(maxDelta(await capsule.boundingBox(), before), step).toBeLessThanOrEqual(0.5);
  }
  await expect(marker).toHaveAttribute('aria-pressed', startPressed);
});

test.describe('phone', () => {
  test.use({ hasTouch: true, isMobile: true });
  test('at 375 px the capsule fits the screen with 44 px targets', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const capsule = await open(page);
    const box = await capsule.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(375);
    await expectControlsSized(capsule, { selector: 'button', minWidth: 44, minHeight: 44 });
  });
});
