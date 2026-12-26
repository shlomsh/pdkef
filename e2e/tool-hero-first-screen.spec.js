import { devices, test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { waitForIsland } from './support/tool.js';
import { startHeldPage, waitWhileHeld, paintOpportunities } from './support/heldPage.js';
import { ownAppTime, passAppTime } from './support/appTime.js';

// HERO guard (docs/tool-hero-show-the-verb.md, "Guards"): on the ten tools (the eight page-grid tools,
// and Sign and Redact since HERO-05) the whole
// first screen fits the viewport at desktop sizes (h1, the sheet, Choose files), How it works sits
// below the fold, nothing overflows sideways and the verb animation shifts nothing. A file dropped
// on the hero's text column loads, a drag over the page lights the stage, and reduced motion stops
// the verb. jsdom has no layout, viewport, animation clock, layout-shift entries or media emulation,
// so none of this can be proved there.
//
// Per-test scheduling (QUAL-23): at 135s on CI this file was the floor of its e2e shard, because
// files are sharded whole. Every test opens its own page and nothing here is module state, so
// Playwright may spread them across workers and shards.
test.describe.configure({ mode: 'parallel' });

const ROUTES = ['/merge/', '/split/', '/compress/', '/compress-image/', '/pdf-to-image/', '/image-to-pdf/', '/scan-to-pdf/', '/highlight-pdf/', '/unlock/', '/organize-pdf/', '/sign/', '/redact/'];
// Compress joined the other tools' sheet on 2026-10-15: its quality choices moved to after a file is
// picked, so the side-by-side compact column they needed is gone.
const ALL_SIZES = new Set(['/merge/', '/image-to-pdf/', '/split/', '/sign/', '/compress/', '/compress-image/']);
const SIZES = [
  { width: 1280, height: 680, howTopMin: 680 },
  { width: 1440, height: 820, howTopMin: 820 },
  // Tall enough that How it works may start inside the first screen: only that it is on the page.
  { width: 1920, height: 1040, howTopMin: 0 },
];

const HYDRATED = 'astro-island:not([ssr]) [data-empty-state]';
const PICKER = '[data-empty-state] label:has(input[type="file"])';
// The one on show: Scan's Start scanning leads the sheet in the page and is hidden on a fine pointer.
const picker = (page) => page.locator(PICKER).filter({ visible: true }).first();
const PDF = readFileSync(new URL('../src/lib/__fixtures__/num-1.pdf', import.meta.url));
const JPG = readFileSync(new URL('../src/lib/__fixtures__/photo-1.jpg', import.meta.url));

async function open(page, route) {
  await page.addInitScript(() => {
    try { localStorage.clear(); } catch { /* private mode */ }
    window.__cls = 0;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) if (!e.hadRecentInput) window.__cls += e.value;
    }).observe({ type: 'layout-shift', buffered: true });
  });
  await page.goto(route);
  await expect(page.locator(HYDRATED), route).toBeVisible();
}

// Fully inside the viewport (a rect, not a text width).
async function expectInViewport(page, locator, label) {
  const box = await locator.boundingBox();
  const vp = page.viewportSize();
  expect(box, label).not.toBeNull();
  expect(box.x, `${label} left`).toBeGreaterThanOrEqual(0);
  expect(box.y, `${label} top`).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, `${label} right`).toBeLessThanOrEqual(vp.width);
  expect(box.y + box.height, `${label} bottom`).toBeLessThanOrEqual(vp.height);
}

test.describe('first screen', () => {
  for (const route of ROUTES) {
    const sizes = ALL_SIZES.has(route) ? SIZES : [SIZES[1]];
    for (const size of sizes) {
      test(`${route} at ${size.width}x${size.height}`, async ({ page }) => {
        await page.setViewportSize({ width: size.width, height: size.height });
        await ownAppTime(page);
        await open(page, route);
        await expectInViewport(page, page.locator('h1').first(), 'h1');
        await expectInViewport(page, page.locator('[data-empty-state]').first(), 'sheet');
        await expectInViewport(page, picker(page), 'Choose files');
        const top = await page.locator('#how-it-works').evaluate((el) => el.getBoundingClientRect().top);
        expect(top, 'How it works starts at or below the fold').toBeGreaterThanOrEqual(size.howTopMin);
        // The hero sits high and centred in the first screen whatever the tool column does.
        const geo = await page.evaluate(() => {
          const hero = document.querySelector('.tool-hero').getBoundingClientRect();
          const stage = document.querySelector('.tool-stage').getBoundingClientRect();
          const main = document.querySelector('.tool-stage main').getBoundingClientRect();
          return { heroTop: hero.top, heroMid: hero.top + hero.height / 2, stageTop: stage.top, stageBottom: stage.bottom, mainBottom: main.bottom, h: innerHeight };
        });
        expect(geo.heroTop / geo.h, 'hero top as a share of the viewport').toBeLessThanOrEqual(0.45);
        expect(Math.abs(geo.heroMid - (geo.stageTop + Math.min(geo.h, geo.stageBottom)) / 2), 'hero centred in the first screen').toBeLessThanOrEqual(48);
        expect(geo.mainBottom, 'tool column ends within the first screen').toBeLessThanOrEqual(geo.h);
        // No shift may happen, so read once, after the app's timers have run and the verb has finished.
        await passAppTime(page, 2500);
        expect(await page.evaluate(() => window.__cls), 'layout shift while the verb plays').toBeLessThan(0.001);
        // Vertical balance: the sheet's content sits centred in the sheet.
        const bal = await page.evaluate(() => {
          const R = (e) => e.getBoundingClientRect();
          const sheet = document.querySelector('[data-empty-state]');
          const s = R(sheet);
          // The verb's band has no box at these widths (display: contents), so the verb counts as the sheet's child.
          const shown = [...sheet.children].flatMap((k) => (getComputedStyle(k).display === 'contents' ? [...k.children] : [k])).filter((k) => getComputedStyle(k).display !== 'none' && R(k).height > 0);
          const span = (els) => ({ top: Math.min(...els.map((k) => R(k).top)), bottom: Math.max(...els.map((k) => R(k).bottom)) });
          const all = span(shown);
          return { gapAbove: all.top - s.top, gapBelow: s.bottom - all.bottom };
        });
        expect(Math.abs(bal.gapAbove - bal.gapBelow), `sheet gap above ${bal.gapAbove} vs below ${bal.gapBelow}`).toBeLessThanOrEqual(6);
        // After the verb's last frame: Split's decks only reach their widest once they have parted.
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, 'no horizontal overflow').toBeLessThanOrEqual(0);
      });
    }
  }
});

