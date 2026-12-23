import http from 'node:http';
import { test, expect } from '@playwright/test';

// Guards MOBI-35 (MOBI-35): the desktop home launcher
// reserves two rows of recents (up to 6 files) from first paint, so neither
// the picker (`[data-home-picker]`) nor the recents list
// (`[data-home-recents] ul`) moves or resizes once real recents replace the
// one server-rendered placeholder tile. Also guards MOBI-37: the reserved
// rows are top-aligned with the hero demo's phone, and the picker sits
// directly under them. Also guards MOBI-36: tablets (768-1023px wide) reserve
// the same two rows without shifting the picker, and short desktop windows
// keep recents tiles tall enough to read instead of squashing them. See
// .claude/rules/home-page.md.

async function seedRecentFiles(page, entries) {
  await page.addInitScript((recentFiles) => {
    localStorage.setItem('pdf-toolkit:workspace:recent-files', JSON.stringify(recentFiles));
  }, entries);
}

function makeRecents(count) {
  return Array.from({ length: count }, (_, index) => ({
    id: `sha256:recent-${index}`,
    tool: 'sign',
    fileName: `recent-${index}.pdf`,
    savedAt: Date.now() - index * 1000,
  }));
}

// Samples the picker's, the recents list's and the box around it on the first animation frame where
// they exist - essentially first paint, since this installs via addInitScript before any page
// script runs - plus a buffered PerformanceObserver summing every layout-shift entry for the whole
// load. Both signals are read again once the page has settled and compared against this first sample.
async function installShiftSampler(page) {
  await page.addInitScript(() => {
    window.__firstRects = null;
    window.__firstAt = 0;
    window.__clsEntries = [];
    try {
      const observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (!entry.hadRecentInput) {
            // The moved nodes, so a failure names what shifted (CI 2026-12-07 and 12-15 failed with no clue).
            const moved = (entry.sources || []).map((source) => {
              const node = source.node;
              const name = !node ? '?' : node.nodeType === 3 ? `text in ${node.parentElement?.className || node.parentElement?.nodeName}` : `${node.nodeName}.${typeof node.className === 'string' ? node.className : ''}`;
              const box = (rect) => `${Math.round(rect.x)},${Math.round(rect.y)} ${Math.round(rect.width)}x${Math.round(rect.height)}`;
              return `${name} ${box(source.previousRect)} -> ${box(source.currentRect)}`;
            });
            window.__clsEntries.push({ at: entry.startTime, value: entry.value, moved });
          }
        }
      });
      observer.observe({ type: 'layout-shift', buffered: true });
    } catch {
      // layout-shift unsupported (non-Chromium); the CLS assertion below
      // stays trivially true (0 < 0.005) and the rect assertions still run.
    }
    const boxOf = (el) => {
      const rect = el.getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    };
    const sample = () => {
      const picker = document.querySelector('[data-home-picker]');
      const list = document.querySelector('[data-home-recents] ul');
      const tile = list?.querySelector('li');
      if (picker && tile && !window.__firstRects) {
        window.__firstAt = performance.now();
        window.__firstRects = { picker: boxOf(picker), list: boxOf(list), area: boxOf(list.parentElement) };
        return;
      }
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
}

