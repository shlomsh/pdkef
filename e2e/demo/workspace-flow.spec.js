import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { scrollStory, stageLocator } from './heroDemoHelpers.js';
import { PRACTICE_DOCUMENTS } from '../../src/site-lib/sampleDocument.ts';
import { waitForIsland } from '../support/tool.js';
test.use({serviceWorkers:'block'});

// MEM-01: a raw workspace record is now a content-addressed entry (its own
// `tool` field is the primary key, `recent:<id>`, not a friendly tool name),
// carrying every tool's work in one `work` map rather than one record per
// tool. `tools` below is which tools have work on that entry, derived the
// same way readDraftMeta/hasDraftHint do - see draftStore.ts's header comment.
// QUAL-10: opening or restoring an unchanged document deliberately does not
// write to `work` any more - only a real edit does (useDraftPersistence.js's
// `isDirty`), so a freshly opened file's `tools` stays `[]` here. Use
// currentIndexRow below to assert the entry itself (cacheRecentFile writes
// that independently of isDirty) rather than `work`.
async function draftSnapshot(page) {
  return page.evaluate(async () => {
    const dbs = await indexedDB.databases();
    if (!dbs.some(db => db.name === 'pdf-toolkit-workspace')) return [];
    return new Promise(resolve => {
      const request = indexedDB.open('pdf-toolkit-workspace');
      request.onsuccess = () => {
        const db = request.result;
        const records = db.transaction('workspace').objectStore('workspace').getAll();
        records.onsuccess = () => {
          resolve(records.result
            .filter(record => typeof record.tool === 'string' && record.tool.startsWith('work:'))
            .map(({fileName, savedAt, work}) => ({fileName, savedAt, tools: Object.keys(work || {})})));
          db.close();
        };
      };
    });
  });
}

// MEM-01: the entry's index row (pdf-toolkit:workspace:recent-files) is
// where preview/savedAt live now, found via the tool's pointer
// (pdf-toolkit:workspace:current:<tool>) - see draftStore.ts's header
// comment. Both are read directly here rather than through draftStore.js
// itself, the same way ToolPageLayout.astro's own pre-paint script does,
// since page.evaluate cannot import an ES module.
async function currentIndexRow(page, tool) {
  return page.evaluate(tool => {
    const id = localStorage.getItem('pdf-toolkit:workspace:current:' + tool);
    if (!id) return null;
    const entries = JSON.parse(localStorage.getItem('pdf-toolkit:workspace:recent-files') || '[]');
    return entries.find(entry => entry.id === id) ?? null;
  }, tool);
}

