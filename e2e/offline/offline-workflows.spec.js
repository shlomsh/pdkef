import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { LANGUAGE_ACCEPTANCE_MATRIX } from '../../src/tools/sign/lib/languageAcceptance.js';
import { makePdfBuffer as buildPdf, makeEncryptedPdf } from '../support/pdf.js';
import { openTool, waitForIsland } from '../support/tool.js';
import { scanPdf } from '../support/scanPdf.js';
import { ownAppTime, passAppTime } from '../support/appTime.js';

const offlineLanguageLayouts = new Map([
  ['arabic', { xRatio: 0.75, yRatio: 0.25 }],
  ['bengali-assamese', { xRatio: 0.25, yRatio: 0.45 }],
  ['chinese-simplified', { xRatio: 0.25, yRatio: 0.65 }],
]);
const representativeOfflineLanguagePacks = LANGUAGE_ACCEPTANCE_MATRIX
  .filter((row) => offlineLanguageLayouts.has(row.id))
  .map((row) => ({
    text: row.sample,
    edited: `${row.sample}!`,
    family: row.families[0],
    ...offlineLanguageLayouts.get(row.id),
  }));

/*
 * SIGN-07: "processing must work offline once required assets are
 * provisioned" is a written product promise (see the install-pdf-app and
 * how-to-sign-a-pdf-on-* SEO copy: "let its required assets load before
 * disconnecting" / "test an export... before going offline"), and until now
 * nothing exercised it - which is how two real bugs shipped unnoticed. First,
 * `CACHE_VERSION` (public/sw.js) was hashed from the precache manifest's URL
 * list alone, which had shrunk to a single constant entry, so every build
 * produced the identical cache name and a same-URL asset (a font, an icon)
 * could never be invalidated by a content change - fixed by hashing every
 * dist/ file's actual bytes instead (scripts/buildId.mjs). Second, and only
 * findable from a real Chromium tab: `Cache.match()` silently fails to match
 * the live `FetchEvent.request` object for any `destination: 'script'`
 * request - exactly how a `client:load` island loads its own hydration
 * bundle - even when the identical URL is verifiably precached and matches
 * fine as a plain string. Every tool would 404 its own JS offline regardless
 * of how much sw.js precached; see the fetch handler's branch 2 in sw.js for
 * the fix and the full account. Every test here does the same shape: warm
 * the runtime cache with a real online pass, then flip the browser context
 * offline before repeating the operation, so a regression in either of these
 * - or a reintroduced network call in open/edit/export - fails here instead
 * of shipping.
 */

const makePdfBuffer = (label) => buildPdf(label, { title: false, lines: [{ text: label }] });

async function waitForServiceWorkerControl(page) {
  await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller !== null, null, {
    timeout: 15_000,
  });
}

// page.waitForFunction treats an async callback's Promise as truthy at once, so poll the answer.
async function pollInPage(page, fn, arg, timeout = 20_000) {
  await expect.poll(() => page.evaluate(fn, arg), { timeout }).toBe(true);
}

// The install is complete and every file the page has asked for is on the device (the report
// beacon and the host's analytics script are never saved).
async function waitUntilSavedForOffline(page) {
  await pollInPage(page, async () => {
    if (!await caches.match('/__pdkef/precache-complete/')) return false;
    const urls = performance.getEntriesByType('resource').map((entry) => new URL(entry.name))
      .filter((url) => url.origin === location.origin && !/^\/(api|_vercel)\//.test(url.pathname));
    return (await Promise.all(urls.map((url) => caches.match(url.href)))).every(Boolean);
  }, null, 60_000);
}

async function purgeAppCaches(page) {
  // What activate() does to the previous build's cache on a real deploy -
  // used here to simulate an upgrade without needing a second build.
  await page.evaluate(async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith('pdkef-')).map((key) => caches.delete(key)));
  });
}

async function openSignToolWithFile(page, buffer, name = 'offline-e2e.pdf') {
  await page.goto('/sign/?next=0');
  await waitForIsland(page);
  const fileChooserPromise = page.waitForEvent('filechooser');
  await page.locator('#app').getByText('Choose file', { exact: true }).click();
  const fileChooser = await fileChooserPromise;
  await fileChooser.setFiles({ name, mimeType: 'application/pdf', buffer });
  await expect(page.locator('[class*="page-wrapper"]')).toBeVisible();
  await expect(page.locator('[class*="page-overlay"]')).toBeVisible();
}

