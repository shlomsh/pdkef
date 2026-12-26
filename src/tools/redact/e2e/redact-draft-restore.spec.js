import { test, expect } from '@playwright/test';
import { makePdfBuffer as buildPdf } from '../../../../e2e/support/pdf.js';
import { waitForIsland } from '../../../../e2e/support/tool.js';

/* MEM-02: mirrors sign-draft-restore.spec.js - see its header comment for why
   this needs a real browser rather than jsdom, and for the shape of what it
   proves: (1) a closed tab resumes the same file with the same redaction
   boxes, and (2) Redact's "current file" is a per-tool pointer onto a shared
   memory space, so moving it to a second file and back leaves the first
   file's boxes exactly where they were - nothing was ever deleted, only the
   pointer moved. */
test.use({ serviceWorkers: 'block' });

const makePdfBuffer = (label) => buildPdf(label, { title: false, lines: [{ text: label }, { text: 'Hide this: 1234-5678', y: 690, size: 12, gray: 0.25 }] });

async function openRedactTool(page, buffer, fileName) {
  await page.addInitScript(() => { localStorage.clear(); });
  await page.goto('/redact/');
  await waitForIsland(page);
  const fileChooserPromise = page.waitForEvent('filechooser');
  await page.locator('#app').getByText('Choose file', { exact: true }).click();
  const fileChooser = await fileChooserPromise;
  await fileChooser.setFiles({ name: fileName, mimeType: 'application/pdf', buffer });
  await expect(page.locator('.redact-draw-area')).toBeVisible();
}

async function selectRedactStyle(page, name) {
  const tool = page.getByRole('toolbar', { name: 'PDF redaction' }).getByRole('button', { name, exact: true });
  if ((await tool.getAttribute('aria-pressed')) !== 'true') await tool.click();
  await expect(tool).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function drawRedaction(page, styleName, startRatio, endRatio) {
  await selectRedactStyle(page, styleName);
  const overlay = page.locator('.redact-draw-area').first();
  await overlay.scrollIntoViewIfNeeded();
  const box = await overlay.boundingBox();
  if (!box) throw new Error('PDF redaction overlay has no bounding box');
  const startPoint = { x: box.x + box.width * startRatio.x, y: box.y + box.height * startRatio.y };
  await page.mouse.move(startPoint.x, startPoint.y);
  await page.mouse.down();
  await expect(page.locator('.redact-drawing-preview')).toHaveCount(1);
  await page.mouse.move(box.x + box.width * endRatio.x, box.y + box.height * endRatio.y, { steps: 6 });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.mouse.up();
  await expect(page.locator('[class*="redact-box"]')).toHaveCount(1);
}

async function measureRestoreCls(page) {
  await page.addInitScript(() => {
    let cls = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (!entry.hadRecentInput) cls += entry.value;
      }
    }).observe({ type: 'layout-shift', buffered: true });
    window.__savedWorkRestoreCls = () => cls;
  });
}

// Same idea as sign-draft-restore.spec.js's putSecondEntryOnPointer: writes a
// second, unrelated entry straight into the workspace store and points
// Redact at it, standing in for a manual pick of a different PDF without
// going through the home page (FileDropzone is MEM-03's territory this wave).
async function putSecondEntryOnPointer(page, buffer, fileName) {
  const base64 = buffer.toString('base64');
  return page.evaluate(async ({ base64, fileName }) => {
    const fileBytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)).buffer;
    const id = `sha256:${'c'.repeat(64)}`;
    await new Promise((resolve, reject) => {
      const request = indexedDB.open('pdf-toolkit-workspace', 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('workspace')) db.createObjectStore('workspace', { keyPath: 'tool' });
      };
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('workspace', 'readwrite');
        tx.objectStore('workspace').put({
          tool: `recent:${id}`, id, fileName, fileType: 'application/pdf', fileBytes, savedAt: Date.now(), work: {},
        });
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); reject(tx.error); };
      };
      request.onerror = () => reject(request.error);
    });
    localStorage.setItem('pdf-toolkit:workspace:current:redact', id);
    return id;
  }, { base64, fileName });
}

