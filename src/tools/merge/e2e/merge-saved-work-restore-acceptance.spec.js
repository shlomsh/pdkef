import { expect, test } from '@playwright/test';
import { makePdfBuffer as buildPdf } from '../../../../e2e/support/pdf.js';
import { ownAppTime, passAppTime } from '../../../../e2e/support/appTime.js';
import { waitForIsland } from '../../../../e2e/support/tool.js';

/* A Merge restore is unlike Sign/Redact: it rebuilds several files, then
 * asynchronously derives each file's page count and preview before mounting
 * the grid. This acceptance guard observes the entire cascade, rather than
 * only the first `onRestore` render. */
test.use({ serviceWorkers: 'block' });
test.describe.configure({ timeout: 180_000 });

// Each size restores what the one before it saved, then rotates the first page
// a quarter turn more and saves that. The wide desktop comes last, for its rail status.
// pickedUpCount: how many "Picked up where you left off" sentences are visible after a restore.
// Merge switches to its compact workspace before 1024px, so the desktop rail
// status is absent at the two narrower sizes. Between 768 and 1023px neither
// the rail's nor the phone header's placement of the restore sentence is
// shown, so only the timer's departure is asserted.
const MOBILE = { name: 'mobile', viewport: { width: 390, height: 844 }, pickedUpCount: 1 };
const COMPACT = { name: '900px compact desktop', viewport: { width: 900, height: 900 }, pickedUpCount: 0 };
const WIDE = { name: 'wide condensed desktop', viewport: { width: 1512, height: 900 }, pickedUpCount: 1 };

const makePdfBuffer = (label, pageCount = 9) => buildPdf(label, {
  title: false,
  pages: pageCount,
  lines: (pageIndex) => [{ text: `${label} — saved work page ${pageIndex + 1}`, size: 16 }],
});

async function readMergeWork(page) {
  return page.evaluate(async () => {
    const id = localStorage.getItem('pdf-toolkit:workspace:current:merge');
    if (!id) return null;
    const entry = await new Promise((resolve, reject) => {
      const request = indexedDB.open('pdf-toolkit-workspace', 1);
      request.onsuccess = () => {
        const db = request.result;
        const transaction = db.transaction('workspace', 'readonly');
        const get = transaction.objectStore('workspace').get(`work:${id}`);
        get.onsuccess = () => resolve(get.result || null);
        get.onerror = () => reject(get.error);
        transaction.oncomplete = () => db.close();
        transaction.onerror = () => reject(transaction.error);
      };
      request.onerror = () => reject(request.error);
    });
    const work = entry?.work?.merge;
    return work ? {
      revision: work.revision,
      updatedAt: work.updatedAt,
      fileCount: work.fileCount,
      pageCount: work.pageCount,
      plan: work.plan.map((item) => ({ key: item.key, rotation: item.rotation })),
    } : null;
  });
}

async function installRestoreTrace(page) {
  await page.addInitScript(() => {
    let cls = 0;
    const emptyStates = [];
    const followups = [];
    const saveStates = [];
    const restoreMarkers = [];
    const isVisible = (element) => {
      if (!element) return false;
      const style = getComputedStyle(element);
      return style.display !== 'none' && style.visibility !== 'hidden' && element.getClientRects().length > 0;
    };
    const capture = () => {
      const ready = Boolean(document.querySelector('[data-merge-workspace-ready]'));
      restoreMarkers.push(document.documentElement.hasAttribute('data-merge-restore'));
      const empty = document.querySelector('[data-empty-state]');
      emptyStates.push({ ready, marker: document.documentElement.hasAttribute('data-merge-restore'), visible: isVisible(empty) });
      const followup = document.querySelector('[data-tool-followups]');
      if (followup) followups.push({ marker: document.documentElement.hasAttribute('data-merge-restore'), ready, visible: isVisible(followup), top: Math.round(followup.getBoundingClientRect().top) });
      for (const text of ['Saving draft…', 'Draft saved']) {
        if (Array.from(document.querySelectorAll('*')).some((node) => node.children.length === 0 && node.textContent?.trim() === text)) saveStates.push(text);
      }
    };
    const observer = new MutationObserver(capture);
    observer.observe(document, { childList: true, subtree: true, attributes: true });
    let frames = 0;
    const sample = () => {
      capture();
      if (frames++ < 720) window.__realFrame(sample);
    };
    window.__realFrame(sample);
    try {
      new PerformanceObserver((entries) => {
        for (const entry of entries.getEntries()) if (!entry.hadRecentInput) cls += entry.value;
      }).observe({ type: 'layout-shift', buffered: true });
    } catch {
      // Chromium exposes layout-shift; retain the state trace for other engines.
    }
    window.__mergeSavedWorkRestoreTrace = () => ({ cls, emptyStates, followups, saveStates, restoreMarkers });
  });
}

