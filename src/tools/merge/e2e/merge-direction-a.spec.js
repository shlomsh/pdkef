import { test, expect } from '@playwright/test';
import { makePdfBuffer as buildPdf } from '../../../../e2e/support/pdf.js';
import { ownAppTime, passAppTime } from '../../../../e2e/support/appTime.js';
import { waitForIsland } from '../../../../e2e/support/tool.js';

/* Direction A (2026-09-13): invariants of the document-centre layout, each
   standalone rather than a re-check of an existing scenario. */

const makePdfBuffer = (label, pageCount = 1) => buildPdf(label, { pages: pageCount });

test.describe('Chromium only', () => {
  test.skip(({ browserName }) => browserName === 'webkit', 'no Safari or iPhone reason');

  test('the Download element keeps the same DOM node across preparing and ready (MERGE-16)', async ({ page }) => {
    await ownAppTime(page);
    await page.goto('/merge/');
    await waitForIsland(page);

    const files = await Promise.all(['one.pdf', 'two.pdf'].map(async (name) => ({
      name,
      mimeType: 'application/pdf',
      buffer: await makePdfBuffer(name),
    })));
    await page.locator('input[type="file"]').setInputFiles(files);

    // Captured as soon as the element exists - DownloadElement.tsx renders one
    // <a data-state> for every state (one-file, preparing, ready, saved,
    // error), never a different component per state, so this handle should
    // stay valid through every transition below.
    const downloadLocator = page.locator('[data-state]');
    await expect(downloadLocator).toBeVisible({ timeout: 10_000 });
    const handle = await downloadLocator.elementHandle();
    if (!handle) throw new Error('Download element has no handle');
    await handle.evaluate((el) => { el.__guard = 1; });

    await expect(downloadLocator).toHaveAttribute('data-state', 'ready', { timeout: 10_000 });

    // Rotate the first page: the plan changes, so the pre-merge re-runs and
    // the element goes preparing -> ready again. The page cell's actions
    // cluster reveals on hover.
    const grid = page.locator('ul[class*="grid"]');
    const firstCard = grid.locator('> li[data-key]').first();
    // The grid stays hidden and re-sizes its cells until the fit settles
    // (MERGE-24); a hover before then is left off the cell once it moves, and
    // the Rotate button hides again under the click (CI run 40205538128).
    await page.locator('ul[data-page-grid][data-fit-settled]').waitFor();
    await firstCard.hover();
    // A MutationObserver installed before the click records every data-state
    // the node passes through, which a polling expect can miss on a fast
    // engine.
    await handle.evaluate((el) => {
      el.__states = [el.dataset.state];
      new MutationObserver(() => el.__states.push(el.dataset.state))
        .observe(el, { attributes: true, attributeFilter: ['data-state'] });
    });
    await firstCard.getByRole('button', { name: /^Rotate page/ }).click();
    // Nightly 959 (webkit) read ready>saved: a forced click on a hidden Rotate
    // changed nothing, so Download had nothing to prepare. Fail here instead.
    await expect(firstCard).toHaveAttribute('data-rotation', '90');

    // UX guidelines §2: the rebuild waits for quiet and is silent, so the
    // element stays ready after the change. Preparing shows only for a tap
    // that lands before the build is done, and that tap delivers on ready.
    // Time on purpose, in the page's own time: the element must stay ready through this window of the quiet wait.
    await passAppTime(page, 200);
    expect(await handle.evaluate((el) => el.__states.join('>'))).toBe('ready');
    const download = page.waitForEvent('download');
    // A dispatched click, not a pointer one: pointer-enter and pointer-down warm
    // the build (DownloadElement's onWarm), and a two-page build can finish
    // before the click lands, which reads ready>saved under load. Without the
    // warm-up the tap always beats the 1.5s quiet build, the path this guards.
    await downloadLocator.dispatchEvent('click');
    await download;
    await expect.poll(() => handle.evaluate((el) => el.__states.join('>'))).toMatch(/^ready>preparing>(ready|saved)/);

    const stillSameNode = await page.evaluate(
      (el) => el.isConnected && el.__guard === 1 && el === document.querySelector('[data-state]'),
      handle,
    );
    expect(stillSameNode).toBe(true);
  });

  test('a clicked cell lets go of its action buttons when the pointer moves on', async ({ page }) => {
    // Shlomi (2026-09-13): after a click on Rotate, that cell kept its
    // buttons open (`:focus-within` held by the clicked button) while the
    // pointer hovered another page - two clusters at once. The reveal now
    // follows hover and :focus-visible only; a keyboard-focused cell still
    // shows its cluster.
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/merge/');
    await waitForIsland(page);
    await page.locator('input[type="file"]').setInputFiles([
      { name: 'six.pdf', mimeType: 'application/pdf', buffer: await makePdfBuffer('six', 6) },
    ]);
    await page.locator('[data-state="one-file"]').waitFor({ timeout: 10_000 });
    // The grid is hidden until the fit settles, and a hover before then retries with
    // Playwright's rotating scroll alignment (DEBT-67).
    await page.locator('ul[data-page-grid][data-fit-settled]').waitFor({ timeout: 10_000 });

    const cells = page.locator('ul[class*="grid"] > li[data-key]');
    const cluster = (index) => cells.nth(index).locator('[class*="actions"]');
    await cells.nth(2).hover();
    await cells.nth(2).getByRole('button', { name: /^Rotate page/ }).click();
    await expect(cells.nth(2)).toHaveAttribute('data-rotation', '90');

    await cells.nth(4).hover();
    await expect(cluster(4)).toHaveCSS('visibility', 'visible');
    await expect(cluster(2)).toHaveCSS('visibility', 'hidden');

    // Keyboard focus reveals a cell's cluster. A keyboard event establishes
    // focus-visible modality before targeting the cell directly, after the
    // earlier pointer click.
    await page.keyboard.press('Tab');
    await cells.nth(3).focus();
    await expect(cells.nth(3)).toBeFocused();
    await expect(cluster(3)).toHaveCSS('visibility', 'visible');
  });

  test('a page cell scrolled to its start clears the sticky app bar', async ({ page }) => {
    // A cell scrolled to its start (by keyboard focus or anything else) put its
    // action buttons under the sticky app bar (DEBT-67).
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/merge/');
    await waitForIsland(page);
    await page.locator('input[type="file"]').setInputFiles([
      { name: 'six.pdf', mimeType: 'application/pdf', buffer: await makePdfBuffer('six', 6) },
    ]);
    await page.locator('ul[data-page-grid][data-fit-settled]').waitFor({ timeout: 10_000 });

    const cell = page.locator('ul[class*="grid"] > li[data-key]').nth(2);
    const barBottom = await page.evaluate(() => document.querySelector('div.sticky.top-0').getBoundingClientRect().bottom);
    // The cell, and a button inside it (keyboard focus scrolls the button, not its cell).
    for (const target of [cell, cell.getByRole('button', { name: /^Rotate page/, includeHidden: true })]) {
      const top = await target.evaluate((el) => {
        el.scrollIntoView({ block: 'start' });
        return el.getBoundingClientRect().top;
      });
      expect(top).toBeGreaterThanOrEqual(barBottom - 1);
    }
  });

  test('a phone-width window with a mouse: a press held still on a page reveals its controls', async ({ page }) => {
    // GRID-11: below 768px the cluster is display:none until `[data-selected]`
    // (PageCellActions.module.css), which a long press sets; a click opens the
    // page large. A narrowed window has no hover reveal, so a mouse held still
    // there counts as a long press (usePageLongPress.ts).
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/merge/');
    await waitForIsland(page);
    await page.locator('input[type="file"]').setInputFiles([
      { name: 'three.pdf', mimeType: 'application/pdf', buffer: await makePdfBuffer('three', 3) },
    ]);
    await page.locator('[data-state="one-file"]').waitFor({ timeout: 10_000 });
    // The grid is hidden until the fit settles, and a hover before then retries with
    // Playwright's rotating scroll alignment (DEBT-67).
    await page.locator('ul[data-page-grid][data-fit-settled]').waitFor({ timeout: 10_000 });

    const first = page.locator('ul[class*="grid"] > li[data-key]').first();
    const rotateButton = first.getByRole('button', { name: /^Rotate page/ });
    await expect(rotateButton).toBeHidden();
    await first.hover({ position: { x: 5, y: 5 } });
    await page.mouse.down();
    await expect(rotateButton).toBeVisible();
    await page.mouse.up();
    // The release after the hold is not a click that opens the page.
    await rotateButton.click();
    await expect(first).toHaveAttribute('data-rotation', '90');
    await expect(page.locator('dialog[open]')).toHaveCount(0);
  });

  test('the phone subhead has no clipped last line at 375x812', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/he/merge/'); // the English phone hero has no subhead
    await waitForIsland(page);

    const sentences = page.locator('[data-hero-sub] [data-hero-sentence]');
    const total = await sentences.count();
    const visible = [];
    for (let i = 0; i < total; i += 1) {
      if (await sentences.nth(i).isVisible()) visible.push(i);
    }
    // MERGE-06: on a phone, every sentence after the first is hidden outright
    // (never line-clamped, which cut a sentence mid-word) - exactly one
    // sentence remains, and it must be a whole thought, not a fragment.
    expect(visible).toHaveLength(1);
    const text = (await sentences.nth(visible[0]).innerText()).trim();
    expect(text.endsWith('.')).toBe(true);

    const sub = page.locator('[data-hero-sub]');
    const [scrollHeight, clientHeight] = await sub.evaluate((el) => [el.scrollHeight, el.clientHeight]);
    // No overflow clipping: the visible sentence's own box is not cut short by
    // a fixed-height ancestor.
    expect(scrollHeight).toBe(clientHeight);
  });
});