test('Redact resumes a closed tab\'s work, and moving the pointer to a second file and back leaves the first untouched', async ({ page, context }) => {
  const fileA = await makePdfBuffer('file A');
  await openRedactTool(page, fileA, 'redact-restore-a.pdf');
  await drawRedaction(page, 'Blackout', { x: 0.2, y: 0.3 }, { x: 0.5, y: 0.35 });
  await expect(page.locator('[data-tool-shell]').getByText('Draft saved')).toBeVisible({ timeout: 10_000 });

  const entryAId = await page.evaluate(() => localStorage.getItem('pdf-toolkit:workspace:current:redact'));
  expect(entryAId).toBeTruthy();

  await page.close();
  const reopened = await context.newPage();
  await reopened.setViewportSize({ width: 1440, height: 900 });
  await measureRestoreCls(reopened);
  await reopened.goto('/redact/');
  await waitForIsland(reopened);
  await expect(reopened.locator('[class*="redact-box"]')).toHaveCount(1, { timeout: 10_000 });
  expect(await reopened.evaluate(() => window.__savedWorkRestoreCls())).toBeLessThanOrEqual(0.1);

  const fileB = await makePdfBuffer('file B');
  // Leave the editor first, as a person would (home page), so its pagehide
  // flush has already saved and re-pointed at the file it was showing before
  // the pointer moves: a save always points the tool at what it just saved.
  await reopened.goto('/');
  await putSecondEntryOnPointer(reopened, fileB, 'redact-restore-b.pdf');

  await reopened.goto('/redact/');
  await waitForIsland(reopened);
  await expect(reopened.locator('.redact-draw-area')).toBeVisible({ timeout: 10_000 });
  await expect(reopened.locator('[class*="redact-box"]')).toHaveCount(0);

  await reopened.goto('/');
  await reopened.evaluate((id) => localStorage.setItem('pdf-toolkit:workspace:current:redact', id), entryAId);
  await reopened.goto('/redact/');
  await waitForIsland(reopened);
  await expect(reopened.locator('[class*="redact-box"]')).toHaveCount(1, { timeout: 10_000 });
});

/* Every restore assertion above draws Blackout, and only Blackout. Blur and
   Whiteout were exercised elsewhere but never across a close-and-reopen, so a
   defect in restoring one of them specifically had nothing watching it - which
   is exactly the shape of a report we could not otherwise have ruled out
   (2026-09-20, blur boxes reported missing after reopening an installed app).
   Restoring the work is the tool's flagship promise, so it is asserted per
   style, and per style's own stored fields rather than by counting boxes: a
   restore that brought every box back as a blackout would pass a count. */
test('a reopened tab restores blur and whiteout boxes, not only blackout', async ({ page, context }) => {
  await openRedactTool(page, await makePdfBuffer('styles'), 'redact-restore-styles.pdf');

  await drawRedaction(page, 'Blur', { x: 0.12, y: 0.16 }, { x: 0.34, y: 0.22 });
  await selectRedactStyle(page, 'Whiteout');
  const overlay = page.locator('.redact-draw-area').first();
  const box = await overlay.boundingBox();
  await page.mouse.move(box.x + box.width * 0.12, box.y + box.height * 0.30);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.34, box.y + box.height * 0.36, { steps: 6 });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.mouse.up();
  await expect(page.locator('[class*="redact-box"]')).toHaveCount(2);

  await expect(page.locator('[data-tool-shell]').getByText('Draft saved')).toBeVisible({ timeout: 10_000 });

  await page.close();
  const reopened = await context.newPage();
  await reopened.goto('/redact/');
  await waitForIsland(reopened);
  await expect(reopened.locator('[class*="redact-box"]')).toHaveCount(2, { timeout: 10_000 });

  // Read the restored types out of the store, so the assertion is about what
  // came back rather than about how many outlines are on screen.
  const types = await reopened.evaluate(async () => {
    const rows = await new Promise((resolve) => {
      const request = indexedDB.open('pdf-toolkit-workspace', 1);
      request.onsuccess = () => {
        const db = request.result;
        const all = db.transaction('workspace', 'readonly').objectStore('workspace').getAll();
        all.onsuccess = () => { db.close(); resolve(all.result); };
      };
      request.onerror = () => resolve([]);
    });
    const entry = rows.find((row) => row.work?.redact?.elements?.length);
    return (entry?.work.redact.elements || []).map((element) => element.type).sort();
  });
  expect(types).toEqual(['blur', 'whiteout']);
});

