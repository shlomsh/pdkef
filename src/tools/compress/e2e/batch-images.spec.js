import { test, expect } from '@playwright/test';
import { unzipSync } from 'fflate';
import fs from 'fs';
import { waitForIsland } from '../../../../e2e/support/tool.js';

// COMP-04 - /compress-image/ takes several photos at once. The batch view's
// claims cannot be proven in jsdom: it has no JPEG encoder (so no real
// re-encode to a byte target), no multi-file picker, and no real downloads.
// This spec drives the real island in a real browser: three photos go in
// through one setInputFiles call, every photo must land on the 50 KB target,
// and the bytes each photo's preview saves (and the rail's save-everything Download) are
// checked as real JPEGs, not component state.
//
// Fixtures are generated in-page with canvas (the drawing approach of
// image-target-size.spec.js), so no binary is committed. Save links are read by
// clicking them, as in that spec: fetch() on a blob: URL is blocked by the
// app's connect-src 'self'.
//
// Chromium only: nothing here is engine-specific.

const SIZES = [
  [1600, 1200],
  [1200, 1600],
  [1400, 1050],
];
const MIN_BYTES = 250 * 1024;
const TARGET_KB = 50;

async function makeJpeg(page, width, height) {
  const dataUrl = await page.evaluate(
    ({ width: w, height: h }) => {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      const gradient = ctx.createLinearGradient(0, 0, w, h);
      gradient.addColorStop(0, '#1b2a4a');
      gradient.addColorStop(0.5, '#3d6e91');
      gradient.addColorStop(1, '#e8c468');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 45; i += 1) {
        ctx.globalAlpha = 0.5 + Math.random() * 0.5;
        ctx.fillStyle = `hsl(${Math.floor(Math.random() * 360)}, 70%, 55%)`;
        ctx.fillRect(Math.random() * w, Math.random() * h, 40 + Math.random() * 160, 40 + Math.random() * 160);
      }
      ctx.globalAlpha = 1;
      const noiseY = Math.floor(h * 0.6);
      const imageData = ctx.getImageData(0, noiseY, w, h - noiseY);
      const data = imageData.data;
      for (let i = 0; i < data.length; i += 4) {
        if (Math.random() < 0.6) {
          data[i] = Math.floor(Math.random() * 256);
          data[i + 1] = Math.floor(Math.random() * 256);
          data[i + 2] = Math.floor(Math.random() * 256);
        }
      }
      ctx.putImageData(imageData, 0, noiseY);
      return canvas.toDataURL('image/jpeg', 0.92);
    },
    { width, height },
  );
  return Buffer.from(dataUrl.split(',')[1], 'base64');
}