async function openMergeTool(page, files) {
  await page.addInitScript(() => localStorage.clear());
  await page.goto('/merge/');
  await waitForIsland(page);
  await page.locator('input[type="file"]').setInputFiles(files);
  await expect(page.locator('ul[class*="grid"] > li[data-key]').first()).toBeVisible({ timeout: 15_000 });
}

// Below 768px the page's action cluster is not a hover affordance: it is
// `display: none` until the card is long-pressed (`data-selected`, GRID-11), so
// a phone-width window rotates through a mouse held still, as the real UI asks.
async function rotateFirstPage(page, { viewport }) {
  const card = page.locator('ul[class*="grid"] > li[data-key]').first();
  const rotate = card.getByRole('button', { name: /^Rotate page/ });
  await card.hover();
  if (viewport.width < 768) {
    await page.mouse.down();
    await rotate.waitFor();
    await page.mouse.up();
    await rotate.click();
  } else {
    await rotate.click({ force: true });
  }
}

// "Draft saved" can still be showing from the save before the rotation (the
// grid appears once its fit settles, MERGE-24), so wait for the rotation itself
// to reach IndexedDB.
async function savedWithRotation(page, rotation) {
  await expect.poll(async () => (await readMergeWork(page))?.plan?.[0]?.rotation, { timeout: 15_000 }).toBe(rotation);
  return readMergeWork(page);
}

async function restoreAndExpectNoChurn(restored, restoreCase, saved) {
  await restored.setViewportSize(restoreCase.viewport);
  await ownAppTime(restored);
  await installRestoreTrace(restored);
  await restored.goto('/merge/');
  await waitForIsland(restored);
  // The restore sentence is shown for five seconds of the page's time, so it is
  // looked for first, before any wait below uses those up. Both placements are
  // in the DOM (CSS picks one); between 768 and 1023px neither is shown, so only
  // its departure is asserted there.
  const pickedUp = restored.getByText('Picked up where you left off');
  await expect(pickedUp).not.toHaveCount(0);
  await expect(pickedUp.filter({ visible: true })).toHaveCount(restoreCase.pickedUpCount);
  await expect(restored.locator('ul[class*="file-list"] > li[class*="file-row"]')).toHaveCount(3, { timeout: 15_000 });
  const restoredFirstCard = restored.locator('ul[class*="grid"] > li[data-key]').first();
  await expect(restoredFirstCard).toHaveAttribute('data-rotation', String(saved.plan[0].rotation), { timeout: 15_000 });
  await expect(restored.locator('#page-grid-heading')).toContainText('27 pages');
  // The saved revision is authoritative. Neither closing an already-saved
  // tab nor the reopened restore/derived page-count/thumbnail work may
  // create another revision.
  const reopenedBaseline = await readMergeWork(restored);
  expect(reopenedBaseline).toEqual(saved);

  // Covers the delayed inspectPdf/renderThumbnail work as well as the first
  // restored model. Neither the normal debounce nor pagehide/visibility
  // flush may turn a restore into a new revision.
  await expect(restored.locator('[data-merge-workspace-ready]')).toBeAttached();
  await expect.poll(() => restored.evaluate(() => {
    const onScreen = [...document.querySelectorAll('ul[class*="grid"] > li[data-key]')]
      .filter((card) => { const { top, bottom } = card.getBoundingClientRect(); return bottom > 0 && top < window.innerHeight; });
    return onScreen.length > 0 && onScreen.every((card) => card.querySelector('[data-thumb-box] img[data-ready]'));
  }), { message: 'pages on screen drawn', timeout: 15_000 }).toBe(true);
  // Past the 700ms debounce, in the page's own time.
  await passAppTime(restored, 1_500);
  await restored.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('pagehide'));
  });
  // Anything the flush queued has run and drawn its save state.
  await passAppTime(restored, 300);
  await expect(restored.getByText('Saving draft…', { exact: true })).toHaveCount(0);
  await expect(restored.getByText('Draft saved', { exact: true })).toHaveCount(0);
  expect(await readMergeWork(restored)).toEqual(reopenedBaseline);

  // The restore sentence's slot (the desktop rail's status row, the phone's
  // header row) must stay put when it goes, so the observation window closes
  // only after that.
  await expect(pickedUp).toHaveCount(0, { timeout: 10_000 });
  // The observation window closes once what the departure set off has run and drawn.
  await passAppTime(restored, 300);

  const trace = await restored.evaluate(() => window.__mergeSavedWorkRestoreTrace());
  expect(trace.emptyStates.length).toBeGreaterThan(0);
  expect(trace.restoreMarkers.some(Boolean)).toBe(true);
  // The init script begins observing before the parser reaches the blocking
  // head script, so only samples with the actual restore marker represent a
  // paintable restore state. The marker must never expose the empty prompt.
  expect(trace.emptyStates.some((sample) => sample.marker && sample.visible)).toBe(false);
  expect(trace.followups.some((sample) => sample.marker && sample.visible && !sample.ready)).toBe(false);
  const visibleFollowups = trace.followups.filter((sample) => sample.visible && sample.ready);
  expect(visibleFollowups.length).toBeGreaterThan(0);
  expect(new Set(visibleFollowups.map((sample) => sample.top)).size).toBe(1);
  expect(trace.saveStates).toEqual([]);
  expect(trace.cls).toBeLessThanOrEqual(0.01);
}