// The workspace's own "Download" button (not the toolbar's identically-named
// shortcut, which carries a `title` and resolves as a second match) lives in
// the export-actions row under the page canvas.
function workspaceDownloadButton(page) {
  return page.locator('[class*="export-actions"]').getByRole('button', { name: 'Download', exact: true });
}

async function addTextAt(page, text, xRatio, yRatio) {
  const textTool = page.getByRole('toolbar', { name: 'PDF annotations' }).getByRole('button', { name: 'Text', exact: true });
  if ((await textTool.getAttribute('aria-pressed')) !== 'true') await textTool.click();
  const overlay = page.locator('[class*="page-overlay"]').first();
  await overlay.scrollIntoViewIfNeeded();
  const box = await overlay.boundingBox();
  if (!box) throw new Error('PDF overlay has no bounding box');
  await overlay.click({ position: { x: box.width * xRatio, y: box.height * yRatio } });
  const input = page.locator('[data-editor-element][data-editor-active] [data-editor-text-input]');
  await expect(input).toBeVisible();
  await input.fill(text);
  await expect(input).toHaveValue(text);
  // Deselect so the debounced autosave sees a settled snapshot rather than
  // racing a still-open editing session.
  await page.keyboard.press('Escape');
}

async function addTextWithOfflineFont(page, { text, family, xRatio, yRatio }) {
  const textTool = page.getByRole('toolbar', { name: 'PDF annotations' }).getByRole('button', { name: 'Text', exact: true });
  if ((await textTool.getAttribute('aria-pressed')) !== 'true') await textTool.click();
  const overlay = page.locator('[class*="page-overlay"]').first();
  const box = await overlay.boundingBox();
  if (!box) throw new Error('PDF overlay has no bounding box');
  await overlay.click({ position: { x: box.width * xRatio, y: box.height * yRatio } });
  const input = page.locator('[data-editor-element][data-editor-active] [data-editor-text-input]');
  await input.fill(text);

  await page.locator('[data-editor-element][data-editor-active]').getByTitle(/^Font:/).click();
  await page.locator(`[role="option"][data-font-name="${family}"]`).click();

  // Selecting a family now provisions it automatically (the font picker no
  // longer has a separate "Make offline" control). The worker writes this
  // marker only after every face in the family has reached the app cache, so
  // waiting for it verifies the actual readiness contract before disconnecting.
  await pollInPage(page, async (selectedFamily) => {
    const marker = `/__pdkef/offline-font-pack/${encodeURIComponent(selectedFamily)}`;
    const cacheNames = await caches.keys();
    const markers = await Promise.all(cacheNames
      .filter((name) => name.startsWith('pdkef-'))
      .map(async (name) => (await caches.open(name)).match(marker)));
    return markers.some(Boolean);
  }, family, 90_000);
  await page.keyboard.press('Escape');
}

async function searchableTextFromDownload(download) {
  const path = await download.path();
  if (!path) throw new Error('Playwright did not retain the downloaded PDF');
  const task = getDocument({
    data: new Uint8Array(await readFile(path)),
    disableWorker: true,
    useWorkerFetch: false,
    isEvalSupported: false,
  });
  const pdf = await task.promise;
  const strings = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const pdfPage = await pdf.getPage(pageNumber);
    const content = await pdfPage.getTextContent();
    strings.push(...content.items.map((item) => item.str));
  }
  await task.destroy();
  return strings.join('');
}

async function textInputWithValue(page, value) {
  const inputs = page.locator('[data-editor-text-input]');
  for (let index = 0; index < await inputs.count(); index += 1) {
    const input = inputs.nth(index);
    if (await input.inputValue() === value) return input;
  }
  throw new Error(`No text field contains ${value}`);
}

