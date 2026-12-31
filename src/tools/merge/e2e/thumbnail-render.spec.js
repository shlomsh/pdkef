// MERGE-01: the reproduction PDF (3 pages, coloured header rectangle and
// Helvetica-Bold body text per page, `@cantoo/pdf-lib` with object streams on)
// was reported to render a 150x194 list thumbnail with zero non-white pixels.
// The report turned out to be an artifact of how the file reached the page
// (a hand-typed base64 string corrupted two bytes of page 1's content stream;
// see the ticket's Root cause). This guard therefore sets the REAL bytes
// through the file input, the way a person does, and looks at pixels: jsdom
// has no canvas (thumbnails.test.js can only prove pdf.js was called
// correctly, not what it painted). `blank-thumbnail-repro.pdf` is the original
// repro file kept byte-identical in src/lib/__fixtures__; `three-page-header.pdf`
// is a second, independently generated file of the same shape; `num-1.pdf` is
// the known-good control.
//
// Direction A (2026-09-13): the rail's file rows (MergeRail.module.css's
// `.file-row`) no longer carry a per-file thumbnail - a colour tag dot
// stands in for it (see PdfMergeTool.tsx's `.tag-square`), and the rendered
// page-1 thumbnail lives only in the document grid's first page cell
// (PageGrid.tsx's `<img class="thumb">`, inside `li[data-key]`). The guard
// moves there; the fixture set and the pixel assertion are unchanged.
import { test, expect } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { waitForIsland } from '../../../../e2e/support/tool.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FIXTURES_DIR = path.resolve(__dirname, '../../../../src/lib/__fixtures__');

// Counts non-white pixels of the loaded thumbnail <img> by drawing it into an
// off-screen canvas inside the page - this is real Chromium/WebKit canvas
// decoding of the actual data: URL the app produced, not a mock.
async function countNonWhitePixels(img) {
  return img.evaluate(async (imgEl) => {
    await imgEl.decode(); // its address is set before its picture is there
    const bitmap = await createImageBitmap(imgEl);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let nonWhite = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] !== 255 || data[i + 1] !== 255 || data[i + 2] !== 255) nonWhite++;
    }
    return nonWhite;
  });
}

// Chromium loads all three at once; Safari's engine runs the original repro file.
const FIXTURES = ['blank-thumbnail-repro.pdf', 'three-page-header.pdf', 'num-1.pdf'];

test('each fixture renders a non-blank page-1 list thumbnail', async ({ page, browserName }) => {
  const fixtures = browserName === 'webkit' ? FIXTURES.slice(0, 1) : FIXTURES;
  await page.goto('/merge/');
  await waitForIsland(page);
  await page.locator('input[type="file"]').setInputFiles(fixtures.map((name) => path.join(FIXTURES_DIR, name)));

  for (const fixture of fixtures) {
    // A file's first cell is its page 1. The grid only renders an <img> once
    // the page's own thumbnail resolves (PageGrid.tsx), so a data: src proves
    // the render finished, not just that the file loaded.
    const cell = page.locator(`ul[class*="grid"] > li[data-key][aria-label*="${fixture}"]`).first();
    await cell.scrollIntoViewIfNeeded();
    const thumb = cell.locator('img[class*="thumb"]');
    await expect(thumb, fixture).toHaveAttribute('src', /^data:/, { timeout: 10_000 });
    expect(await countNonWhitePixels(thumb), fixture).toBeGreaterThan(0);
  }
});