// The sheet (<main> is top-aligned so late content shifts nothing) is centred in the first screen by
// a static margin, so its centre sits with the hero's, not high above it on a tall screen.
for (const route of ROUTES) {
  for (const size of SIZES) {
    test(`${route} sheet is centred with the hero at ${size.width}x${size.height}`, async ({ page }) => {
      await page.setViewportSize({ width: size.width, height: size.height });
      await open(page, route);
      const mids = await page.evaluate(() => {
        const mid = (el) => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; };
        return { hero: mid(document.querySelector('.tool-hero')), sheet: mid(document.querySelector('.tool-stage [data-empty-state]')) };
      });
      expect(Math.abs(mids.sheet - mids.hero), `sheet centre ${mids.sheet} vs hero centre ${mids.hero}`).toBeLessThanOrEqual(48);
    });
  }
}

test('a file dropped on the hero text column loads in the tool', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 820 });
  await open(page, '/merge/');
  const dt = await page.evaluateHandle((bytes) => {
    const d = new DataTransfer();
    d.items.add(new File([new Uint8Array(bytes)], 'num-1.pdf', { type: 'application/pdf' }));
    return d;
  }, [...PDF]);
  const sub = page.locator('[data-hero-sub]').first();
  await sub.dispatchEvent('dragenter', { dataTransfer: dt });
  await expect(page.locator('[data-dragging]').first()).toBeVisible();
  await sub.dispatchEvent('drop', { dataTransfer: dt });
  await expect(page.locator('[data-tool-loaded]').first()).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-dragging]')).toHaveCount(0);
  // A loaded tool leaves the two-column first screen for its own layout.
  expect(await page.locator('.tool-stage').first().evaluate((el) => getComputedStyle(el).display), 'loaded stage').not.toBe('grid');
});

for (const route of ['/merge/', '/unlock/']) {
  test(`reduced motion leaves ${route} verb still`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1440, height: 820 });
    await ownAppTime(page);
    await open(page, route);
    await expect(page.locator('[data-empty-state] div[aria-hidden="true"]').first()).toBeVisible();
    // Nothing may move, so fire the app's timers and read at once; not passAppTime, which waits animations out.
    await page.clock.runFor(500);
    const running = await page.evaluate(() => {
      const root = document.querySelector('[data-empty-state]');
      return document.getAnimations().filter((a) => {
        const t = a.effect && a.effect.target;
        return t && root.contains(t) && a.playState === 'running';
      }).length;
    });
    expect(running, 'running animations in the sheet').toBe(0);
  });
}

test('dragging over the page lights the stage', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 820 });
  await open(page, '/image-to-pdf/');
  const dt = await page.evaluateHandle(() => {
    const d = new DataTransfer();
    d.items.add(new File([new Uint8Array([1])], 'a.png', { type: 'image/png' }));
    return d;
  });
  const shadow = () => page.locator('.tool-stage').first().evaluate((el) => getComputedStyle(el).boxShadow);
  // The tool listens a frame after it hydrates, so the drag comes again until it is heard. The leave below ends them all.
  await expect.poll(async () => {
    await page.locator('h1').first().dispatchEvent('dragenter', { dataTransfer: dt });
    return shadow();
  }).toContain('inset');
  await page.locator('h1').first().dispatchEvent('dragleave', { dataTransfer: dt });
  await expect.poll(shadow).not.toContain('inset');
});

