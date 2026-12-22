import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { PDFDocument } from '@cantoo/pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { waitForIsland } from '../../../../e2e/support/tool.js';
import { flattenedJpegBytes, helveticaWidth, makeHelveticaLinesPdf } from '../../../../e2e/support/pdf.js';

// The one promise of Redact, read off the file a person ends up with: what they covered is not in it. It runs
// in Chromium and in WebKit (playwright.config.js), because the picture of a covered page is painted by the
// browser's own canvas. Safari has no canvas `filter`, so until PDK-203 a Blur box looked blurred on screen
// and saved the words underneath in full, on every iPhone, and no test had ever opened a file saved there.

const PAGE = { width: 612, height: 792 };
const SIZE = 24;
const BASELINE = 640;
const TOP = PAGE.height - BASELINE - SIZE;
const BOTTOM = PAGE.height - BASELINE + SIZE * 0.3;

/** Drags a box across the page, in PDF points from its top left corner. */
async function draw(page, tool, from, to) {
  await page.getByRole('toolbar', { name: 'PDF redaction' }).getByRole('button', { name: tool, exact: true }).click();
  const area = page.locator('.redact-draw-area').first();
  // Clear of the sticky toolbar, on a phone as on a desktop.
  await area.evaluate((el, ratio) => {
    const box = el.getBoundingClientRect();
    window.scrollBy(0, box.top + box.height * ratio - window.innerHeight * 0.6);
  }, from.y / PAGE.height);
  const box = await area.boundingBox();
  if (!box) throw new Error('the page has no box');
  const at = (p) => [box.x + (p.x / PAGE.width) * box.width, box.y + (p.y / PAGE.height) * box.height];
  const count = await page.locator('[data-redact-box-id]').count();
  await page.mouse.move(...at(from));
  await page.mouse.down();
  await page.mouse.move(...at(to), { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('[data-redact-box-id]')).toHaveCount(count + 1);
}

/** For each part of the saved picture: its brightest pixel, and its sharpest step between two neighbours, across or down. */
const readPicture = (page, jpeg, parts) => page.evaluate(async ({ base64, regions, size }) => {
  const image = new Image();
  image.src = `data:image/jpeg;base64,${base64}`;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0);
  const scale = canvas.width / size.width;
  return Object.fromEntries(Object.entries(regions).map(([name, [x0, x1, y0, y1]]) => {
    const width = Math.round((x1 - x0) * scale);
    const { data } = ctx.getImageData(Math.round(x0 * scale), Math.round(y0 * scale), width, Math.round((y1 - y0) * scale));
    let brightest = 0;
    let sharpest = 0;
    for (let i = 0; i < data.length; i += 4) {
      brightest = Math.max(brightest, data[i]);
      if ((i / 4) % width) sharpest = Math.max(sharpest, Math.abs(data[i] - data[i - 4]));
      if (i >= width * 4) sharpest = Math.max(sharpest, Math.abs(data[i] - data[i - width * 4]));
    }
    return [name, { brightest, sharpest }];
  }));
}, { base64: Buffer.from(jpeg).toString('base64'), regions: parts, size: PAGE });

test('a word under Blackout and a word under Blur are gone from the saved file', async ({ page }) => {
  const x = async (before) => 72 + await helveticaWidth(before, SIZE);
  const covered = [72, await x('COVERED')];
  const blurred = [await x('COVERED '), await x('COVERED BLURRED')];
  const open = [await x('COVERED BLURRED '), await x('COVERED BLURRED open')];

  await page.goto('/redact/');
  await waitForIsland(page);
  await page.locator('input[type=file]').first().setInputFiles({
    name: 'letter.pdf',
    mimeType: 'application/pdf',
    buffer: await makeHelveticaLinesPdf([{ text: 'COVERED BLURRED open', x: 72, y: BASELINE, size: SIZE }]),
  });
  await expect(page.locator('[data-page-wrapper] canvas').first()).toBeVisible();

  await draw(page, 'Blackout', { x: covered[0] - 3, y: TOP }, { x: covered[1] + 2, y: BOTTOM });
  // Ends halfway over the Blackout: a blur must never paint what is under a solid box back into the picture.
  const overlap = (covered[0] + covered[1]) / 2;
  await draw(page, 'Blur', { x: blurred[1] + 3, y: TOP }, { x: overlap, y: BOTTOM });

  const download = page.waitForEvent('download');
  await page.getByRole('toolbar', { name: 'PDF redaction' }).getByRole('button', { name: 'Download', exact: true }).click();
  const bytes = fs.readFileSync(await (await download).path());

  const wasmUrl = new URL('../../../../node_modules/pdfjs-dist/wasm/', import.meta.url).href;
  const saved = await getDocument({ data: new Uint8Array(bytes), wasmUrl }).promise;
  expect((await (await saved.getPage(1)).getTextContent()).items, 'no text is left on the covered page').toEqual([]);

  const jpeg = flattenedJpegBytes((await PDFDocument.load(bytes)).getPage(0));
  const parts = await readPicture(page, jpeg, {
    covered: [covered[0], covered[1], TOP + 2, BOTTOM - 2],
    blurred: [blurred[0] + 1, blurred[1], TOP + 2, BOTTOM - 2],
    open: [open[0], open[1], TOP + 2, BOTTOM - 2],
  });
  expect(parts.open.sharpest, 'the word left open is still sharp, so the measure works').toBeGreaterThan(120);
  expect(parts.covered.brightest, 'the Blackout is solid, under the blur too').toBeLessThanOrEqual(40);
  // 4 or 5 as it is; a blur a quarter as strong, which still reads, measures 25.
  expect(parts.blurred.sharpest, 'no letter edge survives the Blur').toBeLessThan(10);
  expect(parts.blurred.brightest, 'a Blur still shows the paper, it is not a solid box').toBeGreaterThan(100);
});