test('Merge restores a multi-file saved workspace without visual or save churn, on desktop and phone sizes', async ({ page, context }) => {
  await page.setViewportSize(WIDE.viewport);
  const files = await Promise.all(['January.pdf', 'February.pdf', 'March.pdf'].map(async (name) => ({
    name,
    mimeType: 'application/pdf',
    buffer: await makePdfBuffer(name),
  })));
  await openMergeTool(page, files);

  await rotateFirstPage(page, WIDE);
  const railStatus = page.locator('[class*="draft-status-row"]', { hasText: 'Draft saved' }).filter({ visible: true });
  await expect(railStatus).toHaveCount(1, { timeout: 15_000 });
  let saved = await savedWithRotation(page, 90);
  expect(saved).toMatchObject({ fileCount: 3, pageCount: 27, revision: expect.any(Number), updatedAt: expect.any(Number) });
  const nameBefore = await page.locator('#page-grid-heading [class*="name"]').first().innerText();
  // Below 1024px the desktop rail status is not shown.
  for (const { viewport } of [COMPACT, MOBILE]) {
    await page.setViewportSize(viewport);
    await expect(railStatus).toHaveCount(0);
  }

  let open = page;
  for (const [index, restoreCase] of [MOBILE, COMPACT, WIDE].entries()) {
    await test.step(`restore, then a real edit, on ${restoreCase.name}`, async () => {
      // The page's pre-paint reader must still arm a valid pointer when the
      // optional recent-files index is corrupt; IndexedDB remains authoritative
      // for restoring the actual workspace. The phone restores with it intact.
      if (restoreCase !== MOBILE) {
        await open.evaluate(() => localStorage.setItem('pdf-toolkit:workspace:recent-files', '{not valid json'));
      }
      await open.close();
      open = await context.newPage();
      await restoreAndExpectNoChurn(open, restoreCase, saved);
      // The same output name comes back with the restored document.
      await expect(open.locator('#page-grid-heading [class*="name"]').first()).toHaveText(nameBefore);

      // A real edit still drives exactly one normal save.
      await rotateFirstPage(open, restoreCase);
      const afterEdit = await savedWithRotation(open, [180, 270, 0][index]);
      expect(afterEdit.revision).toBe(saved.revision + 1);
      expect(afterEdit.updatedAt).toBeGreaterThan(saved.updatedAt);
      saved = afterEdit;
    });
  }

  // The desktop rail says so while it happens, and leaving the page adds no save.
  await expect(open.getByText('Draft saved', { exact: true })).toBeVisible();
  await rotateFirstPage(open, WIDE);
  await expect(open.getByText('Saving draft…', { exact: true })).toBeVisible();
  await expect(open.getByText('Draft saved', { exact: true })).toBeVisible();
  saved = await savedWithRotation(open, 90);
  await open.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  // A save the flush started shows as saving until it lands; then read once.
  await passAppTime(open, 300);
  await expect(open.getByText('Saving draft…', { exact: true })).toHaveCount(0);
  expect(await readMergeWork(open)).toEqual(saved);
});