// The measured cause of a 0.24 CLS in parallel runs (the stage flashed through its stacked layout
// before the empty state was parsed): the desktop grid keys on "nothing is loaded", never on the
// empty state's own element, so it holds while that element is absent (streaming parse) or is
// BasePdfTool's checking-draft placeholder (aria-busy, no data-empty-state).
for (const route of ['/merge/', '/split/', '/sign/', '/redact/']) {
  test(`${route} keeps the desktop grid while the empty state is missing or swapped for the placeholder`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 820 });
    await open(page, route);
    const probe = await page.evaluate(() => {
      const stage = document.querySelector('.tool-stage');
      const main = stage.querySelector('main');
      const hero = stage.querySelector('.tool-hero');
      const read = () => {
        const r = hero.getBoundingClientRect();
        return { display: getComputedStyle(stage).display, x: Math.round(r.x), width: Math.round(r.width) };
      };
      const before = read();
      const kids = [...main.childNodes];
      kids.forEach((n) => n.remove());
      const empty = read();
      kids.forEach((n) => main.append(n));
      const sheet = main.querySelector('[data-empty-state]');
      sheet.removeAttribute('data-empty-state');
      sheet.setAttribute('aria-busy', 'true');
      const placeholder = read();
      sheet.removeAttribute('aria-busy');
      sheet.setAttribute('data-empty-state', '');
      return { before, empty, placeholder };
    });
    expect(probe.before.display).toBe('grid');
    expect(probe.empty, 'main emptied').toEqual(probe.before);
    expect(probe.placeholder, 'sheet swapped for the placeholder').toEqual(probe.before);
  });
}

// Below 1024px the page stays stacked (the grid is 1024px and up): the verb stays small,
// Choose files is on the first screen and nothing overflows sideways, checked after the verb's
// last frame (Split's decks are widest once parted; at 390px they once scrolled the page 32px).
for (const [route, width, height, stageIsGrid] of [['/merge/', 900, 800, false], ['/compress/', 900, 800, false], ['/split/', 900, 800, false], ['/split/', 390, 844, false], ['/he/split/', 390, 844, true]]) {
  test(`${route} stacks at ${width}x${height} with a short verb and Choose files in view`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, route);
    // On a phone an edition without a practice offer has a grid too, its first screen's: one column, no desktop hero.
    await expect.poll(() => page.locator('.tool-stage').first().evaluate((el) => getComputedStyle(el).display === 'grid'), { message: 'stage is a grid' }).toBe(stageIsGrid);
    const verb = await page.locator('[data-empty-state] div[aria-hidden="true"]').first().boundingBox();
    expect(verb.height, 'verb box height').toBeLessThanOrEqual(340);
    await expectInViewport(page, picker(page), 'Choose files');
    // The verb has played to its last frame before overflow is read.
    await page.waitForFunction(() => {
      const anims = document.querySelector('[data-empty-state] div[aria-hidden="true"]')?.getAnimations({ subtree: true }) ?? [];
      return anims.length > 0 && anims.every((a) => a.playState === 'finished');
    });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, 'no horizontal overflow').toBeLessThanOrEqual(0);
  });
}

