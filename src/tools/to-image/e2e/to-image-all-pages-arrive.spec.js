import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { unzipSync } from 'fflate';
import { makePdfBuffer as buildPdf } from '../../../../e2e/support/pdf.js';
import { waitForIsland } from '../../../../e2e/support/tool.js';

/* 2026-12-23: a two-page PDF saved one image. Download clicked a link per
   image, 200 ms apart, and Chrome holds every download after the first that
   has no tap of its own, while the button said "Saved 2 PNGs". Playwright
   accepts them all, so the drop itself cannot be seen here; what can be is
   the rule that prevents it: one tap, one file, with every page in it. */

const PNG = [0x89, 0x50, 0x4e, 0x47];

async function open(page, pages) {
  await page.goto('/pdf-to-image/');
  await waitForIsland(page);
  await page.locator('input[type="file"]').setInputFiles({
    name: 'passports.pdf',
    mimeType: 'application/pdf',
    buffer: await buildPdf(null, { title: false, pages }),
  });
  const button = page.locator('[data-rail] [data-rail-pinned] a[data-state]');
  await expect(button).toContainText(/\d ?(KB|MB)/);
  return button;
}

async function tapAndReceive(page, button) {
  const next = page.waitForEvent('download');
  await button.click();
  const download = await next;
  return { name: download.suggestedFilename(), bytes: await readFile(await download.path()) };
}

// The eye button shows once the pointer is on its page.
async function skipPage(page, n) {
  const cell = page.locator('ul[data-page-grid] > li[data-key]').nth(n - 1);
  await cell.hover();
  await cell.getByRole('button', { name: /^Skip page/ }).click();
}

test('every tap on Download saves one file that holds every page', async ({ page }) => {
  const arrived = [];
  page.on('download', (download) => arrived.push(download));
  const button = await open(page, 2);

  // The second tap is "download again", which did nothing once Chrome was holding files back.
  for (const tap of [1, 2]) {
    const { name, bytes } = await tapAndReceive(page, button);
    expect(name).toBe('passports.zip');
    const files = unzipSync(bytes);
    expect(Object.keys(files)).toEqual(['passports-page-1.png', 'passports-page-2.png']);
    expect(Object.values(files).map((file) => [...file.slice(0, 4)])).toEqual([PNG, PNG]);
    await expect(button).toHaveAttribute('data-state', 'saved');
    expect(arrived).toHaveLength(tap);
  }
});

test('a hidden page is left out of the zip, and a page left alone is saved as a plain image', async ({ page }) => {
  const button = await open(page, 3);
  await skipPage(page, 2);
  await expect(button).toContainText('Download 2 PNGs');
  await expect(button).toContainText(/\d ?(KB|MB)/);
  const zip = await tapAndReceive(page, button);
  expect(Object.keys(unzipSync(zip.bytes))).toEqual(['passports-page-1.png', 'passports-page-3.png']);

  await skipPage(page, 1);
  await expect(button).toContainText('Download PNG');
  await expect(button).toContainText(/\d ?(KB|MB)/);
  const image = await tapAndReceive(page, button);
  expect(image.name).toBe('passports.png');
  expect([...image.bytes.subarray(0, 4)]).toEqual(PNG);
});
