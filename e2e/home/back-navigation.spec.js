import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';

// The one place the back/forward cache is exercised. Everything else in this
// suite comes back to the home page with a fresh `page.goto('/')`, which
// re-parses the document and so cannot see this class of bug at all: the
// launcher froze on the way out with its busy flag set, and a Back brought
// that flag back with it, leaving every recent tile, the picker and the drop
// target disabled and the picker reading "Opening..." for good (reported
// 2026-09-22 on iOS). See `.claude/rules/tools-and-shell.md` and
// `src/lib/hooks/useNavigatingAway.ts`.
//
// Three settings make it reproducible, and it reproduces with none of them
// missing. Each one on its own turns this spec green against the bug, so keep
// all three together or delete the file:
//
// - `channel: 'chromium'`. A headless `chromium` runs Playwright's
//   chrome-headless-shell, which has no back/forward cache at all, so the
//   restore never happens and every assertion below passes for the wrong
//   reason. The channel is the full browser in new headless mode. CI's
//   `playwright install chromium` fetches both builds, so this needs no extra
//   install step.
// - `ignoreDefaultArgs`. Playwright launches Chromium with
//   `--disable-back-forward-cache` among its default switches, and an
//   `--enable-features=BackForwardCache` arg does not override it. A first
//   attempt at this guard was abandoned as "Chromium cannot restore from the
//   bfcache", on a measurement that had only proved that switch was still on.
// - `serviceWorkers: 'block'`. One run in several had the worker take control
//   mid-load and evict the restored page, the same reason
//   `recent-tile-restores-work.spec.js` blocks them.
//
// Measured with all three: green 5 runs out of 5 on the fix, red 5 out of 5
// with the hook's listener removed. The engine in the report is WebKit, and
// this suite's `webkit` project is an allowlist (`playwright.config.js`) that
// this file is deliberately not on: WebKit's own page cache under Playwright
// has not been measured here, and an unverified guard on a second engine is
// not a guard.
test.use({
  serviceWorkers: 'block',
  channel: 'chromium',
  launchOptions: { ignoreDefaultArgs: ['--disable-back-forward-cache'] },
});

const RECENTS_KEY = 'pdf-toolkit:workspace:recent-files';
const SIGN_POINTER_KEY = 'pdf-toolkit:workspace:current:sign';

test('a Back to the launcher can still open the next document', async ({ page }) => {
  // Index rows alone: these tiles only have to render and navigate, so no
  // entry bytes are seeded. Sign still follows its pointer on arrival, finds
  // nothing stored and drops it, so the pointer is read as the Sign document
  // starts, before any of its code runs. Read after the load instead, it lost
  // that race now and then and came back null.
  await page.addInitScript(([recentsKey, rows, pointerKey]) => {
    localStorage.setItem(recentsKey, JSON.stringify(rows));
    window.__arrivedWith = localStorage.getItem(pointerKey);
  }, [RECENTS_KEY, [
    { id: 'sha256:entry-a', tool: 'sign', fileName: 'entry-a.pdf', savedAt: Date.now() - 60_000 },
    { id: 'sha256:entry-b', tool: 'sign', fileName: 'entry-b.pdf', savedAt: Date.now() },
  ], SIGN_POINTER_KEY]);
  await page.goto('/');

  // Survives a restore and nothing else, so it separates "the fix works" from
  // "this run never restored the page" - the way this guard silently stopped
  // guarding once already.
  await page.evaluate(() => { window.__restoreProbe = 'launcher'; });
  await page.getByRole('button', { name: /Open recent file, entry-a\.pdf/ }).click();
  await page.waitForURL('**/sign/');

  // `load` does not fire again on a restore, so the default wait never settles.
  await page.goBack({ waitUntil: 'commit' });
  await expect.poll(() => page.evaluate(() => window.__restoreProbe)).toBe('launcher');

  const picker = page.locator('[data-home-picker]').first();
  await expect(picker).not.toContainText('Opening');
  await page.getByRole('button', { name: /Open recent file, entry-b\.pdf/ }).click();
  await page.waitForURL('**/sign/');
  await expect.poll(() => page.evaluate(() => window.__arrivedWith)).toBe('sha256:entry-b');
});

// SITE-42: the waiting state is attributes on the page and a state
// in the island, and a bfcache restore brings both back as they were left. The
// launcher has to come back at rest, not still waiting for a tool.
test('a Back from a tool picked in the toolbar finds the launcher at rest', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => { window.__restoreProbe = 'picked'; });
  await page.locator('.home-hero [data-home-picker]').waitFor();
  await page.locator('.home-hero input[type="file"]').setInputFiles({
    name: 'sample.pdf',
    mimeType: 'application/pdf',
    buffer: readFileSync('public/images/redaction-guide/sample.pdf'),
  });
  await expect(page.locator('.home-hero')).toHaveAttribute('data-picking', '');
  await page.locator('.home-dock a[data-tool="split"][data-fits]').click();
  await page.waitForURL('**/split/');

  await page.goBack({ waitUntil: 'commit' });
  await expect.poll(() => page.evaluate(() => window.__restoreProbe)).toBe('picked');

  const tile = page.locator('.home-hero [data-home-picker]');
  await expect(page.locator('.home-hero')).not.toHaveAttribute('data-picking');
  await expect(tile).not.toHaveAttribute('data-picking');
  await expect(page.locator('.home-dock a[data-fits]')).toHaveCount(0);
  await expect(tile).toBeEnabled();
  await expect(tile).toContainText('Choose files');
});

// PDK-219: a first visit is restored in the no-files layout, and `pageshow` then finds a file. The
// hint and the tiles have to change before the first frame drawn after the restore, or it jumps.
test('a Back to a first visit that now has a file draws the files layout from the first frame', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#home-files li button')).toBeVisible();
  await page.evaluate(() => {
    window.__restoreProbe = 'first-visit';
    window.__framesDone = new Promise((resolve) => {
      window.addEventListener('pageshow', () => {
        const frames = [];
        const record = () => {
          const { x, y, width, height } = document.querySelector('#home-files [data-home-picker]').getBoundingClientRect();
          const practice = document.querySelector('#home-files img[src*="practice-letter"]');
          frames.push({
            picker: { x, y, width, height },
            practiceShown: practice?.checkVisibility({ visibilityProperty: true }) ?? false,
            hint: document.documentElement.getAttribute('data-saved-files'),
          });
          if (frames.length < 20) requestAnimationFrame(record); else resolve(frames);
        };
        requestAnimationFrame(record);
      }, { once: true });
    });
  });

  await page.goto('/sign/');
  await page.evaluate((key) => {
    localStorage.setItem(key, JSON.stringify([{ id: 'sha256:later', tool: 'sign', fileName: 'later.pdf', savedAt: Date.now() }]));
  }, RECENTS_KEY);
  await page.goBack({ waitUntil: 'commit' });
  await expect.poll(() => page.evaluate(() => window.__restoreProbe)).toBe('first-visit');

  const frames = await page.evaluate(() => window.__framesDone);
  expect(frames.filter((frame) => frame.practiceShown)).toEqual([]);
  expect(frames.map((frame) => frame.hint)).toEqual(frames.map(() => '1'));
  for (const frame of frames) expect(frame.picker).toEqual(frames[0].picker);
});