// HERO-05: Sign and Redact carry the desktop first screen's markup at every width (the static HTML is
// one document), so below 1024px each of its rules must be off: the stage stays a stack, the hero is
// the row it always was (name and rest read as one inline line), the airplane line sits below the
// card as on every other tool (HERO-08, SNG-24; the quiet first screen leaves it out), and the How it works link is hidden.
// The English editors have the quiet phone first screen (below), so the Hebrew Sign stands for the phone row here.
for (const [route, sizes] of [['/he/sign/', [[390, 844]]], ['/sign/', [[768, 1024], [1023, 768]]], ['/redact/', [[768, 1024], [1023, 768]]]]) {
  for (const [width, height] of sizes) {
    test(`${route} below the desktop first screen is unchanged at ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await open(page, route);
      const probe = await page.evaluate(() => {
        const stage = document.querySelector('.tool-stage');
        const hero = document.querySelector('.tool-hero');
        const note = document.querySelector('[data-airplane-note]');
        const main = stage.querySelector('main');
        const R = (e) => e.getBoundingClientRect();
        const following = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
        return {
          display: getComputedStyle(stage).display,
          stacked: hero.hasAttribute('data-hero-stacked'),
          name: getComputedStyle(hero.querySelector('[data-hero-name]')).display,
          rest: getComputedStyle(hero.querySelector('[data-hero-rest]')).display,
          note: !!note,
          domOrder: following(hero, main) && (!note || following(main, note)),
          visualOrder: R(hero).bottom <= R(main).top + 0.5 && (!note || R(main).bottom <= R(note).top + 0.5),
          how: getComputedStyle(document.querySelector('[data-how-link]')).display,
        };
      });
      expect(probe.display, 'stage').not.toBe('grid');
      expect(probe.stacked, 'data-hero-stacked stays off').toBe(false);
      expect(probe.name, 'name span').toBe('inline');
      expect(probe.rest, 'rest span').toBe('inline');
      expect(probe.note, 'the airplane line under the card').toBe(route === '/he/sign/');
      expect(probe.domOrder, 'DOM order hero, card, note').toBe(true);
      expect(probe.visualOrder, 'visual order hero, card, note').toBe(true);
      expect(probe.how, 'How it works link').toBe('none');
    });
  }
}

// PDK-271: on a phone the whole offer is one screen: the name, the demo where there is one, one line, the picture, and
// the two ways in, and nothing else. The picture takes what the words leave, so a wider font makes it shorter, never the words.
for (const route of ['/redact/', '/sign/', '/highlight-pdf/', '/merge/', '/add-page-numbers-to-pdf/', '/scan-to-pdf/']) {
  test(`${route} on a phone shows the name, the picture and both ways in on one screen`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, userAgent: devices['iPhone 14'].userAgent, isMobile: true, hasTouch: true, viewport: { width: 390, height: 664 } });
    const page = await context.newPage();
    await open(page, route);
    await expectInViewport(page, page.locator('h1'), 'h1');
    if (route === '/redact/') await expectInViewport(page, page.getByRole('button', { name: 'Watch demo' }), 'Watch demo');
    // The h1's second half is chosen for search, and Google reads the phone page: in sight, on a line of its own.
    const rest = page.locator('[data-hero-rest]');
    await expectInViewport(page, rest, 'the rest of the h1');
    expect((await rest.boundingBox()).height, 'readable, not a hidden pixel').toBeGreaterThan(16);
    await expectInViewport(page, page.locator('[data-band] > :first-child'), 'picture');
    await expectInViewport(page, picker(page), 'Choose file');
    await expectInViewport(page, page.locator('[data-practice-open]'), 'Try it');
    for (const quiet of ['[data-hero-sub]', '[data-sheet-heading]', '[data-how-link]']) await expect(page.locator(quiet)).toBeHidden();
    await expect(page.locator('[data-airplane-note], [data-privacy-line], [data-cloud-drive-hint]')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'no horizontal overflow').toBeLessThanOrEqual(0);
    await context.close();
  });
}

// Scan leads with the camera; choosing photos is the quiet way in, under both buttons.
test('/scan-to-pdf/ on a phone stands its three ways in one under the other, the camera first', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, isMobile: true, hasTouch: true, viewport: { width: 390, height: 664 } });
  const page = await context.newPage();
  await open(page, '/scan-to-pdf/');
  const ways = [page.getByText('Start scanning', { exact: true }), page.locator('[data-practice-open]'), page.getByText('Choose photos or a PDF', { exact: true })];
  const boxes = await Promise.all(ways.map((way) => way.boundingBox()));
  expect(boxes[0].y + boxes[0].height).toBeLessThanOrEqual(boxes[1].y);
  expect(boxes[1].y + boxes[1].height).toBeLessThanOrEqual(boxes[2].y);
  await context.close();
});

// Redact's own (redact-practice-letter.spec.js) also holds the failed fetch.
for (const [route, words, name] of [['/sign/', 'Try it on this form', 'PDkef practice form'], ['/highlight-pdf/', 'Try it on this paper', 'PDkef practice paper']]) {
  test(`one press on ${route} opens the practice document in the tool`, async ({ page }) => {
    await open(page, route);
    await page.getByRole('button', { name: words }).click();
    await expect(page.locator('[data-tool-shell]')).toContainText(name);
    await expect(page.locator('[data-page-overlay], [class*="page-overlay"]').first()).toBeVisible({ timeout: 20_000 });
  });
}

// The other tools open what they are offered too, each in its own workspace.
for (const [route, words] of [['/merge/', 'Try it on these files'], ['/split/', 'Try it on these pages'], ['/rotate-pdf/', 'Try it on these pages'], ['/compress/', 'Try it on this PDF'],
  ['/compress-image/', 'Try it on this picture'], ['/pdf-to-image/', 'Try it on these pages'], ['/image-to-pdf/', 'Try it on these pictures'], ['/scan-to-pdf/', 'Try it on this page'], ['/unlock/', 'Try it on this letter']]) {
  test(`one press on ${route} opens what it offers`, async ({ page }) => {
    await open(page, route);
    await page.getByRole('button', { name: words }).click();
    await expect(page.locator('[data-tool-shell], [data-tool-loaded]').first()).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-empty-state]')).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
}

for (const { width, height } of SIZES) {
  test(`/redact/ keeps the demo and How it works on the first screen at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, '/redact/');
    await expectInViewport(page, page.locator('[data-video-offer="start"]'), 'Watch the demo');
    await expectInViewport(page, page.locator('[data-how-link]'), 'How it works');
  });
}

// PDK-271: the line about dropping stands where the buttons were, so nothing in the sheet may move while it does.
test('a file over /redact/ says where to let go, and the sheet keeps its shape', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 820 });
  await open(page, '/redact/');
  const rects = () => page.evaluate(() => ['[data-empty-state]', '[data-letter-picture]', '[data-pick-row]'].map((part) => {
    const r = document.querySelector(part).getBoundingClientRect();
    return [r.x, r.y, r.width, r.height];
  }));
  const before = await rects();
  const dt = await page.evaluateHandle(() => {
    const d = new DataTransfer();
    d.items.add(new File([new Uint8Array([1])], 'a.pdf', { type: 'application/pdf' }));
    return d;
  });
  const note = page.getByText('Anywhere on the page works.');
  await expect(note).toBeHidden();
  // The tool listens a frame after it hydrates, so the drag comes again until it is heard.
  await expect(async () => {
    await page.locator('h1').first().dispatchEvent('dragenter', { dataTransfer: dt });
    await expect(note).toBeVisible({ timeout: 250 });
  }).toPass();
  await expect(page.locator('[data-pick-row]')).toHaveCSS('opacity', '0');
  expect(await rects()).toEqual(before);
  // A narrow window has no line, so its buttons stay.
  await page.setViewportSize({ width: 600, height: 820 });
  await expect(note).toBeHidden();
  await expect(page.locator('[data-pick-row]')).toHaveCSS('opacity', '1');
});