test.describe('compress image - batch', () => {
  test('three photos compress to the target and save as real JPEGs', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Canvas fixtures and JPEG decoding only need checking once.');

    await page.goto('/compress-image/');
    await waitForIsland(page);

    const files = [];
    for (let i = 0; i < SIZES.length; i += 1) {
      const buffer = await makeJpeg(page, SIZES[i][0], SIZES[i][1]);
      // Too small and the photo would pass through untouched, proving nothing.
      expect(buffer.length).toBeGreaterThan(MIN_BYTES);
      files.push({ name: `photo-${i + 1}.jpg`, mimeType: 'image/jpeg', buffer });
    }

    await page.locator('input[type="file"]').setInputFiles(files);

    const tiles = page.locator('li[data-batch-photo]');
    await expect(tiles).toHaveCount(3);
    // Each photo shows as itself, drawn from the original.
    await expect.poll(() => tiles.locator('img').evaluateAll((imgs) => imgs.filter((img) => img.complete && img.naturalWidth > 0).length)).toBe(3);
    const layout = page.locator('[data-compress-batch]');
    await expect(layout).toHaveAttribute('data-compress-status', 'done', { timeout: 60_000 });

    await page.getByRole('button', { name: `${TARGET_KB} KB`, exact: true }).click();
    // The summary names the target only once the whole set has finished at it, so the previous run's
    // "done" can never pass for this one.
    await expect(page.locator('[data-batch-summary]')).toContainText(`${TARGET_KB} KB`, { timeout: 60_000 });
    await expect(layout).toHaveAttribute('data-compress-status', 'done');
    for (let i = 0; i < 3; i += 1) await expect(tiles.nth(i)).toHaveAttribute('data-outcome', 'met');

    // Each photo saves from its own preview; the bar's arrow walks to the next one.
    await tiles.first().locator('[data-batch-open]').click();
    const bar = page.locator('[data-batch-preview-bar]');
    const names = [];
    for (let i = 0; i < 3; i += 1) {
      await expect(bar.locator('[data-batch-position]')).toHaveText(`${i + 1} of 3`);
      const link = bar.locator('a[data-batch-save]');
      await expect(link).toHaveAttribute('href', /^blob:/);
      names.push(await link.getAttribute('download'));

      const downloadPromise = page.waitForEvent('download');
      await link.click();
      const download = await downloadPromise;
      const bytes = fs.readFileSync(await download.path());
      expect(Array.from(bytes.slice(0, 3))).toEqual([0xff, 0xd8, 0xff]);
      expect(bytes.length).toBeLessThanOrEqual(TARGET_KB * 1000);
      if (i < 2) await bar.locator('[data-batch-next]').click();
    }
    expect(new Set(names).size).toBe(3);
    await bar.locator('[data-batch-back]').click();
    await expect(tiles).toHaveCount(3);

    // The whole set is one download: a browser may hold back a second one from the same tap.
    const arrived = [];
    page.on('download', (d) => arrived.push(d));
    const zipPromise = page.waitForEvent('download');
    await page.locator('[data-result-action] a[data-state]').click();
    const zip = await zipPromise;
    expect(zip.suggestedFilename()).toBe('3 photos.zip');
    const saved = unzipSync(fs.readFileSync(await zip.path()));
    expect(Object.keys(saved).sort()).toEqual([...names].sort());
    expect(Object.values(saved).map((bytes) => [...bytes.slice(0, 3)])).toEqual(names.map(() => [0xff, 0xd8, 0xff]));
    await expect(page.locator('[data-result-action] a[data-state]')).toHaveAttribute('data-state', 'saved');
    expect(arrived).toHaveLength(1);
  });

  // Reported 2026-11-03 with twelve photos: a set longer than the desktop stage squeezed every row
  // below its content and nothing scrolled. A long set keeps every tile square and whole and scrolls
  // inside the stage, with Download still on screen. Small photos pass through untouched, so it is quick.
  test('a set longer than the stage keeps every tile whole and scrolls the grid', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Layout only needs checking once.');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/compress-image/');
    await waitForIsland(page);

    const photos = [];
    for (let i = 1; i <= 30; i += 1) photos.push({ name: `photo-${i}.jpg`, mimeType: 'image/jpeg', buffer: await makeJpeg(page, 120, 90) });
    await page.locator('input[type="file"]').setInputFiles(photos);
    await expect(page.locator('[data-compress-batch]')).toHaveAttribute('data-compress-status', 'done', { timeout: 60_000 });

    const layout = await page.locator('[data-batch] ol').evaluate((grid) => ({
      gridScrolls: grid.scrollHeight > grid.clientHeight,
      // A tile is broken when its photo is not square or its caption reaches past the tile's foot.
      brokenTiles: [...grid.children].filter((tile) => {
        const box = tile.getBoundingClientRect();
        const photo = tile.querySelector('[data-batch-thumb]').getBoundingClientRect();
        const caption = tile.querySelector('[data-batch-caption]').getBoundingClientRect();
        return Math.abs(photo.width - photo.height) > 1 || caption.bottom > box.bottom + 0.5;
      }).length,
    }));
    expect(layout).toEqual({ gridScrolls: true, brokenTiles: 0 });
    const download = await page.locator('[data-result-action] a[data-state]').boundingBox();
    expect(download.y + download.height).toBeLessThanOrEqual(900);
  });
});
