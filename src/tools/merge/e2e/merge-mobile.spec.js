import { test, expect } from '@playwright/test';
import { makePdfBuffer } from '../../../../e2e/support/pdf.js';
import { waitForIsland } from '../../../../e2e/support/tool.js';
import { holdUntil, tapUntil } from '../../../../e2e/support/touch.js';

/* Direction A (2026-09-13): MERGE-06, re-measured at 375 x 812 (the size the
   critique used) against the rebuilt phone layout - a horizontally
   scrolling chip row (`ul[class*="chip-row"]`) replacing the add bar and
   the rail's file list, sticky per-file captions, a long press on a page
   cell that reveals that cell's own 44px controls while a tap opens the
   page large (GRID-11; there is no Edit pages mode any more). MERGE-24 (2026-10-23): below 1024px there is no bottom sheet any
   more - a quiet Download in the sticky file row, and the completion row
   (page numbers, Download, Share/Compress/Sign) under the last page.
   This spec runs under the `webkit` project (added to its testMatch in
   playwright.config.js) at iPhone 15, which is already this size; it also
   runs on `chromium` (the project every other Merge spec uses), where we
   set the viewport ourselves so the same assertions catch a regression on
   both engines. */
async function useMobileViewport(page, testInfo) {
  if (testInfo.project.name === 'chromium') {
    await page.setViewportSize({ width: 375, height: 812 });
  }
}

const makeMultiPagePdfBuffer = (label, pageCount) => makePdfBuffer(label, { pages: pageCount });