// Opening a file stamps the shared entry's savedAt twice in quick succession:
// cacheRecentFile runs once immediately with no preview yet (PdfRedactTool.tsx's
// and PdfSignTool.tsx's `onDocument`), then again once the page-1 thumbnail
// finishes rendering, this time carrying `preview` (useDraftPersistence.js's
// preview effect). Both calls independently take `Date.now()`
// (draftStore.ts's cacheRecentFile) and each does its own async content hash
// plus IndexedDB round trip, so they are not guaranteed to commit in call
// order - the no-preview write can land after the with-preview one and bump
// savedAt again without changing fileName or preview, since upsertIndexEntry
// keeps whichever preview is already present but always takes the incoming
// savedAt. Poll until two reads agree before treating the entry as settled,
// rather than snapshotting savedAt while a write may still be in flight.
async function stableSavedAt(page, tool) {
  let previous;
  for (let attempt = 0; attempt < 25; attempt++) {
    const current = (await currentIndexRow(page, tool))?.savedAt;
    if (current !== undefined && current === previous) return current;
    previous = current;
    // Time on purpose: the interval between two reads of savedAt.
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error(`savedAt for '${tool}' never settled`);
}

test('complete stories, information, session handoff, and real bundled sample entry', async ({ page }) => {
  const { redact: letter, sign: form } = PRACTICE_DOCUMENTS;
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  const before = await draftSnapshot(page);
  await expect(page.locator('#home-files').getByRole('button',{name:/Open bundled sample PDF/})).toContainText(letter.fileName);
  await expect(page.locator(`#home-files img[src="${letter.preview}"]`)).toBeVisible();
  for (const [key, fraction, beat] of [['sign',.55,'fill-allergies'], ['sign',.81,'sign'], ['sign',.93,'share'], ['blur',.37,'blur'], ['blur',.5,'blackout'], ['blur',.64,'whiteout'], ['blur',.78,'delete']]) {
    await scrollStory(page,key,fraction);
    await expect.poll(() => stageLocator(page,key).evaluate((el,beat) => Number(el.style.getPropertyValue(`--p-${beat}`)),beat)).toBe(1);
  }
  // The closing "Give it a try" stage participates in the same card system
  // as the information cards, so it has the shared reveal, pattern, and
  // scroll-linked depth treatment as it arrives below the final story card.
  const headings = await page.locator('#home-information .card-reveal h2').allTextContents();
  // The founder-story card is The O on the English page (TheO.astro), a
  // section before #home-information rather than one of these cards.
  expect(headings).toEqual(['Free PDF tools, rated by the people who use them','Close the tab. Keep your progress.','Your PDF tools, even offline','Questions about these free PDF tools','Private by design. Open to inspect.','Give it a try.']);
  // All cards use the document scroll; no hidden inner vertical scroll areas.
  expect(await page.locator('#home-information section').evaluateAll(elements => elements.every(el => !['auto','scroll'].includes(getComputedStyle(el).overflowY) && [...el.querySelectorAll('p,h2')].every(text => { const r = text.getBoundingClientRect(); return !r.height || r.bottom <= el.getBoundingClientRect().bottom + 1; })))).toBe(true);
  await page.locator('#try-workspace').scrollIntoViewIfNeeded();
  expect(await draftSnapshot(page)).toEqual(before);
  await page.keyboard.press('ControlOrMeta+Home');
  // Explicit top movement also covers browsers mapping that key differently.
  await page.evaluate(() => window.scrollTo(0,0));
  expect(await draftSnapshot(page)).toEqual(before);
  await page.locator('#try-workspace').getByRole('button',{name:form.fileName}).click();
  await expect(page).toHaveURL(/\/sign\/$/);
  await expect(page.locator('canvas').first()).toBeVisible({timeout:20000});
  await expect(page.locator('[data-output-name]')).toHaveText(`signed_${form.fileName}`);
  // QUAL-10: opening alone deliberately writes no `work` (that starts on the
  // first real edit); the entry and its current-tool pointer are what land
  // immediately, which is what the recents card below actually reads.
  await expect.poll(async () => (await currentIndexRow(page, 'sign'))?.fileName).toBe(form.fileName);
  await page.goto('/');
  const recent = page.locator('.workspace-launcher button[aria-label^="Open recent file"]');
  await expect(recent).toContainText(form.fileName);
  await expect(recent).not.toContainText('Bundled sample');
  await recent.click();
  await expect(page).toHaveURL(/\/sign\/$/);
  expect(errors).toEqual([]);
});

test('the complete form fits above the dock on a laptop and iPhone-sized viewport', async ({ page }) => {
  for (const viewport of [{width:1280,height:720},{width:390,height:844}]) {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await scrollStory(page,'sign',.81);
    const stage = stageLocator(page,'sign');
    const screen = await stage.locator('[class*="_screen_"]').boundingBox();
    const date = await stage.locator('[class*="_date-line_"]').boundingBox();
    expect(date.y + date.height).toBeLessThanOrEqual(screen.y + screen.height + 1);
    expect(date.x).toBeGreaterThanOrEqual(screen.x - 1);
    expect(date.x + date.width).toBeLessThanOrEqual(screen.x + screen.width + 1);
    await scrollStory(page,'blur',.74);
    const bill = stageLocator(page,'blur');
    const billScreen = await bill.locator('[class*="_screen_"]').boundingBox();
    const billEnd = await bill.locator('[class*="_doc-line_"]').last().boundingBox();
    expect(billEnd.y + billEnd.height).toBeLessThanOrEqual(billScreen.y + billScreen.height + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test('the complete form fits above the dock on a laptop and iPhone-sized viewport, the phone is flat and the dock is a rail at 390px', async ({ page }) => {
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  await scrollStory(page,'sign',.81);
  const stage = stageLocator(page,'sign');
  await expect(stage.locator('[class*="_phone_"]')).toHaveCSS('box-shadow','none');
  const dock = page.locator('.home-dock');
  expect(await dock.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
});

test('the same source PDF is deduplicated to its latest tool and opens from the desktop launcher', async ({ page }) => {
  const bytes = readFileSync('public/images/redaction-guide/sample.pdf');
  for (const tool of ['sign','redact']) {
    await page.goto(`/${tool}/`);
    await waitForIsland(page);
    await page.locator('input[type="file"]').first().setInputFiles({name:`my-${tool}-document.pdf`,mimeType:'application/pdf',buffer:bytes});
    await expect(page.locator('canvas').first()).toBeVisible();
    // QUAL-10: opening alone writes no `work` (that starts on the first real
    // edit) - the entry and its current-tool pointer are what dedup/resume
    // actually read, so assert those instead of `work`.
    await expect.poll(async () => (await currentIndexRow(page, tool))?.fileName).toBe(`my-${tool}-document.pdf`);
    await expect.poll(async () => (await currentIndexRow(page, tool))?.preview).toMatch(/^data:image/);
  }
  // The index row's savedAt is what the tile's "just now" reads; the home page
  // only reads it, so it must come back unchanged.
  const savedAt = await stableSavedAt(page, 'sign');
  await page.goto('/');
  const icons = page.locator('.workspace-launcher li button[aria-label^="Open recent file"]');
  // Both editor visits use the same sample bytes. The recent-files cache is
  // content-addressed, so one source stays one launcher card and its latest
  // tool is the natural resume destination.
  await expect(icons).toHaveCount(1);
  await expect(icons).toContainText('my-redact-document.pdf');
  await expect(icons).toContainText('Blur & Redact');
  for (const icon of await icons.all()) {
    await expect(icon.locator('img')).toBeVisible();
    await expect(icon).toContainText('just now');
  }
  expect((await currentIndexRow(page, 'sign'))?.savedAt).toBe(savedAt);
  const before = await draftSnapshot(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await scrollStory(page,'blur',1);
  expect(await draftSnapshot(page)).toEqual(before);
  await page.evaluate(() => window.scrollTo(0,0));
  await icons.click();
  await expect(page).toHaveURL(/\/redact\/$/);
  await expect(page.locator('canvas').first()).toBeVisible();
});

test('mobile always shows the file workspace before the live demo', async ({ page }) => {
  // 767px is the upper edge of the single-column mobile layout. This guards
  // the breakpoint where the workspace used to get moved inside the tour,
  // after the demo, despite the mobile layout still being active.
  await page.setViewportSize({ width: 767, height: 844 });
  await page.goto('/');
  const order = () => page.evaluate(() => {
    const hero = document.querySelector('.home-hero');
    // Not #home-tour: it now wraps the whole page (hero included), so "dock
    // before tour" is no longer a meaningful DOM-order relationship - dock
    // is checked below against the demo track instead, which is the region
    // this guard originally cared about the workspace/dock not sliding into.
    const demoTrack = document.querySelector('.demo-track[data-demo-track="mobile"]');
    const files = document.getElementById('home-files');
    const dock = document.querySelector('.home-dock');
    return {
      heroContainsFiles: hero?.contains(files) ?? false,
      filesFirst: !!(files.compareDocumentPosition(dock) & Node.DOCUMENT_POSITION_FOLLOWING),
      dockOutsideDemo: Boolean(dock && demoTrack && !demoTrack.contains(dock)),
    };
  });
  await expect.poll(order).toEqual({ heroContainsFiles: true, filesFirst: true, dockOutsideDemo: true });
  await expect(page.locator('#home-files [data-home-picker]')).toBeInViewport();
  await scrollStory(page, 'sign', .81);
  const stage = stageLocator(page, 'sign');
  const screen = await stage.locator('[class*="_screen_"]').boundingBox();
  const date = await stage.locator('[class*="_date-line_"]').boundingBox();
  expect(date.y + date.height).toBeLessThanOrEqual(screen.y + screen.height + 1);
  expect(date.x).toBeGreaterThanOrEqual(screen.x - 1);
  expect(date.x + date.width).toBeLessThanOrEqual(screen.x + screen.width + 1);
  await page.locator('#try-workspace').scrollIntoViewIfNeeded();
  await expect.poll(order).toEqual({ heroContainsFiles: true, filesFirst: true, dockOutsideDemo: true });
  // This half of the test wants a *fresh load at the top*, and the line above
  // has just scrolled to the closing card near the end of a ~14,000px page.
  // Scroll restoration would put the reload back there and win the race
  // against the scrollTo below, leaving the picker legitimately offscreen and
  // failing the viewport assertion for a reason that has nothing to do with
  // what this guard is about. It used to pass by accident: the old
  // arrangeWorkspace() re-parenting changed layout during load, which was
  // enough to defeat restoration. Removing that made restoration reliable, so
  // the precondition now has to be stated rather than assumed.
  await page.evaluate(() => { history.scrollRestoration = 'manual'; });
  await page.reload();
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(0);
  await expect.poll(order).toEqual({ heroContainsFiles: true, filesFirst: true, dockOutsideDemo: true });
  await expect(page.locator('#home-files [data-home-picker]')).toBeInViewport();
  await scrollStory(page, 'blur', .64);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.locator('.home-hero > #home-files')).toHaveCount(1);
  await scrollStory(page, 'sign', .81);
});

test('desktop keeps one compact launcher and live demo after completion', async ({ page }) => {
  await page.goto('/');
  const picker = page.locator('#home-files [data-home-picker]');
  const initial = await picker.boundingBox();
  await page.locator('#try-workspace').scrollIntoViewIfNeeded();
  await page.locator('[data-workspace-return]').click();
  const returned = await picker.boundingBox();
  expect(returned.width).toBe(initial.width);
  expect(returned.height).toBe(initial.height);
  expect(returned.x).toBe(initial.x);
  await scrollStory(page, 'blur', .64);
  await page.reload();
  await scrollStory(page, 'sign', .81);
});