test('/merge/ on a landscape phone keeps Choose files within two screens', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await open(page, '/merge/');
  const top = await picker(page).evaluate((el) => el.getBoundingClientRect().top);
  const h = await page.evaluate(() => innerHeight);
  expect(top, 'Choose files top').toBeLessThan(2 * h);
});

const RUNNING_IN_SHEET = () => {
  const root = document.querySelector('[data-empty-state]');
  return document.getAnimations().filter((a) => {
    const t = a.effect && a.effect.target;
    return t && root.contains(t) && a.playState === 'running';
  }).length;
};

test('the verb plays without reduced motion (positive control)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 820 });
  await open(page, '/merge/');
  await expect.poll(() => page.evaluate(RUNNING_IN_SHEET), { message: 'running animations in the sheet' }).toBeGreaterThan(0);
});

test('reduced motion shows the last frame of the Merge verb', async ({ page, browser }) => {
  const PIECE = '[data-empty-state] div[aria-hidden="true"] > i';
  const translateOf = (p) => p.locator(PIECE).first().evaluate((el) => getComputedStyle(el).translate);
  await page.setViewportSize({ width: 1440, height: 820 });
  await open(page, '/merge/');
  await expect.poll(() => page.evaluate(RUNNING_IN_SHEET), { timeout: 8000 }).toBe(0);
  const finalFrame = await translateOf(page);
  expect(finalFrame, 'final translate is a real value').not.toBe('none');

  const still = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1440, height: 820 } });
  const rpage = await still.newPage();
  await open(rpage, '/merge/');
  expect(await rpage.evaluate(RUNNING_IN_SHEET), 'running animations').toBe(0);
  expect(await translateOf(rpage), 'first piece sits at its final position').toBe(finalFrame);
  await still.close();
});

// A restored Merge workspace replaces the empty state with a document-sized one; the hero above it
// must not move or resize on the way, and nothing may shift.
test.describe('Merge restore', () => {
  test.use({ serviceWorkers: 'block' });
  test('keeps the hero the same height from first paint to the restored workspace', async ({ page, context }) => {
    await page.setViewportSize({ width: 1440, height: 820 });
    await page.goto('/merge/');
    await waitForIsland(page);
    await page.locator('input[type="file"]').setInputFiles(['num-1.pdf', 'num-2.pdf'].map((name) => ({
      name, mimeType: 'application/pdf', buffer: readFileSync(new URL(`../src/lib/__fixtures__/${name}`, import.meta.url)),
    })));
    await expect(page.locator('ul[class*="grid"] > li[data-key]').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('[class*="draft-status-row"]', { hasText: 'Draft saved' })).toBeVisible({ timeout: 15_000 });
    await page.close();

    const restored = await context.newPage();
    await restored.setViewportSize({ width: 1440, height: 820 });
    await ownAppTime(restored);
    await restored.addInitScript(() => {
      window.__cls = 0;
      window.__heroHeights = [];
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) if (!e.hadRecentInput) window.__cls += e.value;
      }).observe({ type: 'layout-shift', buffered: true });
      // Only what was painted: before the first paint a layout read can run ahead of the page's
      // stylesheets (a linked sheet, MEM-27), and nobody sees that frame.
      // Observed, not read back: a page whose clock the test owns lists no paint entries.
      let painted = false;
      new PerformanceObserver(() => { painted = true; }).observe({ type: 'paint', buffered: true });
      const sample = () => {
        if (!painted) return;
        const hero = document.querySelector('.tool-hero');
        if (hero) {
          const h = Math.round(hero.getBoundingClientRect().height * 2) / 2;
          if (window.__heroHeights[window.__heroHeights.length - 1] !== h) window.__heroHeights.push(h);
        }
      };
      new MutationObserver(sample).observe(document, { childList: true, subtree: true, attributes: true });
      const loop = () => { sample(); window.__realFrame(loop); };
      window.__realFrame(loop);
    });
    await restored.goto('/merge/');
    await expect(restored.locator('ul[class*="grid"] > li[data-key]').first()).toBeVisible({ timeout: 15_000 });
    // No shift may happen, so read once, after the restore is over and the app's timers have run.
    await expect(restored.locator('[data-merge-workspace-ready]')).toBeVisible();
    await expect(restored.locator('[data-tool-followups]')).toBeVisible();
    await passAppTime(restored, 1500);
    const { cls, heights } = await restored.evaluate(() => ({ cls: window.__cls, heights: window.__heroHeights }));
    expect(heights.length, 'hero was sampled').toBeGreaterThan(0);
    expect(heights, 'hero height over the restore').toHaveLength(1);
    expect(cls, 'layout shift over the restore').toBeLessThan(0.01);
  });
});