// The home page streams, so a browser can paint after the launcher is parsed and before
// `<nav class="home-dock">` is. This is a tiny proxy of `/` that sends the HTML up to the dock (or,
// with `inside`, up to the dock's first label, so the dock is parsed only in part) and holds the
// rest until `release()`. `stylesheetsDone` resolves once the browser has fetched every
// stylesheet linked in the part already sent, so the page has all it needs to paint a launcher-only
// frame.
async function startHeldHome(baseURL, { inside = false } = {}) {
  const pending = new Set();
  let release;
  const released = new Promise((resolve) => { release = resolve; });
  let markDone;
  const stylesheetsDone = new Promise((resolve) => { markDone = resolve; });
  const server = http.createServer(async (req, res) => {
    const upstream = await fetch(new URL(req.url, baseURL), { headers: { 'accept-encoding': 'identity' } });
    const body = Buffer.from(await upstream.arrayBuffer());
    const headers = Object.fromEntries(upstream.headers);
    for (const name of ['content-length', 'content-encoding', 'transfer-encoding']) delete headers[name];
    if (req.url !== '/') {
      res.writeHead(upstream.status, headers);
      res.end(body);
      if (pending.delete(req.url) && pending.size === 0) markDone();
      return;
    }
    const html = body.toString();
    const nav = html.search(/<nav\b[^>]*class="home-dock"/);
    if (nav < 0) throw new Error('home dock nav not found in the HTML of /');
    const cut = inside ? html.indexOf('<div class="app-label"', nav) : nav;
    if (cut < 0) throw new Error('no dock label found in the HTML of /');
    const first = html.slice(0, cut);
    for (const match of first.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)) pending.add(match[1]);
    res.writeHead(200, headers);
    res.write(first);
    await released;
    res.end(html.slice(cut));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}/`,
    stylesheetsDone,
    release,
    close: async () => {
      release();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

// Whether the page gets two animation frames within a second. While rendering is held back no frame
// can run, so the wait ends at the cap with false.
function paintOpportunities(page) {
  return page.evaluate(() => new Promise((resolve) => {
    const cap = setTimeout(() => resolve(false), 1000);
    let frames = 0;
    const tick = () => {
      if (++frames === 2) { clearTimeout(cap); resolve(true); } else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }));
}

// Fonts loaded, recent thumbnails decoded, then two frames: the condition the late-reflow
// sleep stood in for, before the final rects are read.
async function settleLayout(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.querySelectorAll('#home-files img')].map((img) => img.decode().catch(() => {})));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
  // Time on purpose: late-reflow window, as long as the sleep this helper replaced.
  await page.waitForTimeout(300);
}

async function readRects(page) {
  return page.evaluate(() => {
    const box = (el) => {
      const rect = el.getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    };
    const picker = document.querySelector('[data-home-picker]');
    const list = document.querySelector('[data-home-recents] ul');
    const hero = document.querySelector('header.hero-header');
    const dock = document.querySelector('nav.home-dock');
    const thumb = document.querySelector('[data-home-recents] li [class*="_preview_"]');
    const phone = document.querySelector('[data-hero-track="sign"] [class*="_phone_"]');
    return {
      firstRects: window.__firstRects,
      settledRects: { picker: box(picker), list: box(list), area: box(list.parentElement), tile: box(list.querySelector('li')) },
      clsSum: window.__clsEntries.filter((entry) => entry.at >= window.__firstAt).reduce((sum, entry) => sum + entry.value, 0),
      shifts: window.__clsEntries.filter((entry) => entry.at >= window.__firstAt).map((entry) => `${entry.value.toFixed(4)} at ${Math.round(entry.at)}ms: ${entry.moved.join('; ')}`),
      heroBottom: hero ? hero.getBoundingClientRect().bottom : null,
      dockTop: dock ? dock.getBoundingClientRect().top : null,
      thumbTop: thumb ? thumb.getBoundingClientRect().top : null,
      phoneTop: phone ? phone.getBoundingClientRect().top : null,
      rowGap: picker ? parseFloat(getComputedStyle(picker.parentElement).rowGap) : null,
    };
  });
}

function expectStableBox(settled, first) {
  expect(Math.abs(settled.x - first.x)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(settled.y - first.y)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(settled.width - first.width)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(settled.height - first.height)).toBeLessThanOrEqual(0.5);
}

function expectSameStart(tile, area) {
  expect(Math.abs(tile.x - area.x)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(tile.y - area.y)).toBeLessThanOrEqual(0.5);
}

const DESKTOP_VIEWPORTS = [
  { width: 1440, height: 900 },
];
const RECENT_COUNTS = [1, 6];
// MOBI-36: tablets reserve the same two rows as desktop, just narrower.
const TABLET_VIEWPORTS = [
  { width: 768, height: 1024 },
  { width: 820, height: 1180 },
  // Short enough that the first screen grows; the worst case before MOBI-36.
  { width: 800, height: 600 },
];
// MOBI-36: a short desktop window used to squash recents tiles.
const SHORT_DESKTOP_VIEWPORTS = [
  { width: 1280, height: 600 },
  { width: 1366, height: 625 },
  // DRIVE-02: the Drive link takes its row here, so the recents scroll a little sooner.
  { width: 1280, height: 720 },
];
// 0 = don't seed at all, so the launcher shows only the bundled placeholder
// tile; 6 is the full recents row. Both must leave the picker on the first
// screen since the recents area now scrolls internally instead of pushing it
// out of the launcher cell.
const SHORT_DESKTOP_COUNTS = [0, 6];
const SHORT_DESKTOP_LAST_TILE = { 0: /^(?![\s\S]*recent-\d)/, 6: /recent-5\.pdf/ };
const PHONES = [
  // None has height to spare, so the space held back has to match the files': one row, two with a thumbnail
  // that grows with the screen (in a browser set to larger text, which the bar and the tiles both follow), and a
  // phone on its side, where six files are one row.
  { width: 360, height: 640, count: 3 },
  { width: 412, height: 740, count: 6, rootFont: 20 },
  { width: 844, height: 390, count: 6 },
];
// Five recents is the two-row case that used to move the picker on desktop.

test.describe('home launcher picker and recents stay pinned as recents load', () => {
  for (const viewport of DESKTOP_VIEWPORTS) {
    for (const count of RECENT_COUNTS) {
      test(`picker and recents list are unchanged from first frame to settled layout at ${viewport.width}x${viewport.height} with ${count} recent${count === 1 ? '' : 's'}`, async ({ page }, testInfo) => {
        await page.setViewportSize(viewport);
        await seedRecentFiles(page, makeRecents(count));
        await installShiftSampler(page);
        await page.goto('/');

        await expect(page.locator('#home-files li')).toHaveCount(count);
        // At 1 recent the placeholder already matches the count; wait for the real tile.
        await expect(page.locator('#home-files li').last()).toContainText(`recent-${count - 1}.pdf`);
        // Give any late reflow (fonts, images) a moment to settle before
        // reading the final rects.
        await settleLayout(page);

        const result = await readRects(page);

        testInfo.annotations.push({ type: 'picker-recents-rects', description: JSON.stringify(result) });

        expect(result.firstRects).not.toBeNull();
        expectStableBox(result.settledRects.picker, result.firstRects.picker);
        expectStableBox(result.settledRects.list, result.firstRects.list);
        // The practice document fills the reserved rows; the first real recent lands at their start.
        expectSameStart(result.settledRects.tile, result.firstRects.list);
        expect(result.clsSum, `layout shifts after the first sample:\n${result.shifts.join('\n')}`).toBeLessThan(0.005);

        // The reserved two rows must not overlap the headline above, and the
        // picker must clear the tool dock below.
        expect(result.settledRects.list.y).toBeGreaterThanOrEqual(result.heroBottom);
        expect(result.dockTop - (result.settledRects.picker.y + result.settledRects.picker.height)).toBeGreaterThanOrEqual(16);

        // The first recents thumbnail's top lines up with the demo phone's
        // (MOBI-37), and the picker sits directly under the reserved rows.
        expect(Math.abs(result.thumbTop - result.phoneTop)).toBeLessThanOrEqual(1);
        const listBottom = result.settledRects.list.y + result.settledRects.list.height;
        expect(Math.abs(result.settledRects.picker.y - (listBottom + result.rowGap))).toBeLessThanOrEqual(1);
      });
    }
  }

  // MOBI-36: tablets (768-1023px wide) reserve the same two rows as desktop.
  // The demo sits below the launcher there, so thumbnail/phone alignment and
  // dock clearance aren't asserted, just rect stability and picker placement.
  for (const viewport of TABLET_VIEWPORTS) {
    for (const count of RECENT_COUNTS) {
      test(`picker and recents list are unchanged from first frame to settled layout at tablet ${viewport.width}x${viewport.height} with ${count} recent${count === 1 ? '' : 's'}`, async ({ page }, testInfo) => {
        await page.setViewportSize(viewport);
        await seedRecentFiles(page, makeRecents(count));
        await installShiftSampler(page);
        await page.goto('/');

        await expect(page.locator('#home-files li')).toHaveCount(count);
        await expect(page.locator('#home-files li').last()).toContainText(`recent-${count - 1}.pdf`);
        await settleLayout(page);

        const result = await readRects(page);

        testInfo.annotations.push({ type: 'tablet-picker-recents-rects', description: JSON.stringify(result) });

        expect(result.firstRects).not.toBeNull();
        expectStableBox(result.settledRects.picker, result.firstRects.picker);
        expectStableBox(result.settledRects.list, result.firstRects.list);
        expectSameStart(result.settledRects.tile, result.firstRects.list);
        expect(result.clsSum, `layout shifts after the first sample:\n${result.shifts.join('\n')}`).toBeLessThan(0.005);

        const listBottom = result.settledRects.list.y + result.settledRects.list.height;
        expect(Math.abs(result.settledRects.picker.y - (listBottom + result.rowGap))).toBeLessThanOrEqual(1);
      });
    }
  }

  // MOBI-36: a short desktop window must not squash recents tiles down to
  // clipped, unreadable rows, and the recents area must scroll internally
  // rather than push the picker off the first screen - with either an empty
  // cache (the bundled placeholder tile) or a full row of 6 recents.
  for (const viewport of SHORT_DESKTOP_VIEWPORTS) {
    for (const count of SHORT_DESKTOP_COUNTS) {
      test(`recents tiles stay readable and the picker stays hittable on the first screen at ${viewport.width}x${viewport.height} with ${count} recent${count === 1 ? '' : 's'}`, async ({ page }, testInfo) => {
        await page.setViewportSize(viewport);
        if (count > 0) await seedRecentFiles(page, makeRecents(count));
        await installShiftSampler(page);
        await page.goto('/');

        // 0 recents still renders one li: the bundled placeholder tile.
        const expectedLiCount = count > 0 ? count : 1;
        await expect(page.locator('#home-files li')).toHaveCount(expectedLiCount);
        // The last tile names the last seeded recent; with none seeded it names no recent at all.
        await expect(page.locator('#home-files li').last()).toHaveText(SHORT_DESKTOP_LAST_TILE[count]);
        await settleLayout(page);

        const result = await readRects(page);

        testInfo.annotations.push({ type: 'short-desktop-rects', description: JSON.stringify(result) });

        expect(result.firstRects).not.toBeNull();
        expectStableBox(result.settledRects.picker, result.firstRects.picker);
        // The area, not the list: here two rows of files scroll inside it, and the practice document fits it.
        expectStableBox(result.settledRects.area, result.firstRects.area);
        if (count === 0) expectStableBox(result.settledRects.tile, result.settledRects.list);
        expect(result.clsSum, `layout shifts after the first sample:\n${result.shifts.join('\n')}`).toBeLessThan(0.005);

        const tileMetrics = await page.evaluate(() => {
          const previews = Array.from(document.querySelectorAll('[data-home-recents] li [class*="_preview_"]'));
          const buttons = Array.from(document.querySelectorAll('[data-home-recents] li button'));
          return {
            previewHeights: previews.map((el) => el.getBoundingClientRect().height),
            clippedButtons: buttons.filter((btn) => btn.scrollHeight > btn.clientHeight + 1).length,
          };
        });

        for (const height of tileMetrics.previewHeights) {
          expect(height).toBeGreaterThanOrEqual(40);
        }
        expect(tileMetrics.clippedButtons).toBe(0);

        // The picker must stay on the first screen: hittable at its own rect
        // centre, and not pushed below the viewport's bottom edge.
        const pickerHit = await page.evaluate(() => {
          const picker = document.querySelector('[data-home-picker]');
          const rect = picker.getBoundingClientRect();
          const centerX = rect.x + rect.width / 2;
          const centerY = rect.y + rect.height / 2;
          const hitsPicker = document.elementFromPoint(centerX, centerY)?.closest('[data-home-picker]') != null;
          return { hitsPicker, bottom: rect.bottom, innerHeight: window.innerHeight };
        });

        expect(pickerHit.hitsPicker).toBe(true);
        expect(pickerHit.bottom).toBeLessThanOrEqual(pickerHit.innerHeight);
      });
    }
  }

  // The page streams: the launcher can be parsed, and the browser can paint, before the dock below
  // it has arrived. The hero grid's dock row is then empty and the launcher row too tall, so the
  // picker jumps up once the dock lands. The first painted frame must already have the settled
  // layout. The dock's HTML is held until the browser has every stylesheet and has had paint
  // opportunities (two animation frames) with the launcher parsed and the dock absent. Where
  // rendering is held back instead (the fix), no frame can run, so the opportunity wait ends at its
  // one second cap and the first frame comes after the release. It cannot pass vacuously: the test
  // fails unless the picker was in the DOM and the dock was not at the moment of release, and
  // without the fix the sampler's first frame is the short-layout one.
  for (const viewport of [{ width: 1280, height: 720 }, { width: 1280, height: 600 }]) {
    test(`picker is where it settles on the first painted frame while the dock is still streaming at ${viewport.width}x${viewport.height}`, async ({ page, baseURL }, testInfo) => {
      await page.setViewportSize(viewport);
      await installShiftSampler(page);
      const held = await startHeldHome(baseURL);
      try {
        await page.goto(held.url, { waitUntil: 'commit' });
        await held.stylesheetsDone;
        await page.waitForFunction(() => document.querySelector('[data-home-picker]') && !document.querySelector('nav.home-dock'));
        const framesRan = await paintOpportunities(page);
        const heldState = await page.evaluate(() => ({
          picker: document.querySelector('[data-home-picker]') != null,
          dock: document.querySelector('nav.home-dock') != null,
        }));
        expect(heldState).toEqual({ picker: true, dock: false });
        held.release();
        await page.waitForLoadState('load');
        await expect(page.locator('#home-files li')).toHaveCount(1);
        await settleLayout(page);

        const result = await readRects(page);
        testInfo.annotations.push({ type: 'streamed-dock-rects', description: JSON.stringify({ framesRan, ...result }) });

        expect(result.firstRects).not.toBeNull();
        expectStableBox(result.settledRects.picker, result.firstRects.picker);
        expect(result.clsSum, `layout shifts after the first sample:\n${result.shifts.join('\n')}`).toBeLessThan(0.005);
      } finally {
        await held.close();
      }
    });
  }

  // The same streaming, one step later: the dock has begun but its first label has not arrived. A
  // browser that stops holding the first paint once the dock's opening tag is parsed (Chromium 156
  // does) painted a dock of bare icons, 73px tall instead of 111px, and the whole first screen moved
  // when the labels landed (CI 2026-12-21: CLS 0.047, NAV.home-dock 0,827 1440x73 -> 0,789 1440x111).
  // The first paint must wait for the whole dock, so no animation frame may run while it is held.
  test('no frame is painted while the dock has arrived only in part at 1440x900', async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installShiftSampler(page);
    const held = await startHeldHome(baseURL, { inside: true });
    try {
      await page.goto(held.url, { waitUntil: 'commit' });
      await held.stylesheetsDone;
      await page.waitForFunction(() => document.querySelector('nav.home-dock .app-card') && !document.querySelector('nav.home-dock .app-label'));
      const framesRan = await paintOpportunities(page);
      expect(framesRan, 'frames painted with a dock of icons and no labels').toBe(false);
      held.release();
      await page.waitForLoadState('load');
      await expect(page.locator('#home-files li')).toHaveCount(1);
      await settleLayout(page);
      const result = await readRects(page);
      expect(result.clsSum, `layout shifts after the first sample:\n${result.shifts.join('\n')}`).toBeLessThan(0.005);
    } finally {
      await held.close();
    }
  });

  // PDK-219: with no files the picker leads and the practice document is a slim row under it. The
  // layout is CSS alone, so it has to be that way from the first frame, before any script has run.
  for (const viewport of [{ width: 1440, height: 900 }, { width: 1280, height: 640 }, { width: 390, height: 844 }]) {
    test(`with no files the picker leads a slim practice row from the first frame at ${viewport.width}x${viewport.height}`, async ({ page }, testInfo) => {
      await page.setViewportSize(viewport);
      await installShiftSampler(page);
      let letGo;
      const sampled = new Promise((resolve) => { letGo = resolve; });
      await page.route(/\.js(\?|$)/, async (route) => { await sampled; await route.continue(); });
      await page.goto('/', { waitUntil: 'commit' });
      await page.waitForFunction(() => window.__firstRects);
      letGo();
      await page.waitForLoadState('load');
      await expect(page.locator('#home-files li')).toHaveCount(1);
      await settleLayout(page);

      const result = await readRects(page);
      testInfo.annotations.push({ type: 'first-visit-rects', description: JSON.stringify(result) });

      expectStableBox(result.settledRects.picker, result.firstRects.picker);
      expectStableBox(result.settledRects.list, result.firstRects.list);
      expect(result.clsSum, `layout shifts after the first sample:\n${result.shifts.join('\n')}`).toBeLessThan(0.005);

      const { picker } = result.settledRects;
      const row = await page.locator('#home-files li button').boundingBox();
      expect(row.height).toBe(76);
      expect(row.y - (picker.y + picker.height)).toBeCloseTo(viewport.width < 768 ? 14 : 20, 0);
      expect(picker.y + picker.height).toBeLessThanOrEqual(row.y);
      expect(picker.height).toBeGreaterThanOrEqual(row.height * 1.2);
      for (const selector of ['#home-files [data-home-picker]', '#home-files li button']) {
        const hit = await page.locator(selector).evaluate((el) => {
          const rect = el.getBoundingClientRect();
          const own = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
          return { hit: el.contains(own), top: rect.top, bottom: rect.bottom, innerHeight };
        });
        expect(hit.hit, selector).toBe(true);
        expect(hit.top, selector).toBeGreaterThanOrEqual(0);
        expect(hit.bottom, selector).toBeLessThanOrEqual(hit.innerHeight);
      }
    });
  }

  // PDK-219: the row's height comes from its text, so larger text is never cut.
  test('with no files the practice row keeps its name and caption whole at 390x844, text at 24px', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync('html { font-size: 24px; }');
      document.adoptedStyleSheets = [sheet];
    });
    await page.goto('/');
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe('24px');
    await page.evaluate(() => document.fonts.ready);

    const overflows = await page.locator('#home-files li button').evaluate((button) => {
      const box = button.getBoundingClientRect();
      return [...button.querySelectorAll('strong, strong + span')].map((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const text = range.getBoundingClientRect();
        const over = Math.max(box.top - text.top, box.left - text.left, text.bottom - box.bottom, text.right - box.right);
        return { text: el.textContent, outside: Math.max(0, Math.round(over - 1)) };
      });
    });
    expect(overflows).toHaveLength(2);
    expect(overflows.filter((o) => o.outside > 0), 'text outside the practice row, px').toEqual([]);
  });

  // PDK-219: a phone on its side has width and no height, so the two share one line. A chosen file
  // waits for a tool without moving the picker, the practice row keeping its place unseen.
  test('with no files a sideways phone puts the picker and the practice row on one line at 844x390', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto('/');
    await page.waitForLoadState('load');
    await settleLayout(page);
    const picker = page.locator('#home-files [data-home-picker]');
    const row = page.locator('#home-files li button');
    const before = { picker: await picker.boundingBox(), row: await row.boundingBox() };
    expect(Math.abs(before.picker.y - before.row.y)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(before.picker.width - before.row.width)).toBeLessThanOrEqual(0.5);
    expect(before.picker.x + before.picker.width).toBeLessThanOrEqual(before.row.x);
    const dock = await page.locator('nav.home-dock').boundingBox();
    expect(dock.y + dock.height).toBeLessThanOrEqual(390);

    await expect(page.locator('#home-files astro-island[ssr]')).toHaveCount(0); // hydrated
    await page.locator('#home-files input[type=file]').setInputFiles({ name: 'chosen.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
    await expect(picker).toHaveAttribute('data-picking', '');
    await expect(row).toHaveCSS('visibility', 'hidden');
    expectStableBox(await picker.boundingBox(), before.picker);
    expectStableBox(await row.boundingBox(), before.row);
  });

  // Phones don't reserve two rows (their first screen grows instead), so only
  // the picker's own stability and CLS matter here.
  for (const { width, height, count, rootFont = 16 } of PHONES) {
    test(`picker box is unchanged from first frame to settled layout at ${width}x${height} with ${count} recents, text at ${rootFont}px`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height });
      await page.addInitScript((px) => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(`html { font-size: ${px}px; }`);
        document.adoptedStyleSheets = [sheet];
      }, rootFont);
      await seedRecentFiles(page, makeRecents(count));
      await installShiftSampler(page);
      // Hold the scripts until the first sample is in, so it is always the frame before the files are read.
      let letGo;
      const sampled = new Promise((resolve) => { letGo = resolve; });
      await page.route(/\.js(\?|$)/, async (route) => { await sampled; await route.continue(); });
      await page.goto('/', { waitUntil: 'commit' });
      await page.waitForFunction(() => window.__firstRects);
      expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe(`${rootFont}px`);
      // The letter is for a first visit: shown and then swapped for the files, it read as a bug.
      await expect(page.locator('#home-files li img[src*="practice-letter"]')).toHaveCount(1);
      await expect(page.locator('#home-files li img[src*="practice-letter"]')).toBeHidden();
      letGo();

      await expect(page.locator('#home-files li')).toHaveCount(count);
      await settleLayout(page);

      const result = await readRects(page);

      testInfo.annotations.push({ type: 'picker-rect', description: JSON.stringify(result) });

      expectStableBox(result.settledRects.picker, result.firstRects.picker);
      expect(result.clsSum, `layout shifts after the first sample:\n${result.shifts.join('\n')}`).toBeLessThan(0.005);
    });
  }
});