test.describe('offline workflows (SIGN-07)', () => {
  test('Merge completes fully offline once the page has been visited online', async ({ page, context }) => {
    await page.goto('/merge/');
    await waitForIsland(page);

    // MERGE-12: there is no Merge button any more - the pre-merge runs on
    // idle and the Download link takes its place once ready.
    const files = await Promise.all(
      ['a.pdf', 'b.pdf'].map(async (name) => ({ name, mimeType: 'application/pdf', buffer: await makePdfBuffer(name) })),
    );
    await page.locator('input[type="file"]').setInputFiles(files);
    await expect(page.getByRole('link', { name: /Download merged PDF/ })).toHaveAttribute('href', /^blob:/, { timeout: 10_000 });
    // MEM-39: opening the files is what installs the worker.
    await waitForServiceWorkerControl(page);
    await waitUntilSavedForOffline(page);

    await context.setOffline(true);
    try {
      await page.reload();
      await waitForIsland(page);

      const offlineFiles = await Promise.all(
        ['c.pdf', 'd.pdf'].map(async (name) => ({ name, mimeType: 'application/pdf', buffer: await makePdfBuffer(name) })),
      );
      await page.locator('input[type="file"]').setInputFiles(offlineFiles);

      const download = page.getByRole('link', { name: /Download merged PDF/ });
      await expect(download).toBeVisible({ timeout: 10_000 });
      await expect(download).toHaveAttribute('href', /^blob:/);
    } finally {
      await context.setOffline(false);
    }
  });

  // MEM-40: "download only what the page asks for": the install carries no home-page files, and an offline
  // page the worker has no copy of is answered with the home page only when the person opened it.
  async function openCompressWithFile(page) {
    await page.goto('/compress/');
    await waitForIsland(page);
    // MEM-39: the worker installs once a file is open, not on the visit.
    await page.locator('astro-island input[type="file"]').setInputFiles({
      name: 'offline-e2e.pdf', mimeType: 'application/pdf', buffer: await makePdfBuffer('compress offline fixture'),
    });
    await waitForServiceWorkerControl(page);
    // The worker installs the pages open at that moment; its marker means that install set is complete.
    await pollInPage(page, async () => !!(await caches.match('/__pdkef/precache-complete/')), null, 60_000);
  }

  test('a tool you opened works offline, and one you never opened is not answered with the home page (MEM-40)', async ({ page, context }) => {
    await openCompressWithFile(page);
    expect(await page.evaluate(async () => !!(await caches.match('/merge/')))).toBe(false);

    await context.setOffline(true);
    try {
      await page.goto('/compress/');
      await page.locator('[data-tool-page] #app astro-island[client="load"]:not([ssr])').first().waitFor();
      await expect(page.locator('astro-island input[type="file"]')).toBeAttached();

      // Never visited, and the home page was never opened: the navigation fails, the browser shows its own offline page.
      await expect(page.goto('/merge/')).rejects.toThrow(/net::ERR_/);
    } finally {
      await context.setOffline(false);
    }
  });

  // MEM-40: the installed app starts at `/`, so the device that remembers an install caches the home
  // page without anyone opening it. The test above is the same flow on a device without the key.
  test('a device that installed the app caches the home page, and an offline page the worker has no copy of is answered with it (MEM-40)', async ({ page, context }) => {
    await page.addInitScript(() => { try { localStorage.setItem('pdkef:app-installed', '1'); } catch {} });
    await openCompressWithFile(page);
    await pollInPage(page, async () => {
      const stored = await caches.match('/__pdkef/manifest/');
      if (!stored) return false;
      const { pages } = await stored.json();
      const held = await Promise.all((pages['/'] ?? []).map((url) => caches.match(url)));
      return held.every(Boolean);
    }, null, 60_000);
    expect(await page.evaluate(async () => !!(await caches.match('/merge/')))).toBe(false);

    await context.setOffline(true);
    try {
      await page.goto('/merge/');
      await expect(page).toHaveTitle(/Free PDF Tools Online/);
    } finally {
      await context.setOffline(false);
    }
  });

  test('once the home page was opened online, an offline page the worker has no copy of is answered with it (MEM-40)', async ({ page, context }) => {
    await openCompressWithFile(page);
    await page.goto('/');
    // The home page's rest-of-closure is cached in the background after the visit.
    await pollInPage(page, async () => {
      const stored = await caches.match('/__pdkef/manifest/');
      if (!stored) return false;
      const { pages } = await stored.json();
      const held = await Promise.all((pages['/'] ?? []).map((url) => caches.match(url)));
      return held.every(Boolean);
    }, null, 60_000);
    expect(await page.evaluate(async () => !!(await caches.match('/merge/')))).toBe(false);

    await context.setOffline(true);
    try {
      await page.goto('/merge/');
      await expect(page).toHaveTitle(/Free PDF Tools Online/);
    } finally {
      await context.setOffline(false);
    }
  });

  test('Sign: restoring a draft and exporting complete fully offline', async ({ page, context }) => {
    await openSignToolWithFile(page, await makePdfBuffer('offline sign fixture'));
    await waitForServiceWorkerControl(page);
    await addTextAt(page, 'Offline export check', 0.3, 0.3);
    await expect(page.getByText('Draft saved')).toBeVisible();

    // Warm the export path itself (fontkit/pdf-lib/the default font), not
    // just page load, before going offline.
    const [firstDownload] = await Promise.all([
      page.waitForEvent('download'),
      workspaceDownloadButton(page).click(),
    ]);
    expect(firstDownload.suggestedFilename()).toMatch(/^signed_/);
    await waitUntilSavedForOffline(page);

    await context.setOffline(true);
    try {
      await page.reload();
      // No file picker interaction here - the draft (source bytes + edits) is
      // restored from IndexedDB on mount, independent of the network.
      await expect(page.locator('[class*="page-wrapper"]')).toBeVisible();
      const restoredText = page.locator('[data-editor-element] textarea[data-editor-text-input]');
      await expect(restoredText).toHaveValue('Offline export check');

      const [secondDownload] = await Promise.all([
        page.waitForEvent('download'),
        workspaceDownloadButton(page).click(),
      ]);
      expect(secondDownload.suggestedFilename()).toMatch(/^signed_/);
    } finally {
      await context.setOffline(false);
    }
  });

  test('Sign: provisioned RTL, shaping-heavy, and CJK families stay editable and searchable offline', async ({ page, context }) => {
    await openSignToolWithFile(page, await makePdfBuffer('offline language fixture'), 'offline-languages.pdf');
    await waitForServiceWorkerControl(page);

    const cases = representativeOfflineLanguagePacks;
    expect(cases.map(({ family }) => family)).toEqual([
      'Noto Sans SC',
      'Scheherazade New',
      'Noto Sans Bengali',
    ]);
    for (const fontCase of cases) await addTextWithOfflineFont(page, fontCase);
    await expect(page.getByText('Draft saved')).toBeVisible();

    await context.setOffline(true);
    try {
      await page.reload();
      await expect(page.locator('[class*="page-wrapper"]')).toBeVisible();
      await expect(page.locator('[data-editor-text-input]')).toHaveCount(cases.length);
      for (const fontCase of cases) {
        const input = await textInputWithValue(page, fontCase.text);
        await input.locator('xpath=..').dblclick();
        await input.fill(fontCase.edited);
        await page.keyboard.press('Escape');
      }

      const [download] = await Promise.all([
        page.waitForEvent('download'),
        workspaceDownloadButton(page).click(),
      ]);
      const extracted = await searchableTextFromDownload(download);
      expect(extracted).not.toContain('\uFFFD');
      expect((extracted.match(/!/g) || []).length).toBeGreaterThanOrEqual(cases.length);
      expect(extracted).toMatch(/[\u0600-\u06ff]/);
      expect(extracted).toMatch(/[\u0980-\u09ff]/);
      expect(extracted).toMatch(/[\u3400-\u9fff]/);
    } finally {
      await context.setOffline(false);
    }
  });

  test('Sign: an in-progress draft survives an app-cache upgrade', async ({ page }) => {
    await openSignToolWithFile(page, await makePdfBuffer('upgrade survival fixture'));
    await waitForServiceWorkerControl(page);
    await addTextAt(page, 'Upgrade survival check', 0.3, 0.4);
    await expect(page.getByText('Draft saved')).toBeVisible();

    // Simulate the moment a new deploy's activate() drops the previous
    // build's cache. The draft (IndexedDB, a separate store from Cache
    // Storage) must not be reachable from this at all.
    await purgeAppCaches(page);

    await page.reload();
    await waitForIsland(page);
    await expect(page.locator('[class*="page-wrapper"]')).toBeVisible();
    const restoredText = page.locator('[data-editor-element] textarea[data-editor-text-input]');
    await expect(restoredText).toHaveValue('Upgrade survival check');
  });
});