// A hand-off (the home launcher, Merge to Compress, Redact to Unlock) is read from IndexedDB, which
// the pre-paint script cannot see. saveHandoff therefore also leaves a sessionStorage key
// (src/lib/handoff/handoffPending.ts) that sets html[data-handoff-pending] before first paint, and the page
// holds the loaded layout from the start. Measured before the marker: a file landed 100-300ms after
// the empty two-column first screen had painted, CLS 0.32 at 1440x820.
const SAMPLE_HERO = () => {
  window.__cls = 0;
  window.__heroHeights = [];
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) if (!e.hadRecentInput) window.__cls += e.value;
  }).observe({ type: 'layout-shift', buffered: true });
  // Only what was painted: before the first paint a layout read can run ahead of the page's
  // stylesheets (a linked sheet, MEM-27), and nobody sees that frame.
  // Observed, not read back: a page whose clock the test owns lists no paint entries.
  let painted = false;
  new PerformanceObserver(() => { painted = true; }).observe({ type: 'paint', buffered: true });
  const sample = () => {
    if (!painted) return;
    const hero = document.querySelector('.tool-hero');
    if (hero) {
      const h = Math.round(hero.getBoundingClientRect().height * 2) / 2;
      if (window.__heroHeights[window.__heroHeights.length - 1] !== h) window.__heroHeights.push(h);
    }
  };
  new MutationObserver(sample).observe(document, { childList: true, subtree: true, attributes: true });
  const loop = () => { sample(); window.__realFrame(loop); };
  window.__realFrame(loop);
};

test.describe('hand-off arrival', () => {
  test.use({ serviceWorkers: 'block' });

  for (const tool of ['split', 'compress', 'compress-image']) test(`the home launcher to ${tool} lands loaded with one hero height and no layout shift`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 820 });
    await ownAppTime(page);
    await page.addInitScript(SAMPLE_HERO);
    await page.goto('/');
    await page.locator('[data-home-picker]').first().waitFor();
    const fits = page.locator(`.home-dock a[data-tool="${tool}"][data-fits]`);
    // The drop listener is registered a paint after the picker renders: drop until the dock lights Split.
    await expect(async () => {
      const dt = await page.evaluateHandle(({ bytes, name, type }) => {
        const d = new DataTransfer();
        d.items.add(new File([new Uint8Array(bytes)], name, { type }));
        return d;
      }, tool === 'compress-image'
        ? { bytes: [...JPG], name: 'photo-1.jpg', type: 'image/jpeg' }
        : { bytes: [...PDF], name: 'num-1.pdf', type: 'application/pdf' });
      await page.locator('[data-working-area]').first().dispatchEvent('drop', { dataTransfer: dt });
      await expect(fits).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 15_000 });
    // Capture the pre-paint decision on the destination page: the marker must be on html before any
    // file shows (a key under the wrong slug leaves it unset and the layout shifts on arrival).
    await page.addInitScript(() => {
      if (location.pathname === '/') return;
      window.__pendingSeen = false;
      new MutationObserver(() => {
        if (document.documentElement.hasAttribute('data-handoff-pending')) window.__pendingSeen = true;
      }).observe(document, { attributes: true, subtree: true, attributeFilter: ['data-handoff-pending'] });
    });
    await fits.click();
    await page.waitForURL(new RegExp(`/${tool}/?$`));
    await expect(page.locator('[data-tool-loaded], [data-tool-shell]').first()).toBeVisible({ timeout: 20_000 });
    // No shift may happen, so read once, after the file's work is done and the app's timers have run.
    await expect(page.locator(tool === 'split' ? 'ul[data-page-grid][data-fit-settled]' : '[data-compress-status="done"]')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('html')).not.toHaveAttribute('data-handoff-pending', /.*/);
    await passAppTime(page, 1000);
    await expect.poll(() => page.evaluate(() => window.__pendingSeen), { message: 'marker set before the file showed' }).toBe(true);
    const { cls, heights, pending, key } = await page.evaluate((t) => ({
      cls: window.__cls,
      heights: window.__heroHeights,
      pending: document.documentElement.hasAttribute('data-handoff-pending'),
      key: sessionStorage.getItem('pdkef:handoff-pending:' + t),
    }), tool);
    expect(heights, 'hero height from first paint to the loaded tool').toHaveLength(1);
    expect(cls, 'layout shift over the hand-off').toBeLessThan(0.01);
    expect(pending, 'the pending attribute is released once the file shows').toBe(false);
    expect(key, 'the one-shot storage key is consumed').toBeNull();
  });

  test('a stale marker with no stored hand-off releases and shows the empty first screen', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 820 });
    await page.addInitScript(() => {
      try { sessionStorage.setItem('pdkef:handoff-pending:compress', '1'); } catch { /* private mode */ }
    });
    await ownAppTime(page);
    await page.addInitScript(SAMPLE_HERO);
    await page.goto('/compress/');
    await expect(page.locator(HYDRATED)).toBeVisible();
    await expect(page.locator('html')).not.toHaveAttribute('data-handoff-pending', /.*/);
    expect(await page.evaluate(() => sessionStorage.getItem('pdkef:handoff-pending:compress')), 'stale key cleared').toBeNull();
    await expect(page.locator('.tool-stage').first(), 'empty first screen').toHaveCSS('display', 'grid');
    // No second shift may happen, so read once, after the app's timers have run.
    await passAppTime(page, 500);
    // Releasing moves the condensed hero to its centred place in the grid: one move, measured 0.049
    // at 1440x820. A stale key needs a hand-off whose navigation never finished, so it is allowed
    // that one shift and no more (the tool column is hidden until the release, so it adds none).
    expect(await page.evaluate(() => window.__cls), 'layout shift releasing a stale marker').toBeLessThan(0.06);
  });
});