test.describe('Merge on a phone (MERGE-06)', () => {
  test('empty state: Choose files lands within the first screen', async ({ page }, testInfo) => {
    await useMobileViewport(page, testInfo);
    await page.goto('/merge/');
    await waitForIsland(page);

    const chooseButton = page.getByText('Choose files', { exact: true });
    await expect(chooseButton).toBeVisible();
    const box = await chooseButton.boundingBox();
    if (!box) throw new Error('Choose files has no bounding box');
    // The whole button sits inside the first screen, whatever the device's height
    // and however many lines the notices above it wrap to.
    expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize().height);
  });

  test('loaded state: no horizontal overflow, the chip row is visible, Download fits the viewport', async ({ page }, testInfo) => {
    await useMobileViewport(page, testInfo);
    await page.goto('/merge/');
    await waitForIsland(page);

    const files = await Promise.all(['one.pdf', 'two.pdf'].map(async (name) => ({
      name,
      mimeType: 'application/pdf',
      buffer: await makePdfBuffer(name),
    })));
    await page.locator('input[type="file"]').setInputFiles(files);

    const chipRow = page.locator('ul[class*="chip-row"]');
    await expect(chipRow).toBeVisible();
    await expect(chipRow.locator('> li').first()).toBeVisible();

    // Nothing on the page forces the document itself to scroll sideways -
    // the chip row scrolls internally, the page does not.
    const overflows = await page.evaluate(
      () => document.documentElement.scrollWidth !== document.documentElement.clientWidth,
    );
    expect(overflows).toBe(false);

    // The file-order select sits fully inside the viewport, with no
    // sideways scrolling needed to reach it.
    const viewportWidth = page.viewportSize()?.width ?? 0;
    for (const control of [
      page.locator('[data-merge-file-controls] button[aria-haspopup="listbox"]'),
    ]) {
      const controlBox = await control.boundingBox();
      if (!controlBox) throw new Error('File control has no bounding box');
      expect(controlBox.x).toBeGreaterThanOrEqual(0);
      expect(controlBox.x + controlBox.width).toBeLessThanOrEqual(viewportWidth);
    }

    // MERGE-24: the quiet Download in the sticky file row is in the viewport
    // with no scrolling; the main Download sits in the completion row under
    // the pages.
    const quiet = page.locator('[data-quiet-download]');
    await expect(quiet).toBeVisible({ timeout: 10_000 });
    const viewportSize = page.viewportSize();
    if (!viewportSize) throw new Error('No viewport size');
    const quietBox = await quiet.boundingBox();
    if (!quietBox) throw new Error('Quiet Download has no bounding box');
    expect(quietBox.x).toBeGreaterThanOrEqual(0);
    expect(quietBox.y).toBeGreaterThanOrEqual(0);
    expect(quietBox.x + quietBox.width).toBeLessThanOrEqual(viewportSize.width + 1);
    expect(quietBox.y + quietBox.height).toBeLessThanOrEqual(viewportSize.height + 1);
  });

  test('touch reorder has an explicit gesture hint and suppresses native long-press targets', async ({ page, browser }, testInfo) => {
    let work = page;
    let touchContext;
    if (testInfo.project.name === 'chromium') {
      touchContext = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
      work = await touchContext.newPage();
    }

    await work.goto('/merge/');
    await waitForIsland(work);

    const files = await Promise.all(['one.pdf', 'two.pdf'].map(async (name) => ({
      name,
      mimeType: 'application/pdf',
      buffer: await makePdfBuffer(name),
    })));
    await work.locator('input[type="file"]').setInputFiles(files);

    await expect(work.getByText('Touch and hold a file or page, then drag to reorder.', { exact: true })).toBeVisible();

    const chip = work.locator('ul[class*="chip-row"] > li').first();
    await expect(chip).toHaveCSS('user-select', 'none');
    await expect(chip).toHaveCSS('cursor', 'grab');
    // A swipe on a chip scrolls the rows or the page; only a held press picks it up.
    await expect(chip).toHaveCSS('touch-action', 'pan-y');

    // A chip is a drag target first. Its click once scrolled to the file
    // caption on every tap, so a short/aborted drag jumped the document to an
    // apparently random location. Since 2026-12-17 a tap brings the file's
    // first page into view only when it is out of view (revealPage.ts); the
    // first file's first page is in view here, so nothing moves.
    const scrollBeforeTap = await work.evaluate(() => window.scrollY);
    await chip.click();
    // Time on purpose: a negative check, the tap must not scroll.
    await work.waitForTimeout(150);
    expect(await work.evaluate(() => window.scrollY)).toBe(scrollBeforeTap);

    const thumbnail = work.locator('li[data-key] img').first();
    await expect(thumbnail).toBeVisible({ timeout: 10_000 });
    await expect(thumbnail).toHaveCSS('pointer-events', 'none');
    await expect(thumbnail).toHaveAttribute('draggable', 'false');

    if (touchContext) await touchContext.close();
  });

  test('a press-and-hold with a drifting thumb picks a file chip up and drops it after its neighbour (MERGE-28)', async ({ browser }, testInfo) => {
    // CDP touch events are Chromium-only; the iPhone itself is checked by hand.
    test.skip(testInfo.project.name !== 'chromium', 'drives touch through CDP');
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
    const work = await context.newPage();
    await work.goto('/merge/');
    await waitForIsland(work);

    const files = await Promise.all(['alpha.pdf', 'beta.pdf'].map(async (name) => ({
      name,
      mimeType: 'application/pdf',
      buffer: await makePdfBuffer(name),
    })));
    await work.locator('input[type="file"]').setInputFiles(files);

    const chips = work.locator('[data-testid="chip-row"] > li[data-chip]');
    await expect(chips).toHaveCount(2);
    await expect(chips.first()).toContainText('alpha');
    const from = await chips.first().boundingBox();
    const to = await chips.nth(1).boundingBox();
    if (!from || !to) throw new Error('chip has no bounding box');

    const cdp = await context.newCDPSession(work);
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
    });
    const x0 = from.x + from.width / 2;
    const y = from.y + from.height / 2;
    await touch('touchStart', x0, y);
    // An ordinary thumb is never perfectly still during the hold: a few
    // pixels of drift must not cancel the pickup. Once the hold ends, the
    // chip says it is held.
    await touch('touchMove', x0 + 2, y + 2);
    await expect(chips.first()).toHaveClass(/chip-is-chosen/);
    const xEnd = to.x + to.width - 4;
    for (let step = 1; step <= 12; step += 1) {
      await touch('touchMove', x0 + ((xEnd - x0) * step) / 12, y);
    }
    // Mid-drag: the chip floats on the page, outside the row's scroller and
    // fade mask, and its slot has already moved after beta. Waiting for that
    // slot also lets Sortable's own drag-over tick see the final position
    // before the finger lifts.
    await expect(work.locator('body > [data-chip]')).toHaveCount(1);
    await expect(chips.nth(1)).toHaveClass(/chip-is-ghost/);
    await touch('touchEnd', xEnd, y);

    await expect(chips.first()).toContainText('beta');
    await expect(chips.nth(1)).toContainText('alpha');
    await expect(work.locator('body > [data-chip]')).toHaveCount(0);
    await context.close();
  });

  test("a tap opens a page large, a long press reveals that page's 44px controls, and only that page's (GRID-11)", async ({ page, browser }, testInfo) => {
    // Like a photo library (Shlomi, 2026-12-17): a tap on a page opens it
    // large, a long press reveals that cell's own Rotate / Hide cluster, and
    // a press elsewhere lets go of it. This needs a real touch context on
    // chromium; webkit's iPhone 15 project already provides one, so it keeps
    // using the shared `page` fixture.
    let work = page;
    let touchContext;
    if (testInfo.project.name === 'chromium') {
      touchContext = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
      work = await touchContext.newPage();
    }

    await work.goto('/merge/');
    await waitForIsland(work);

    const files = await Promise.all(['one.pdf', 'two.pdf'].map(async (name) => ({
      name,
      mimeType: 'application/pdf',
      buffer: await makePdfBuffer(name),
    })));
    await work.locator('input[type="file"]').setInputFiles(files);

    const cards = work.locator('ul[class*="grid"] > li[data-key]');
    const firstCard = cards.nth(0);
    const secondCard = cards.nth(1);
    await expect(firstCard).toBeVisible({ timeout: 10_000 });
    await work.locator('ul[data-page-grid][data-fit-settled]').waitFor();
    const rotateButton = firstCard.getByRole('button', { name: /^Rotate page/ });
    const preview = work.locator('dialog[open]');

    // Before any press, neither cell's cluster is usable on touch.
    await expect(rotateButton).toBeHidden();
    // There is no Open button any more: the page itself opens.
    await expect(firstCard.locator('button')).toHaveCount(2);

    // A tap opens the page large, and shows no cluster.
    const firstBox = await firstCard.boundingBox();
    if (!firstBox) throw new Error('first card has no bounding box');
    await tapUntil(work, { x: firstBox.x + firstBox.width / 2, y: firstBox.y + firstBox.height / 2 }, () => preview.isVisible());
    await expect(rotateButton).toBeHidden();
    await work.keyboard.press('Escape');
    await expect(preview).toHaveCount(0);

    // A long press reveals that cell's cluster, and only that cell's.
    await holdUntil(work, firstCard, rotateButton);
    await expect(secondCard.locator('[class*="actions"]')).toBeHidden();

    // On a coarse pointer the button's own border box IS the 44x44 hit area
    // (PageCellActions.module.css `@media (pointer: coarse)`). A tap 5px
    // inside its top edge (outside the 32px glyph) still rotates the page,
    // and opens nothing.
    const box = await rotateButton.boundingBox();
    if (!box) throw new Error('Rotate button has no bounding box');
    expect(Math.round(box.width)).toBe(44);
    expect(Math.round(box.height)).toBe(44);
    await work.mouse.click(box.x + box.width / 2, box.y + 5);
    await expect(firstCard).toHaveAttribute('data-rotation', '90');
    await expect(preview).toHaveCount(0);

    // A long press on the second page moves the cluster to it.
    await holdUntil(work, secondCard, secondCard.getByRole('button', { name: /^Rotate page/ }));
    await expect(rotateButton).toBeHidden();

    // A press outside the grid lets go.
    await work.locator('h1').first().tap();
    await expect(secondCard.getByRole('button', { name: /^Rotate page/ })).toBeHidden();

    if (touchContext) await touchContext.close();
  });

  test('the two-tap path holds at 375px', async ({ page }, testInfo) => {
    await useMobileViewport(page, testInfo);
    await page.goto('/merge/');
    await waitForIsland(page);

    const files = await Promise.all(['a.pdf', 'b.pdf'].map(async (name) => ({
      name,
      mimeType: 'application/pdf',
      buffer: await makePdfBuffer(name),
    })));
    await page.locator('input[type="file"]').setInputFiles(files);

    const downloadLink = page.getByRole('link', { name: /Download merged PDF/ });
    await expect(downloadLink).toBeVisible({ timeout: 10_000 });
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      downloadLink.click(),
    ]);
    expect(download.suggestedFilename()).toBe('merged_a.pdf');
  });

  test('file controls are directly visible and sorting still changes the merged output', async ({ page }, testInfo) => {
    await useMobileViewport(page, testInfo);
    await page.goto('/merge/');
    await waitForIsland(page);

    const files = await Promise.all(['one.pdf', 'two.pdf', 'three.pdf'].map(async (name) => ({
      name,
      mimeType: 'application/pdf',
      buffer: await makePdfBuffer(name),
    })));
    await page.locator('input[type="file"]').setInputFiles(files);

    const body = page.locator('[data-merge-file-controls]');
    await expect(body).toBeVisible();
    const box = await body.boundingBox();
    const viewport = page.viewportSize();
    if (!box || !viewport) throw new Error('Controls or viewport unavailable');
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1);

    // The locked phone header (docs/merge-phone-header.md): Add sits in the tool row, between Redo and Clear all.
    await expect(body.getByRole('button', { name: 'Add files', exact: true })).toBeVisible();
    await expect(body.getByRole('button', { name: 'Clear all files', exact: true })).toBeVisible();
    await expect(body.locator('button[aria-haspopup="listbox"]')).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Add page numbers' })).toBeVisible();
    await expect(page.locator('summary', { hasText: '⋯' })).toHaveCount(0);
    const cards = page.locator('ul[class*="grid"] > li[data-key]');
    await expect(cards).toHaveCount(3);
    await body.locator('button[aria-haspopup="listbox"]').click();
    await page.getByRole('option', { name: 'Reversed' }).click();
    await expect(cards.first()).toHaveAttribute('aria-label', /three\.pdf/);
    await page.getByRole('checkbox', { name: 'Add page numbers' }).check();
    await expect(page.getByRole('checkbox', { name: 'Add page numbers' })).toBeChecked();
  });

  for (const route of ['/merge/', '/he/merge/']) {
    test(`visible mobile file controls fit in ${route} and leave the desktop controls in place`, async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      await page.goto(route);
      await waitForIsland(page);
      await page.locator('input[type="file"]').setInputFiles(await Promise.all(['one.pdf', 'two.pdf'].map(async (name) => ({
        name, mimeType: 'application/pdf', buffer: await makePdfBuffer(name),
      }))));
      const controls = page.locator('[data-merge-file-controls]');
      for (const width of [320, 375, 393, 402, 768]) {
        await page.setViewportSize({ width, height: 812 });
        await expect(controls).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        const cardBox = await page.locator('[data-hide-identity][data-tool-loaded]').boundingBox();
        if (!cardBox) throw new Error('Loaded Merge card unavailable');
        const expectedGutter = width < 560 ? 16 : 24;
        expect(cardBox.x).toBeLessThanOrEqual(expectedGutter + 1);
        expect(cardBox.width).toBeGreaterThanOrEqual(width - (expectedGutter * 2) - 1);
        const controlsBox = await controls.boundingBox();
        if (!controlsBox) throw new Error('Mobile controls unavailable');
        expect(controlsBox.x + controlsBox.width).toBeLessThanOrEqual(width);
        // The row wraps rather than scrolls: nothing is clipped sideways.
        expect(await controls.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
        // From 375px Sort, Undo, Redo, Add and Clear all share one line;
        // Clear all keeps its word where the row has room for it (402px).
        const centres = await controls.locator(':scope > *:not([data-rearranged-note])').evaluateAll((els) => els
          .filter((el) => el.getClientRects().length > 0 && el.getAttribute('aria-hidden') !== 'true')
          .map((el) => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; }));
        const oneLine = Math.max(...centres) - Math.min(...centres) < 4;
        // Below 375px the row may wrap; the width rides along to name the failing one.
        expect({ width, fits: oneLine || width < 375 }).toEqual({ width, fits: true });
        await expect(controls.locator('[class*="tool-clear-word"]')).toBeVisible({ visible: width >= 402 });
        for (const control of await controls.locator('button, select, label').all()) {
          await expect(control).toBeVisible();
          const controlBox = await control.boundingBox();
          expect(controlBox.x).toBeGreaterThanOrEqual(0);
          expect(controlBox.x + controlBox.width).toBeLessThanOrEqual(width);
        }
        await controls.locator('button[aria-haspopup="listbox"]').click();
        await page.locator('[role="option"][data-value="reversed"]').click();
        await expect(page.locator('ul[class*="grid"] > li[data-key]').first()).toHaveAttribute('aria-label', /two\.pdf/);
        await page.getByRole('checkbox', { name: /Add page numbers|מספרי עמודים/ }).check();
        await expect(page.getByRole('checkbox', { name: /Add page numbers|מספרי עמודים/ })).toBeChecked();
        await controls.locator('button[aria-haspopup="listbox"]').click();
        await page.locator('[role="option"][data-value="added"]').click();
      }
      await page.setViewportSize({ width: 1280, height: 900 });
      await expect(controls).toBeHidden();
      await expect(page.locator('ul[class*="file-list"]')).toBeVisible();
      await expect(page.locator('[class*="rail-pinned"] a[download]')).toBeVisible();
      await expect(page.locator('.trust-chips')).toBeVisible();
    });
  }

  /* Review finding (2026-09-14): the caption's own negative bottom margin
     (visual tightening, PageGrid.module.css) pulls the first row of its
     run up underneath it; combined with `position: sticky` and its
     z-index that overlap was a real hit-test region, not only a paint one
     - measured, caption bottom 404.53px vs. first-row cell top 398.14px, a
     6.39px band where `elementFromPoint` returned the caption `<li>`
     instead of the cell, swallowing the tap. The caption's `::before` now
     restores pointer events everywhere except that sliver, so the tap
     falls through to the cell there while the caption's own label stays a
     valid hit target elsewhere (critique P0 guard, merge-direction-a.spec.js). */
  test('the sticky per-file caption never intercepts a tap on the row beneath it', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/merge/');
    await waitForIsland(page);

    // A run of 4 or more pages gets a full-width caption (PageGrid.tsx).
    const buffer = await makeMultiPagePdfBuffer('four-pages', 4);
    await page.locator('input[type="file"]').setInputFiles({
      name: 'four-pages.pdf',
      mimeType: 'application/pdf',
      buffer,
    });

    const caption = page.locator('li[data-caption-for]').first();
    await expect(caption).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('li[data-key]').first()).toBeVisible();

    // Mid-screen, clear of the app bar and the sticky file row whatever sits above the list.
    await page.locator('li[data-key]').first().evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const hit = await page.evaluate(() => {
      const firstCell = document.querySelector('li[data-key]');
      const rect = firstCell.getBoundingClientRect();
      // 5px inside the cell's own top-left corner - the exact point the
      // review's caption-overlap.mjs measured the caption swallowing.
      const el = document.elementFromPoint(rect.left + 5, rect.top + 5);
      return {
        dataKey: el?.closest('[data-key]')?.getAttribute('data-key') ?? null,
        dataCaptionFor: el?.closest('[data-caption-for]')?.getAttribute('data-caption-for') ?? null,
      };
    });
    expect(hit.dataCaptionFor).toBeNull();
    expect(hit.dataKey).not.toBeNull();
  });

  /* MERGE-21 (iPhone, 2026-10-12): a bank export named with digits, letters
     and underscores has no line-break opportunity anywhere, so the output-name
     heading drew on one line past the white document's right edge and the
     page scrolled sideways. The name's text is measured with a Range: the
     span's own box is clamped to the card, only its ink overflows. */
  // The locked phone header (2026-12-17): the name takes one line beside
  // Download and ends in an ellipsis, so its box stays inside the card.
  test('a long name with no break points stays inside the card', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/merge/');
    await waitForIsland(page);

    const names = ['Statement_20260730163241_123456789_AccountSummary.pdf', 'Statement_20260815091502_123456789_AccountSummary.pdf'];
    const files = await Promise.all(names.map(async (name) => ({
      name,
      mimeType: 'application/pdf',
      buffer: await makePdfBuffer(name),
    })));
    await page.locator('input[type="file"]').setInputFiles(files);

    const name = page.locator('#page-grid-heading span[contenteditable]').first();
    await expect(name).toHaveText('merged_Statement_20260730163241_123456789_AccountSummary', { timeout: 10_000 });

    const layout = await name.evaluate((el) => {
      const card = el.closest('[class*="_document_"]');
      const text = el.getBoundingClientRect();
      const box = card.getBoundingClientRect();
      return {
        overflowLeft: box.left - text.left,
        overflowRight: text.right - box.right,
        pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    expect.soft(layout.overflowRight).toBeLessThanOrEqual(0);
    expect.soft(layout.overflowLeft).toBeLessThanOrEqual(0);
    expect.soft(layout.pageOverflow).toBeLessThanOrEqual(0);
  });

  /* MERGE-24 (2026-10-23, Shlomi): below 1024px there is no bottom sheet. The
     quiet Download in the sticky file row is always in reach; the completion
     row sits in the flow under the last page, and nothing in the workspace is
     sticky to a bottom edge. */
  for (const size of [{ width: 375, height: 812 }, { width: 820, height: 1180 }]) {
    test(`no bottom sheet at ${size.width}x${size.height}: quiet Download stays in reach, the completion row follows the pages`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/merge/');
      await waitForIsland(page);
      await page.locator('input[type="file"]').setInputFiles(await Promise.all([
        ['first.pdf', 30],
        ['second.pdf', 14],
      ].map(async ([name, count]) => ({
        name,
        mimeType: 'application/pdf',
        buffer: await makeMultiPagePdfBuffer(name, count),
      }))));
      const cells = page.locator('ul[class*="grid"] > li[data-key]');
      await expect(cells).toHaveCount(44);

      const quiet = page.locator('[data-quiet-download]');
      const inViewport = async () => {
        const box = await quiet.boundingBox();
        if (!box) throw new Error('Quiet Download has no bounding box');
        return box.y >= 0 && box.y + box.height <= size.height + 1 && box.x >= 0 && box.x + box.width <= size.width + 1;
      };
      await expect(quiet).toBeVisible({ timeout: 10_000 });
      expect(await inViewport()).toBe(true);

      // MERGE-24: the rule is "scrolled to the last page". The sticky file bar
      // leaves with its card, so scroll the last page cell into view, not the
      // document end.
      await cells.last().evaluate((el) => el.scrollIntoView({ block: 'end' }));
      expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
      expect(await inViewport()).toBe(true);
      expect((await quiet.boundingBox()).height).toBeGreaterThanOrEqual(44);

      // The completion row starts below the last page's bottom.
      const lastBottom = (await cells.last().boundingBox()).y + (await cells.last().boundingBox()).height;
      const pinned = page.locator('[class*="rail-pinned"]');
      const pinnedBox = await pinned.boundingBox();
      if (!pinnedBox) throw new Error('Completion row has no bounding box');
      expect(pinnedBox.y).toBeGreaterThanOrEqual(lastBottom - 1);
      const order = await pinned.evaluate((el) => [...el.children].map((c) => c.className));
      const kinds = order.map((c) => (/page-numbers-row/.test(c) ? 'page-numbers' : /handoff-row/.test(c) ? 'handoff' : /box/.test(c) ? 'download' : 'other'));
      expect(kinds.filter((k) => k !== 'other')).toEqual(['page-numbers', 'download', 'handoff']);

      // Nothing in the workspace anchors itself to a bottom edge.
      const bottomSticky = await page.evaluate(() => [...document.querySelectorAll('[data-merge-workspace-ready] *')]
        .filter((el) => {
          const cs = getComputedStyle(el);
          return cs.position === 'sticky' && cs.bottom !== 'auto';
        }).length);
      expect(bottomSticky).toBe(0);
    });
  }

  /* MERGE-24 (2026-10-23): below 1024px the quiet Download opens the done strip
     under the sticky bar (hand-offs, rating, close); the desktop rail never does. */
  test('quiet Download opens the done strip on a phone, and the desktop rail never does', async ({ page }, testInfo) => {
    await useMobileViewport(page, testInfo);
    await page.goto('/merge/');
    await waitForIsland(page);
    const files = await Promise.all(['one.pdf', 'two.pdf'].map(async (name) => ({
      name,
      mimeType: 'application/pdf',
      buffer: await makePdfBuffer(name),
    })));
    await page.locator('input[type="file"]').setInputFiles(files);

    const quiet = page.locator('a[data-quiet-download]');
    await expect(quiet).toBeVisible({ timeout: 10_000 });
    const strip = page.locator('[data-merge-done-strip]');
    await expect(strip).toHaveCount(0);
    await quiet.click();
    await expect(strip).toBeVisible();
    await expect(strip.getByRole('button', { name: /^Compress/ })).toBeVisible();
    await expect(strip.getByRole('button', { name: /^Sign/ })).toBeVisible();
    // SEO-55: the rating ask is a modal dialog now. It is mounted inside the strip but paints in the top layer.
    const rating = page.getByRole('dialog', { name: 'How did it go?' });
    await expect(rating).toBeVisible({ timeout: 5000 });
    await expect(rating).toHaveCount(1);

    // Not now leaves the dialog without rating; the page underneath is usable again.
    await rating.getByRole('button', { name: 'Not now' }).click();
    await expect(rating).toHaveCount(0);

    // The done strip hangs under the pinned name line and chips.
    const barBox = await page.locator('[class*="pinned-head"]').first().boundingBox();
    const stripBox = await strip.boundingBox();
    if (!barBox || !stripBox) throw new Error('Bar or strip has no bounding box');
    const gap = stripBox.y - (barBox.y + barBox.height);
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThanOrEqual(12);

    await strip.getByRole('button', { name: 'Close' }).click();
    await expect(strip).toHaveCount(0);

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.locator('[class*="rail-pinned"] a[download]').click();
    // Time on purpose: a negative check, the strip must not reappear.
    await page.waitForTimeout(300);
    await expect(strip).toHaveCount(0);
  });

  test('the open done strip closes when the window widens past 1024px, and narrowing does not bring it back', async ({ page }, testInfo) => {
    await useMobileViewport(page, testInfo);
    await page.goto('/merge/');
    await waitForIsland(page);
    const files = await Promise.all(['one.pdf', 'two.pdf'].map(async (name) => ({
      name,
      mimeType: 'application/pdf',
      buffer: await makePdfBuffer(name),
    })));
    await page.locator('input[type="file"]').setInputFiles(files);

    const quiet = page.locator('a[data-quiet-download]');
    await expect(quiet).toBeVisible({ timeout: 10_000 });
    const strip = page.locator('[data-merge-done-strip]');
    await quiet.click();
    await expect(strip).toBeVisible();

    const rating = page.getByRole('dialog', { name: 'How did it go?' });
    await rating.getByRole('button', { name: 'Not now' }).click();
    await expect(rating).toHaveCount(0);

    const phone = page.viewportSize();
    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(strip).toHaveCount(0);
    await page.setViewportSize(phone);
    await expect(quiet).toBeVisible();
    await expect(strip).toHaveCount(0);
  });

  /* MERGE-24 (2026-10-24): every chip carries its own remove button. */
  // The locked phone header (2026-12-17): a 34px pill, its remove button
  // shown once the chip is lit (a hover here, a tap on a phone).
  // Shlomi, 2026-12-17, on his iPhone: the chips wrap like a page, two rows
  // in view, and a swipe up scrolls the next rows in, the top ones leaving.
  test('many files show two rows of chips that scroll up and down, never sideways', async ({ browser }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'drives touch through CDP');
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
    const work = await context.newPage();
    await work.goto('/merge/');
    await waitForIsland(work);
    const files = await Promise.all(Array.from({ length: 12 }, async (_, i) => ({
      name: `${String(i + 1).padStart(2, '0')} Lecture notes.pdf`,
      mimeType: 'application/pdf',
      buffer: await makePdfBuffer(`lecture ${i + 1}`),
    })));
    await work.locator('input[type="file"]').setInputFiles(files);
    const chips = work.locator('ul[class*="chip-row"] > li');
    await expect(chips).toHaveCount(12);

    const scroller = work.locator('[data-chip-scroll]');
    const box = await scroller.evaluate((el) => {
      const tops = [...new Set(Array.from(el.querySelectorAll('[data-chip]'), (chip) => Math.round(chip.getBoundingClientRect().top)))];
      const rect = el.getBoundingClientRect();
      const inView = tops.filter((top) => top >= rect.top - 1 && top + 40 <= rect.bottom + 1);
      return { rows: tops.length, inView: inView.length, sideways: el.scrollWidth - el.clientWidth, down: el.scrollHeight - el.clientHeight };
    });
    expect(box.rows).toBeGreaterThan(2);
    expect(box.inView).toBe(2);
    expect(box.sideways).toBeLessThanOrEqual(0);
    expect(box.down).toBeGreaterThan(0);

    const first = await chips.first().boundingBox();
    if (!first) throw new Error('chip has no bounding box');
    const cdp = await context.newCDPSession(work);
    await cdp.send('Input.synthesizeScrollGesture', {
      x: Math.round(first.x + first.width / 2),
      y: Math.round(first.y + first.height + 10),
      yDistance: -60,
      gestureSourceType: 'touch',
      speed: 800,
    });
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(20);
    await context.close();
  });

  test('a lit chip shows a 44px remove button over its 34px pill, and it removes that file', async ({ page }, testInfo) => {
    await useMobileViewport(page, testInfo);
    await page.goto('/merge/');
    await waitForIsland(page);
    const files = await Promise.all(['one.pdf', 'two.pdf', 'three.pdf'].map(async (name) => ({
      name,
      mimeType: 'application/pdf',
      buffer: await makePdfBuffer(name),
    })));
    await page.locator('input[type="file"]').setInputFiles(files);

    const chips = page.locator('ul[class*="chip-row"] > li');
    await expect(chips).toHaveCount(3);
    const remove = chips.nth(1).getByRole('button', { name: /two\.pdf/ });
    await expect(remove).toHaveCSS('opacity', '0');
    // The tag, at the pill's start: once lit, the remove button covers the name's end.
    await chips.nth(1).locator('[class*="chip-tag"]').hover();
    await expect(remove).toHaveCSS('opacity', '1');
    const box = await remove.boundingBox();
    const pillBox = await chips.nth(1).locator('[class*="chip-pill"]').boundingBox();
    if (!box || !pillBox) throw new Error('Remove button or pill has no bounding box');
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(Math.round(pillBox.height)).toBe(34);

    await remove.click();
    await expect(chips).toHaveCount(2);
    await expect(page.locator('ul[class*="grid"] > li[data-key]')).toHaveCount(2);
    await page.getByRole('button', { name: 'Undo last change' }).click();
    await expect(chips).toHaveCount(3);
  });
});