// MEM-39: Vercel bills per request and the worker's install is dozens of them, so a page that
// shows no tool registers it only once a person has opened a file in a tool. MEM-43: a tool page
// registers on its first visit, because it says "airplane mode still works".
test.describe('the worker waits for a file on pages that show no tool (MEM-39, MEM-43)', () => {
  for (const route of ['/', '/about/']) {
    test(`a first visit to ${route} with no file opened registers no worker and never asks for sw.js`, async ({ page, context }) => {
      const requested = [];
      // Playwright reports a worker script's own fetch only behind an experimental
      // flag, so the registration and cache checks below are the real proof; this
      // list still catches a page that asks for the files itself.
      context.on('request', (request) => requested.push(new URL(request.url()).pathname));
      // The page's own clock is driven from here: registration waits on load, hydration and an
      // idle moment, 10 s after load at most (registrationReady.ts), so the clock runs past that.
      await ownAppTime(page);
      await page.goto(route);
      await passAppTime(page, 15_000);
      expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
      expect(await page.evaluate(async () => (await caches.keys()).filter((key) => key.startsWith('pdkef-')))).toEqual([]);
      expect(requested).not.toContain('/sw.js');
      expect(requested).not.toContain('/precache-manifest.json');
    });
  }

  test('a device that remembers a file registers the worker at load on a page with no tool', async ({ page }) => {
    await page.goto('/compress/');
    await waitForIsland(page);
    await page.locator('astro-island input[type="file"]').setInputFiles({
      name: 'engaged.pdf', mimeType: 'application/pdf', buffer: await makePdfBuffer('engaged fixture'),
    });
    await waitForServiceWorkerControl(page);

    // Drop the worker but keep the device's memory of a file. A page loaded now,
    // with no file opened in it, must register again on its own.
    await page.evaluate(async () => {
      for (const registration of await navigator.serviceWorker.getRegistrations()) await registration.unregister();
    });
    const later = await page.context().newPage();
    await later.goto('/about/');
    await pollInPage(later, async () => !!(await navigator.serviceWorker.getRegistration()), null, 15_000);
  });

  test('a first visit to the install page registers the worker with no file opened', async ({ page }) => {
    await page.goto('/install-pdf-app/');
    // waitForFunction would take the async callback's Promise as truthy at once, so poll the answer.
    await expect.poll(
      () => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())),
      { timeout: 15_000 },
    ).toBe(true);
  });
});

