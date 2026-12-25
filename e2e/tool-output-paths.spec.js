import { test, expect } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { PDFDocument } from '@cantoo/pdf-lib';
import { makePdfBuffer as buildPdf } from './support/pdf.js';
import { waitForIsland } from './support/tool.js';

/*
 * Split, Compress, PDF to Image, Image to PDF and Edit Pages are only ever
 * page-loaded in e2e (see tool-layout.spec.js) - their actual output paths
 * (URL.createObjectURL, the download anchor's href/download attributes) are
 * jsdom-only, and jsdom fakes just enough of the DOM that a broken object URL
 * or a canvas/pdf-lib call that only works in a real browser (Compress
 * rasterizes pages; Image to PDF's imagesToPdf embeds real PNG/JPEG bytes via
 * @cantoo/pdf-lib - both of which the component tests mock outright) would
 * not show up there. One parameterised spec per tool's minimal path to a
 * finished single-file download, asserting the real artefact rather than the
 * component's internal state.
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const makePdfBuffer = () => buildPdf(null, { title: false, size: [300, 300] });

// A real PNG (not just a file with an image/png MIME type) so Image to PDF's
// pdf.embedPng() - which parses the bytes - has something valid to embed.
const pngBuffer = fs.readFileSync(path.join(__dirname, '../public/icons/icon-192.png'));

const tools = [
  {
    name: 'Split',
    path: '/split',
    file: { name: 'source.pdf', mimeType: 'application/pdf', bufferFn: makePdfBuffer },
    // The stage (2026-09-14): the output is prepared on idle, so there is no
    // action button; Download is a ready link whose accessible name carries
    // the count line ("Download 1 PDF 1 page · 1.2 KB"), hence the prefix match.
    actionName: null,
    downloadNameMatch: /^Download 1 PDF/,
    downloadAttr: /^extracted_source\.pdf$/,
  },
  {
    name: 'Compress',
    path: '/compress',
    // A blank page has no images, so Compress rightly hands it back with no
    // download (COMP-01); mixed.pdf has photos to shrink.
    file: {
      name: 'source.pdf',
      mimeType: 'application/pdf',
      bufferFn: async () => fs.readFileSync(path.join(__dirname, '../src/tools/compress/__fixtures__/mixed.pdf')),
    },
    actionName: null,
    downloadName: 'Download',
    // Not exact: the shared Download element (ARCH-41) carries its detail line
    // (the compressed size) in the link's accessible name.
    downloadNameMatch: /^Download\b/,
    downloadAttr: /^source-compressed\.pdf$/,
  },
  {
    name: 'PDF to Image',
    path: '/pdf-to-image',
    file: { name: 'source.pdf', mimeType: 'application/pdf', bufferFn: makePdfBuffer },
    // Converted on idle, like Split: Download is a ready link once the build
    // lands, its name carrying the size ("Download PNG · 412 KB").
    actionName: null,
    downloadNameMatch: /^Download PNG/,
    downloadAttr: /\S/,
  },
  {
    name: 'Image to PDF',
    path: '/image-to-pdf',
    file: { name: 'source.png', mimeType: 'image/png', bufferFn: async () => pngBuffer },
    // Built on pick, like PDF to Image; the name follows the first image. The
    // shared Download element (ARCH-41) says "Download", then size and pages.
    actionName: null,
    downloadNameMatch: /^Download\b/,
    downloadAttr: /^source\.pdf$/,
  },
  {
    name: 'Edit Pages',
    path: '/organize-pdf',
    file: { name: 'source.pdf', mimeType: 'application/pdf', bufferFn: makePdfBuffer },
    // Ticking "Add page numbers" is the cheapest way to make hasEdits true -
    // no drag/rotate/remove gesture required - which is exactly why it's the
    // right choice for a test whose subject is the output path, not the grid.
    setup: async (page) => {
      await page.getByLabel('Add page numbers').check();
    },
    // No Apply step: the output is prepared in the background.
    actionName: null,
    downloadNameMatch: /^Download/,
    downloadAttr: /\S/,
  },
];

test.describe('uncovered tools produce a real downloadable file', () => {
  for (const tool of tools) {
    test(`${tool.name} download link points at a real object URL`, async ({ page }) => {
      await page.goto(tool.path);
      await waitForIsland(page);

      await page.locator('input[type="file"]').setInputFiles({
        name: tool.file.name,
        mimeType: tool.file.mimeType,
        buffer: await tool.file.bufferFn(),
      });

      await tool.setup?.(page);

      if (tool.actionName) {
        await page.getByRole('button', { name: tool.actionName, exact: true }).click();
      }

      if (tool.name === 'Compress') {
        // oxlint-disable-next-line landmines/no-conditional-expect -- only Compress has a status marker to wait on; the other four tools build on pick and their link wait below is the signal. Both sides run: Compress and the four others are all in this loop.
        await expect(page.locator('[data-compress-status="done"]')).toBeVisible({ timeout: 60_000 });
      }

      const download = tool.downloadNameMatch
        ? page.getByRole('link', { name: tool.downloadNameMatch })
        : page.getByRole('link', { name: tool.downloadName, exact: true });
      await expect(download).toBeVisible();

      // A tool that builds on pick shows its link before the build lands; wait for the real object URL.
      await expect(download).toHaveAttribute('href', /^blob:/, { timeout: 30_000 });

      const downloadAttr = await download.getAttribute('download');
      expect(downloadAttr).toBeTruthy();
      expect(downloadAttr).toMatch(tool.downloadAttr);
    });
  }
});

// DEBT-75: pdf-lib cannot decode a PNG whose data ends early, the browser's own decoder can. Only a
// real browser proves the redraw (jsdom has no image decoder), and that a picture nothing can read
// is named and left out while the PDF still builds from the rest.
test.describe('Image to PDF with a damaged PNG', () => {
  const cutShort = pngBuffer.subarray(0, Math.floor(pngBuffer.length * 0.6));
  const notAPicture = Buffer.concat([pngBuffer.subarray(0, 8), Buffer.from('this is not png data')]);

  async function buildFrom(page, files) {
    await page.goto('/image-to-pdf');
    await waitForIsland(page);
    await page.locator('input[type="file"]').setInputFiles(files.map(([name, buffer]) => ({ name, mimeType: 'image/png', buffer })));
    const download = page.getByRole('link', { name: /^Download\b/ });
    await expect(download).toHaveAttribute('href', /^blob:/, { timeout: 30_000 });
    const [saved] = await Promise.all([page.waitForEvent('download'), download.click()]);
    const bytes = fs.readFileSync(await saved.path());
    return (await PDFDocument.load(bytes)).getPageCount();
  }

  test('a PNG cut short is redrawn through the browser and keeps its page', async ({ page }) => {
    expect(await buildFrom(page, [['good.png', pngBuffer], ['cut.png', cutShort]])).toBe(2);
    await expect(page.getByText(/couldn\u2019t read/)).toHaveCount(0);
  });

  test('a PNG nothing can read is named and left out, and the rest still builds', async ({ page }) => {
    expect(await buildFrom(page, [['good.png', pngBuffer], ['bad.png', notAPicture]])).toBe(1);
    await expect(page.getByText('I couldn\u2019t read \u201cbad.png\u201d', { exact: false })).toBeVisible();
  });
});