// The sheet's end edge is the column's end edge: the How it works link ends at the column edge, so
// the sheet (main) must end there too, not 48px short of it.
for (const [route, dir, sheetEdge, linkEdge] of [['/merge/', 'ltr', 'sheetRight', 'linkRight'], ['/he/merge/', 'rtl', 'sheetLeft', 'linkLeft']]) {
  test(`${route} sheet ends at the column edge (${dir})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 820 });
    await open(page, route);
    const edges = await page.evaluate(() => {
      const sheet = document.querySelector('.tool-stage [data-empty-state]').getBoundingClientRect();
      const link = document.querySelector('[data-how-link]').getBoundingClientRect();
      return { sheetLeft: sheet.left, sheetRight: sheet.right, linkLeft: link.left, linkRight: link.right };
    });
    expect(Math.abs(edges[sheetEdge] - edges[linkEdge]), `${sheetEdge} vs ${linkEdge}`).toBeLessThanOrEqual(1);
  });
}

// On a phone the stage reaches the bottom edge on first paint: the next section's off-white
// background must not show as a band under a short tool (Merge ended 145px short at 393x852).
test.describe('phone first screen fills the viewport', () => {
  for (const route of ROUTES) {
    for (const [width, height] of [[393, 852], [375, 667]]) {
      test(`${route} stage reaches the bottom edge at ${width}x${height}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await ownAppTime(page);
        await open(page, route);
        const bottom = await page.locator('.tool-stage').evaluate((el) => el.getBoundingClientRect().bottom);
        expect(bottom, 'stage bottom against the viewport').toBeGreaterThanOrEqual(height - 1);
        // No shift may happen, so read once, after the app's timers have run and the verb has finished.
        await passAppTime(page, 1500);
        expect(await page.evaluate(() => window.__cls), 'layout shift on first load').toBeLessThan(0.001);
      });
    }
  }
});