// MEM-43: "Turn on airplane mode and give it a try. It still works." is on the tool pages of the
// other editions, and "Works offline" is in the bar of every page, so it must hold for a first-time visitor who has not opened a file: the page installs the worker on
// that first visit, the person goes offline, and only then picks a file. Each case is a fresh
// context. PDF engine, workers and lazy chunks all have to come from the install.
const grid = 'ul[data-page-grid]';
const OFFLINE_FIRST_VISIT = [
  { route: '/redact/', ready: '.redact-draw-area' },
  { route: '/sign/?next=0', ready: '[class*="page-overlay"]' },
  { route: '/merge/', ready: grid },
  { route: '/compress/', ready: '[data-compress-status="done"]' },
  { route: '/split/', ready: 'ul[data-page-grid][data-fit-settled]' },
  { route: '/highlight-pdf/', ready: '[data-page-overlay]' },
  { route: '/unlock/', encrypted: true },
  { route: '/pdf-to-image/', ready: grid },
  { route: '/organize-pdf/', ready: grid },
  { route: '/extract-pdf-pages/', ready: grid },
  { route: '/rotate-pdf/', ready: grid },
  { route: '/remove-pages/', ready: grid },
];

test.describe('a tool works in airplane mode on its first visit (MEM-43)', () => {
  for (const { route, ready, encrypted } of OFFLINE_FIRST_VISIT) {
    test(`${route}: first visit, no file, install completes, offline, then a file opens`, async ({ page, context }) => {
      await page.goto(route);
      await waitForIsland(page);
      await waitForServiceWorkerControl(page);
      await pollInPage(page, async () => !!(await caches.match('/__pdkef/precache-complete/')), null, 60_000);

      await context.setOffline(true);
      try {
        const buffer = encrypted
          ? await makeEncryptedPdf({ password: 'pw' })
          : await makePdfBuffer('offline first visit', { pages: 2 });
        await page.locator('input[type="file"]').first().setInputFiles({ name: 'offline-first.pdf', mimeType: 'application/pdf', buffer });
        // Unlock's loaded state is its password field, found by label like the unlock spec does.
        const loaded = encrypted ? page.getByLabel('PDF password') : page.locator(ready).first();
        await loaded.waitFor({ timeout: 30_000 });
        await expect(page.getByText(/didn.t open|could not be read|may be damaged/i)).toHaveCount(0);
      } finally {
        await context.setOffline(false);
      }
    });
  }
});