/* Reported by Shlomi (2026-09-13): at 375px, after a reload, no thumbnails.
   Two causes, both fixed in this build. The browser restores the scroll
   offset the page had before the reload, measured against a layout the
   draft restore then grows by a whole document, so the page opened below
   the grid where nothing was near enough to render; the island sets
   history.scrollRestoration to manual while files are loaded and, because
   WebKit applies that unreliably, resets a restored document once its async
   grid has mounted. And the IntersectionObserver only reports on a rendering
   frame, so a hidden document never rendered a thing; the grid now scans
   the cells near the viewport itself when it mounts and when the document
   becomes visible. This guard covers the first: reload from the bottom of
   the page, and the first page cell in view must render. Runs on the
   webkit (iPhone 15) project only, where the report came from and whose
   scroll restoration is the quirk. Restores a draft across the reload, so
   service workers are blocked (docs/troubleshooting.md). */
test.describe('thumbnails after a reload', () => {
  test.use({ serviceWorkers: 'block' });
  test.skip(({ browserName }) => browserName !== 'webkit', 'a WebKit scroll restoration quirk');

  test('a reload from the bottom of the page opens on the grid and renders the first visible page', async ({ page }) => {
    await page.goto('/merge/');
    await waitForIsland(page);

    const files = await Promise.all(['one.pdf', 'two.pdf', 'three.pdf'].map(async (name) => ({
      name,
      mimeType: 'application/pdf',
      buffer: await makePdfBuffer(name, 3),
    })));
    await page.locator('input[type="file"]').setInputFiles(files);
    await expect(page.locator('[data-state="ready"]')).toBeVisible({ timeout: 15_000 });
    // The rail's status line (`.draft-status-row` since the rail reorder; a
    // `.draft-chip` before that).
    await expect(page.locator('[class*="draft-status-row"]').filter({ hasText: 'Draft saved' }).first()).toBeAttached({ timeout: 10_000 });

    // Scrolled before the grid has its height, the reload would open at the top and prove nothing.
    await page.locator('ul[data-page-grid][data-fit-settled]').waitFor();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(page.locator('li[class*="page"][data-key]').first()).not.toBeInViewport();
    // Time on purpose: WebKit says nothing when it has stored the scroll position it may restore.
    await page.waitForTimeout(400);
    await page.reload();
    await waitForIsland(page);
    const cells = page.locator('li[class*="page"][data-key]');
    await expect(cells).toHaveCount(9, { timeout: 10_000 });

    // A page cell is within the viewport without any scrolling by the person...
    await expect.poll(() => page.evaluate(() => {
      const cell = [...document.querySelectorAll('li[class*="page"][data-key]')]
        .find((c) => { const r = c.getBoundingClientRect(); return r.bottom > 0 && r.top < window.innerHeight; });
      return cell ? cell.getAttribute('data-key') : null;
    }), { timeout: 10_000 }).not.toBeNull();
    // ...and it has its thumbnail.
    await expect.poll(() => page.evaluate(() => {
      const cell = [...document.querySelectorAll('li[class*="page"][data-key]')]
        .find((c) => { const r = c.getBoundingClientRect(); return r.bottom > 0 && r.top < window.innerHeight; });
      return !!cell?.querySelector('img[src^="data:"]');
    }), { timeout: 15_000 }).toBe(true);
  });
});
