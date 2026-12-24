import { test, expect } from '@playwright/test';
import { waitForIsland } from '../support/tool.js';
import { ownAppTime, passAppTime } from '../support/appTime.js';

// LOC-02: the one thing jsdom cannot prove about a localized tool page - that
// the shell actually mirrors under dir="rtl". Rendered rects only; copy and
// metadata are verify-seo.js's job.
//
// Needs a localized tool page in dist/. Until LOC-03 publishes one, that
// means a PDKEF_DOCS_PREVIEW=1 build (the draft fixture); a build without
// one skips rather than fails, so the ordinary CI build is unaffected.
test.use({ serviceWorkers: 'block' });

const PAGE = '/he/merge/';
// LOC-09: the app bar's brand/back link points at the *current locale's* home
// (`documentationHomePath(locale)` in AppBar.astro), not the English root - so
// on a /he/ page it is "/he/", and a locator hardcoding 'a[href="/"]' matches
// nothing here. Derived from PAGE rather than written out, so moving this spec
// to another locale's page cannot leave a stale literal behind.
const LOCALE_HOME = `/${PAGE.split('/')[1]}/`;

test.beforeEach(async ({ page }) => {
  const response = await page.goto(PAGE);
  test.skip(
    !response || response.status() === 404,
    `${PAGE} is not built: publish a Hebrew tool edition or build with PDKEF_DOCS_PREVIEW=1`,
  );
});

test('the app bar, hero and file list mirror under dir="rtl"', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveAttribute('lang', 'he');

  // App bar: brand pill at the inline start (right), on-device badge pushed
  // to the inline end via ms-auto - the mirror of the English layout.
  const brand = page.locator('[data-home-bar], header, .sticky').first().locator(`a[href="${LOCALE_HOME}"]`).first();
  await expect(brand, 'the brand link should point at this locale\'s own home, not the English root').toHaveCount(1);
  const badge = page.locator('[data-on-device]');
  const brandBox = await brand.boundingBox();
  const badgeBox = await badge.boundingBox();
  expect(brandBox.x, 'brand pill should sit to the right of the on-device badge in RTL').toBeGreaterThan(badgeBox.x);

  // Hero: the h1 is start-aligned, which in RTL means its right edge sits
  // right of the icon tile's left edge, not the other way round.
  const h1 = page.locator('h1');
  const h1Box = await h1.boundingBox();
  const page_width = await page.evaluate(() => document.documentElement.clientWidth);
  expect(h1Box.x + h1Box.width, 'h1 should hug the right side of the page in RTL').toBeGreaterThan(page_width / 2);

  // Footer switcher: a <details> menu showing the current edition, listing
  // the other published one as a real anchor once opened.
  const switcher = page.locator('footer details[data-lang-menu]');
  await expect(switcher).toBeVisible();
  await expect(switcher.locator('summary')).toContainText('עברית');
  await switcher.locator('summary').click();
  await expect(switcher.locator('[aria-current="page"]')).toContainText('עברית');
  await expect(switcher.locator('a[href="/merge/"]')).toContainText('English');
});

test('a loaded file lists its row mirrored: handle at the inline start, remove at the inline end', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  // Wait for the client:load island to finish hydrating before touching the file
  // input. The <input type=file> accepts files even unhydrated, but its Preact
  // onChange only attaches after hydration - an early setInputFiles is silently
  // dropped and the row never appears, which is how this spec flaked in CI.
  await waitForIsland(page);
  await page.setInputFiles('input[type=file]', {
    name: 'sample.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>'),
  });
  // Direction A (2026-09-13): the file rows live in the rail
  // (MergeRail.module.css's .file-row); the phone chip row carries the same
  // data-id but is display:none at this width, so the rail row is named.
  const row = page.locator('li[class*="file-row"][data-id]').first();
  await expect(row).toBeVisible();

  // A one-file list has nothing to reorder, so its drag handle is correctly
  // absent. The Download element still asks for one more in Hebrew.
  await expect(row.locator('[role="button"]')).toHaveCount(0);
  await expect(page.locator('[data-state="one-file"]')).toContainText('הוסיפו עוד קובץ אחד כדי לאחד');
  await page.setInputFiles('input[type=file]', {
    name: 'second.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>'),
  });
  await expect(page.locator('li[class*="file-row"][data-id]')).toHaveCount(2);
  const handle = await row.locator('[role="button"]').boundingBox();
  const remove = await row.locator('button').last().boundingBox();
  if (!handle || !remove) throw new Error('RTL file row controls are unavailable');
  expect(handle.x, 'drag handle should be right of the remove button in RTL').toBeGreaterThan(remove.x);

  // Sort is now a styled listbox trigger rather than a native select.
  await expect(page.locator('[class*="sort-trigger"]').first()).toHaveAttribute('aria-label', /^מיון:/);
});

test('a localized page raises no CSP violation', async ({ page }) => {
  await page.addInitScript(() => {
    window.__cspViolations = [];
    document.addEventListener('securitypolicyviolation', (event) => {
      window.__cspViolations.push(`${event.violatedDirective}: ${event.blockedURI}`);
    });
  });
  await ownAppTime(page);
  await page.goto(PAGE);
  await waitForIsland(page);
  // None may be raised, so read once, after the app's deferred work has run.
  await passAppTime(page, 5000);
  expect(await page.evaluate(() => window.__cspViolations)).toEqual([]);
});