// MEM-39: "It still works." is only true when a worker has the app on the device.
test.describe('the offline line on a tool page (MEM-39)', () => {
  const LINE = '[data-offline-status]';

  test('offline with a worker in control shows the line', async ({ page, context }) => {
    await page.addInitScript(() => localStorage.setItem('pdkef:file-opened', '1'));
    await page.goto('/sign/?next=0');
    await waitForServiceWorkerControl(page);
    await context.setOffline(true);
    try {
      await expect(page.locator(LINE)).toHaveText("You're offline right now. It still works.");
    } finally {
      await context.setOffline(false);
    }
  });

  // MEM-43: a tool page installs on its first visit now, so a page with no worker is one whose browser refused it.
  test.describe('with workers refused', () => {
  test.use({ serviceWorkers: 'block' });
    test('a first visit with no worker that goes offline does not show the line', async ({ page, context }) => {
      // The line's script is a module, so it is listening once `goto` sees `load`.
      await page.goto('/sign/?next=0');
      await context.setOffline(true);
      try {
        await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false);
        // The line is written in the page's own `offline` handler; two frames later it has run.
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await expect(page.locator(LINE)).toHaveText('');
      } finally {
        await context.setOffline(false);
      }
    });
  });
});

// A tool never opened online has no cached copy; offline the worker answers with the home page.
// The person is told why, instead of seeing a page that ignores them.
test.describe('a tool never opened online, visited offline', () => {
  test('says the tool is not saved on the device yet, and why', async ({ page, context }) => {
    await page.goto('/highlight-pdf/');
    await waitForIsland(page);
    await waitForServiceWorkerControl(page);
    await pollInPage(page, async () => !!(await caches.match('/__pdkef/precache-complete/')), null, 60_000);
    await page.goto('/');
    await pollInPage(page, async () => {
      const sheets = [...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => l.getAttribute('href'));
      return sheets.length > 0 && (await Promise.all(sheets.map((h) => caches.match(h)))).every(Boolean);
    }, null, 60_000);
    await context.setOffline(true);
    try {
      await page.goto('/scan-to-pdf/').catch(() => {});
      const notice = page.locator('[data-offline-notice]');
      await expect(notice).toBeVisible();
      await expect(notice).toContainText("This tool isn't saved for offline yet");
      await expect(notice).toContainText('Open this one once while you');
    } finally {
      await context.setOffline(false);
    }
  });
});

// Highlight offers Scan for a crooked scan. A device that never opened Scan has no copy of it, so leaving
// offline would end on an error page with the person's document gone from the screen.
test.describe('straightening offline, with Scan never opened', () => {
  test('stays on the document and says why, and goes once back online', async ({ page, context }) => {
    await page.goto('/highlight-pdf/');
    await waitForIsland(page);
    await waitForServiceWorkerControl(page);
    await pollInPage(page, async () => !!(await caches.match('/__pdkef/precache-complete/')), null, 60_000);
    await openTool(page, '/highlight-pdf/', { file: { name: 'crooked.pdf', buffer: await scanPdf(page, 3) }, overlaySelector: '[data-page-overlay]' });
    const offer = page.locator('[data-scan-offer]');
    await expect(offer).toBeVisible({ timeout: 20_000 });
    await context.setOffline(true);
    try {
      await offer.getByRole('button', { name: 'Straighten' }).click();
      await expect(offer).toContainText('Scan is not saved on this device yet', { timeout: 15_000 });
      expect(new URL(page.url()).pathname).toBe('/highlight-pdf/');
      await expect(page.locator('[data-page-overlay]')).toHaveCount(1);
    } finally {
      await context.setOffline(false);
    }
    await offer.getByRole('button', { name: 'Straighten' }).click();
    await page.waitForURL('**/scan-to-pdf/');
    // The whole of Scan was saved before leaving, so it loads again with no network.
    await context.setOffline(true);
    try {
      await page.reload();
      await waitForIsland(page);
      expect(await page.locator('[data-offline-notice]:visible').count()).toBe(0);
    } finally {
      await context.setOffline(false);
    }
  });
});