/* PDK-195: the sentence behind the info icon beside "Draft saved" stayed on one
   line (cut on a desktop, past the window on a phone). Only a browser has the
   layout; the properties here hold for any system font. */
test.describe('the draft info bubble', () => {
  test.use({ hasTouch: true, isMobile: true });

  const LONGEST = 'Pekerjaan sebelumnya pada file ini disimpan oleh versi PDkef yang lebih baru. Pekerjaan itu tetap tersimpan, dan perubahan di sini tidak disimpan.';

  const layout = (page) => page.evaluate(() => [document.documentElement.scrollWidth, ...[...document.querySelectorAll('[data-editor-toolbar], [data-file-identity]')]
    .map((el) => JSON.stringify(el.getBoundingClientRect()))]);

  async function expectBubbleReadable(page, where, sentence) {
    const icon = page.locator('[data-draft-status] [aria-describedby]');
    const bubble = page.locator('[data-draft-status] [role="tooltip"]');
    if (sentence) await bubble.evaluate((el, text) => { el.textContent = text; }, sentence);
    const before = await layout(page);
    await icon.tap();
    await expect(bubble, `${where}: a tap opens it`).toBeVisible();
    const seen = await bubble.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(el);
      const text = range.getBoundingClientRect();
      const corners = [[box.left + 8, box.top + 8], [box.right - 8, box.top + 8], [box.left + 8, box.bottom - 8], [box.right - 8, box.bottom - 8]];
      return {
        toLeft: box.left,
        toRight: document.documentElement.clientWidth - box.right,
        textPastBubble: Math.max(box.left - text.left, text.right - box.right, box.top - text.top, text.bottom - box.bottom),
        coveredCorners: corners.filter(([x, y]) => document.elementFromPoint(x, y) !== el).length,
      };
    });
    expect.soft(seen.toLeft, `${where}: room on the left`).toBeGreaterThanOrEqual(8);
    expect.soft(seen.toRight, `${where}: room on the right`).toBeGreaterThanOrEqual(8);
    expect.soft(seen.textPastBubble, `${where}: the sentence stays inside the bubble`).toBeLessThanOrEqual(0);
    expect.soft(seen.coveredCorners, `${where}: nothing lies over the bubble`).toBe(0);
    expect.soft(await layout(page), `${where}: opening moves nothing`).toEqual(before);
    await page.locator('h1').tap();
    await expect(bubble, `${where}: a tap elsewhere closes it`).toBeHidden();
  }

  test('shows its whole sentence inside the window, and a tap opens and closes it', async ({ page }) => {
    await openRedactTool(page, await makePdfBuffer('bubble'), 'a long lease agreement for the flat, signed copy 2026.pdf');
    expect(await page.evaluate(() => matchMedia('(hover: none)').matches)).toBe(true);
    await drawRedaction(page, 'Blackout', { x: 0.2, y: 0.3 }, { x: 0.5, y: 0.35 });
    await expect(page.locator('[data-tool-shell]').getByText('Draft saved')).toBeVisible({ timeout: 10_000 });
    for (const width of [320, 820, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await page.evaluate(() => window.scrollTo(0, 0));
      await expectBubbleReadable(page, `${width}px`);
      await expectBubbleReadable(page, `${width}px, longest sentence`, LONGEST);
    }

    // A file line shorter than the bubble: it opens from the line's start instead.
    await page.setViewportSize({ width: 320, height: 800 });
    const name = page.locator('[data-file-identity] [data-output-name]');
    await name.locator('[aria-label][tabindex]').click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('a');
    await page.keyboard.press('Enter');
    await expect(name).toHaveText('a.pdf');
    await page.evaluate(() => window.scrollTo(0, 0));
    await expectBubbleReadable(page, '320px, short name');
  });
});