// The sheet centres its content, so one painted with its drawing and not yet its button sits 74px
// low and jumps when the rest arrives (CI 2026-12-10: CLS 0.0449 on /compress/ at 375x667).
test('no frame is painted while the sheet has arrived only in part', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const held = await startHeldPage(baseURL, '/compress/', (html) => html.search(/<p\b[^>]*class="_dropzone-text/));
  try {
    await page.goto(held.url, { waitUntil: 'commit' });
    await held.stylesheetsDone;
    await waitWhileHeld(page, () => document.querySelector('[data-empty-state]') && !document.querySelector('[data-empty-state] input'));
    expect(await paintOpportunities(page), 'frames painted with half a sheet').toBe(false);
  } finally {
    await held.close();
  }
});

// Compress folds its hero to one line once a file is loaded (ToolHero.astro, data-hero-condense-on-load):
// tile beside the name, the subhead out of the paint. Real line wrapping and rects, so not a jsdom matter.
for (const [width, height, maxHeight] of [[1440, 900, 90], [393, 852, 76]]) {
  test(`/compress/ hero is one line once a file is loaded at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, '/compress/');
    await page.locator('[data-empty-state] input[type="file"]').setInputFiles({ name: 'num-1.pdf', mimeType: 'application/pdf', buffer: PDF });
    await expect(page.locator('[data-tool-shell], [data-tool-loaded]').first()).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.tool-hero [data-hero-sub]')).toBeHidden();
    const hero = await page.locator('.tool-hero').boundingBox();
    expect(hero.height, 'hero height').toBeLessThanOrEqual(maxHeight);
    const h1 = await page.locator('.tool-hero h1').evaluate((el) => ({ height: el.getBoundingClientRect().height, font: parseFloat(getComputedStyle(el).fontSize) }));
    expect(h1.height, 'h1 is a single line').toBeLessThanOrEqual(h1.font * 1.4);
  });
}

// /compress-image/ is the photo door to the Compress island, so its sheet asks for photos. The
// island's own default ("Drop a PDF or image here") is what /compress/ shows; only the page can pass
// the other one, so this is checked on the built page.
test('/compress-image/ sheet asks for photos, not a PDF', async ({ page }) => {
  await open(page, '/compress-image/');
  const sheet = page.locator('[data-empty-state]').first();
  await expect(sheet).toContainText('Drop photos here');
  await expect(sheet).not.toContainText('PDF');
});

// On an edition with no practice offer, at 640px and under, the tool card is the first screen: the name, one line, then the card, whose foot
// sits one gutter above the fold at any height, the verb's band taking what is spare. The description is
// reordered below it (still in the page, so still read and indexed). Real rects and a real coarse pointer,
// so not a jsdom matter. 375x560 is an iPhone SE with Safari's toolbars showing.
const GUTTER = 16;
const phoneProbe = () => {
  const R = (e) => e.getBoundingClientRect();
  const on = [...document.querySelectorAll('[data-empty-state] label')].filter((l) => l.getClientRects().length);
  const line = document.querySelector('[data-hero-line]');
  const band = R(document.querySelector('[data-verb-band]'));
  const verb = R(document.querySelector('[data-verb-band] > *'));
  const card = R(document.querySelector('[data-empty-state]'));
  return {
    labels: on.map((l) => l.textContent.trim()),
    lowestControl: Math.max(...on.map((l) => R(l).bottom)),
    lineRows: (() => { const r = document.createRange(); r.selectNodeContents(line); return r.getClientRects().length; })(),
    lineBottom: R(line).bottom,
    card: { top: card.top, bottom: card.bottom, left: card.left, right: card.right },
    band: { left: band.left, right: band.right, top: band.top, height: band.height },
    // Height-bound, centred both ways. It may be wider than the band: the scene draws in its middle 70%.
    verbInBand: verb.top >= band.top - 0.5 && verb.bottom <= band.bottom + 0.5 && Math.abs((verb.left + verb.right) - (band.left + band.right)) <= 1,
    verbHeight: verb.height,
    subTop: R(document.querySelector('[data-hero-sub]')).top,
    noteTop: R(document.querySelector('[data-airplane-note]')).top,
    h1: document.querySelector('h1').textContent,
    heading: document.querySelector('[data-empty-state] .drag-heading, [data-empty-state] p strong')?.checkVisibility() ?? false,
    scrollsSideways: document.documentElement.scrollWidth > innerWidth,
  };
};

test.describe('phone first screen', () => {
  test.use({ viewport: { width: 375, height: 560 }, hasTouch: true, isMobile: true });

  for (const [width, height] of [[375, 560], [390, 844]]) {
    test(`/he/compress/ fills the screen at ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await open(page, '/he/compress/');
      const probe = await page.evaluate(phoneProbe);
      expect(probe.labels).toEqual(['בחירת קובץ']);
      expect(probe.lowestControl, 'the way in is on screen').toBeLessThanOrEqual(height);
      expect(Math.abs(probe.card.bottom - (height - GUTTER)), 'the card ends one gutter above the fold').toBeLessThanOrEqual(1);
      expect(probe.lineRows, 'the hero line is one line').toBe(1);
      expect(probe.lineBottom, 'the line sits above the card').toBeLessThanOrEqual(probe.card.top);
      expect(probe.band.top, 'the band starts at the card top').toBe(probe.card.top);
      expect(probe.band.left, 'the band runs edge to edge').toBe(probe.card.left);
      expect(probe.band.right, 'the band runs edge to edge').toBe(probe.card.right);
      expect(probe.verbInBand, 'the verb fits its band').toBe(true);
      expect(probe.verbHeight, 'the verb stays a hook, not a thumbnail').toBeGreaterThanOrEqual(120);
      expect(probe.subTop, 'the description sits below the card').toBeGreaterThanOrEqual(probe.card.bottom);
      expect(probe.noteTop, 'the airplane line follows the description').toBeGreaterThan(probe.subTop);
      expect(probe.h1, 'the h1 stays whole').toBe('כיווץ קובץ PDF ל-100KB בחינם: הקטנת גודל קובץ');
      expect(probe.heading, 'no drop heading on a touch screen').toBe(false);
      expect(probe.scrollsSideways, 'sideways scroll').toBe(false);
    });
  }

  // Merge's own condensed hero changes the card's height.
  for (const route of ['/he/merge/']) {
    test(`${route} fills the screen too`, async ({ page }) => {
      await open(page, route);
      const probe = await page.evaluate(phoneProbe);
      expect(probe.lowestControl).toBeLessThanOrEqual(560);
      expect(Math.abs(probe.card.bottom - (560 - GUTTER)), 'card foot').toBeLessThanOrEqual(1);
      expect(probe.scrollsSideways, 'sideways scroll').toBe(false);
    });
  }

  test('a loaded tool leaves the phone first screen for its own folded hero', async ({ page }) => {
    await open(page, '/compress/');
    await page.locator('[data-empty-state] input[type="file"]').setInputFiles({ name: 'num-1.pdf', mimeType: 'application/pdf', buffer: PDF });
    await expect(page.locator('[data-tool-shell], [data-tool-loaded]').first()).toBeVisible({ timeout: 20_000 });
    expect(await page.locator('.tool-hero').evaluate((el) => getComputedStyle(el).display)).not.toBe('contents');
    await expect(page.locator('[data-hero-line]')).toBeHidden();
  });
});
