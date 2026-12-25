import { test, expect } from '@playwright/test';
import { makePdfBuffer } from './support/pdf.js';
import { openTool } from './support/tool.js';

const toolRoutes = [
  '/merge',
  '/split',
  '/compress',
  '/pdf-to-image',
  '/image-to-pdf',
  '/scan-to-pdf',
  '/highlight-pdf',
  '/unlock',
  '/sign/?next=0',
  '/redact',
  '/organize-pdf',
];

// Sign, Redact and Highlight PDF (the editor-layout tools) keep the original side-by-side hero below 1024px and
// once a file is open; on an empty desktop first screen (HERO-05) they take the same stacked look as the
// page-grid tools, whose hero is stacked at every width (icon above the h1, HERO-02/03).
const editorRoutes = ['/sign/?next=0', '/redact', '/highlight-pdf'];

test('aligns every tool title row with its breadcrumb grid at desktop width', async ({ page }) => {
  for (const route of toolRoutes) {
    await page.goto(route);

    const breadcrumbBrand = page.locator('body > div > div > a');
    const titleRow = page.locator('header > div').first();
    await expect(breadcrumbBrand, route).toBeVisible();
    await expect(titleRow, route).toBeVisible();

    const [brandBox, rowBox] = await Promise.all([breadcrumbBrand.boundingBox(), titleRow.boundingBox()]);
    if (!brandBox || !rowBox) {
      throw new Error(`${route}: breadcrumb or hero layout box is unavailable`);
    }

    // Shared desktop grid: the title row and breadcrumb brand start at the same
    // inset. Every tool's empty first screen (the page-grid eight since HERO-02,
    // Sign and Redact since HERO-05) puts its hero in the hero grid with no
    // padding of its own, so its box is narrower than the app bar by design;
    // only the title row's alignment with the brand is the invariant. (The
    // editors' loaded hero is the full-width row; their specs own that state.)
    expect(Math.abs(rowBox.x - brandBox.x), route).toBeLessThanOrEqual(1);
  }
});

// Icon and title are flush top-aligned (zero margin on both, `items-start` on
// the row) rather than the icon being nudged down to centre against the
// title's first line - that looked fine for a one-line title but left the
// icon visibly adrift once a longer h1 (Compress's) wrapped to two or three
// lines and the eye compared the icon against the whole block. Only a real
// browser has line boxes: jsdom reports every rect as zero, and the
// regression this guards (the UA's `h1 { margin-block-start: 0.67em }`
// surviving because Tailwind's preflight is deliberately not imported)
// shifted the title down by 20.8px with no CSS of ours to point at. Range
// rects, not the <h1> box, isolate the first line's own top.
test('top-aligns each tool hero icon with the first line of its title', async ({ page }) => {
  // The expected layout is case data: per width, which routes keep the icon beside the title and which stack
  // it above. Editors keep it beside below 1024px; page-grid tools do at 640px and under (Merge's condensed
  // phone hero included: stacked, it pushed the sticky Download sheet below a 659px viewport on Linux fonts).
  const pageRoutes = toolRoutes.filter((route) => !editorRoutes.includes(route));
  expect(editorRoutes.length).toBeGreaterThan(0);
  expect(pageRoutes.length).toBeGreaterThan(0);
  const widthCases = [
    { width: 1440, besideEditors: [], besidePages: [], belowEditors: editorRoutes, belowPages: pageRoutes },
    { width: 1100, besideEditors: [], besidePages: [], belowEditors: editorRoutes, belowPages: pageRoutes },
    { width: 768, besideEditors: editorRoutes, besidePages: [], belowEditors: [], belowPages: pageRoutes },
    { width: 390, besideEditors: editorRoutes, besidePages: pageRoutes, belowEditors: [], belowPages: [] },
  ];

  const measureHero = async (page) =>
    page.evaluate(() => {
      const row = document.querySelector('header.tool-hero > div');
      const tile = row.firstElementChild.getBoundingClientRect();
      const h1Box = row.querySelector('h1').getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(row.querySelector('h1'));
      const [firstLine] = range.getClientRects();
      const rtl = getComputedStyle(row).direction === 'rtl';
      return {
        stacked: document.querySelector('header.tool-hero').hasAttribute('data-hero-stacked'),
        lines: range.getClientRects().length,
        tileTop: tile.top,
        tileBottom: tile.bottom,
        tileStart: rtl ? tile.right : tile.left,
        h1Top: h1Box.top,
        h1Start: rtl ? h1Box.right : h1Box.left,
        lineTop: firstLine.top,
      };
    });
  const whereOf = (route, width, measured) => `${route} @ ${width}px (${measured.lines} title line(s))`;

  for (const { width, besideEditors, besidePages, belowEditors, belowPages } of widthCases) {
    await page.setViewportSize({ width, height: 900 });

    for (const route of besideEditors) {
      await page.goto(route);
      const measured = await measureHero(page);
      const where = whereOf(route, width, measured);
      // The editors keep the icon beside the title below the desktop first screen.
      expect(measured.stacked, where).toBe(false);
      expect(Math.abs(measured.tileTop - measured.lineTop), where).toBeLessThanOrEqual(4);
    }

    for (const route of besidePages) {
      await page.goto(route);
      const measured = await measureHero(page);
      const where = whereOf(route, width, measured);
      expect(Math.abs(measured.tileTop - measured.lineTop), where).toBeLessThanOrEqual(4);
    }

    for (const route of belowEditors) {
      await page.goto(route);
      const measured = await measureHero(page);
      const where = whereOf(route, width, measured);
      // HERO-05: at 1024px and up their empty state is the stacked look, though the
      // header keeps its `data-hero-stacked` off (the phone rules key on it).
      expect(measured.stacked, where).toBe(false);
      expect(measured.tileBottom, where).toBeLessThanOrEqual(measured.h1Top);
      expect(Math.abs(measured.tileStart - measured.h1Start), where).toBeLessThanOrEqual(1);
    }

    for (const route of belowPages) {
      await page.goto(route);
      const measured = await measureHero(page);
      const where = whereOf(route, width, measured);
      // The page-grid tools stack the icon above the title (HERO-02/03):
      // the icon ends before the h1 begins and shares its inline-start edge.
      expect(measured.stacked, where).toBe(true);
      expect(measured.tileBottom, where).toBeLessThanOrEqual(measured.h1Top);
      expect(Math.abs(measured.tileStart - measured.h1Start), where).toBeLessThanOrEqual(1);
    }
  }
});

// The Sign/Redact editor is restored asynchronously, while the inline head
// script knows synchronously that a local entry is likely. On desktop, its
// `data-editor-restore` marker must therefore select precisely the same hero
// geometry that the hydrated View Density control selects later. A bare
// draft-hint is intentionally insufficient: it is also used by Merge and can
// be stale, so it must keep the ordinary fresh-visit hero rather than produce
// a collapse followed by an inverse shift when the hint is rejected.
//
// The live island owns these three <html> attributes too: on a visit with no
// saved draft its mount-time restore check ends in `clearDraftHintAttribute()`
// (useDraftPersistence.js), which removes `data-draft-hint` and
// `data-editor-restore` some 50-300ms after load, from an IndexedDB callback.
// A test that set an attribute in one `page.evaluate` and measured in the next
// lost that race now and then (DEBT-22: ~1 in 15 locally, intermittently in
// CI), reading the fresh hero where it expected the restored one. So every step
// below sets the complete marker state it needs AND measures inside a single
// `page.evaluate`: reading layout forces a synchronous style recalc, and no
// app task can run in the middle of one evaluate, so the measurement can only
// ever see the markers this step wrote. Nothing is awaited or retried; the
// app's late write is simply outrun by construction. (No transition or
// animation is declared on the hero's measured properties, so the synchronous
// read sees settled values.)
test('uses the hydrated Sign/Redact editor-toolbar geometry for a validated first-paint restore only', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/sign/?next=0');

  const applyAndMeasureHero = ({ draftHint, editorRestore, editorToolbar }) => page.evaluate(
    ({ draftHint, editorRestore, editorToolbar }) => {
      const root = document.documentElement;
      for (const [name, on] of [['data-draft-hint', draftHint], ['data-editor-restore', editorRestore]]) {
        if (on) root.setAttribute(name, '1');
        else root.removeAttribute(name);
      }
      if (editorToolbar && !document.querySelector('[data-test-editor-toolbar]')) {
        const control = document.createElement('div');
        control.setAttribute('data-tool-shell', '');
        control.dataset.testEditorToolbar = '1';
        document.querySelector('.tool-stage').appendChild(control);
      }

      const hero = document.querySelector('.tool-hero');
      const title = hero?.querySelector('h1');
      const icon = hero?.querySelector('.tool-hero-icon');
      const subhead = hero?.querySelector('[data-hero-sub]');
      if (!hero || !title || !icon || !subhead) return { geometry: null };
      const geometry = {
        height: hero.getBoundingClientRect().height,
        titleSize: getComputedStyle(title).fontSize,
        iconSize: icon.getBoundingClientRect().width,
        paddingBottom: getComputedStyle(hero).paddingBottom,
        subheadDisplay: getComputedStyle(subhead).display,
      };
      // Read back in the same task as the measurement: this step's own
      // preconditions, so a failure can never be "the marker was not there".
      return {
        geometry,
        markers: {
          draftHint: root.hasAttribute('data-draft-hint'),
          editorRestore: root.hasAttribute('data-editor-restore'),
          control: !!document.querySelector('[data-tool-shell]'),
        },
      };
    },
    { draftHint, editorRestore, editorToolbar },
  );

  const measureStep = async (state) => {
    const { geometry, markers } = await applyAndMeasureHero(state);
    expect(geometry).not.toBeNull();
    expect(markers).toEqual({
      draftHint: !!state.draftHint,
      editorRestore: !!state.editorRestore,
      control: !!state.editorToolbar,
    });
    return geometry;
  };

  const fresh = await measureStep({});

  // A stale generic hint is not proof that this is the Sign/Redact editor
  // restore path. In particular, it cannot substitute for the marker before
  // the editor toolbar has mounted.
  // Only the condense-sensitive fields are compared: HERO-05 gives a fresh desktop
  // visit the stacked first screen, and a hint (even a stale one) switches that grid
  // off, so the box size and tile differ by design; whether the hero is folded does not.
  const staleHint = await measureStep({ draftHint: true });
  expect({ titleSize: staleHint.titleSize, subheadDisplay: staleHint.subheadDisplay }).toEqual({
    titleSize: fresh.titleSize,
    subheadDisplay: fresh.subheadDisplay,
  });
  expect(staleHint.subheadDisplay).toBe('block');

  const firstPaintRestore = await measureStep({ draftHint: true, editorRestore: true });

  const hydratedControl = await measureStep({ draftHint: true, editorToolbar: true });

  expect(firstPaintRestore).not.toEqual(fresh);
  expect(firstPaintRestore).toEqual(hydratedControl);
});

// A localStorage pointer and its recents row can agree while IndexedDB has
// already lost the actual file. The restore hook then removes both markers.
// The layout must make that compact-to-expanded correction while the temporary
// tool body and follow-ups are still hidden, so no already-visible content is
// pulled up the page (inverse CLS). This test drives that exact marker-removal
// boundary without making the layout suite depend on draft-store internals.
test('does not create inverse CLS when a validated restore marker is later rejected', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/sign/?next=0');

  await page.evaluate(async () => {
    document.documentElement.setAttribute('data-draft-hint', '1');
    document.documentElement.setAttribute('data-editor-restore', '1');
    // Let the compact marker state settle before starting the observation: the
    // user can only see the later stale-restore correction, not this test's
    // synthetic setup transition.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

    // Every source is classified by whether it sits inside the hero: a
    // LayoutShift's `sources` name the actual nodes whose box moved (Chrome
    // has populated this since 84), so this tells the hero's own typography
    // remeasurement apart from a real, previously-visible node moving. A
    // Text node has no `closest()` of its own, so it is classified by its
    // parent element.
    window.__heroOnlyCls = 0;
    window.__nonHeroCls = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.hadRecentInput) continue;
        const sources = entry.sources ?? [];
        const insideHero = (node) => {
          const el = node && node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
          return !!el?.closest?.('.tool-hero');
        };
        // An entry with no sources, or with any source outside the hero,
        // cannot be proven to be the hero's own remeasurement, so it counts
        // against the strict budget rather than being given the benefit of
        // the doubt.
        if (sources.length > 0 && sources.every((source) => insideHero(source.node))) {
          window.__heroOnlyCls += entry.value;
        } else {
          window.__nonHeroCls += entry.value;
        }
      }
    }).observe({ type: 'layout-shift' });
  });

  await page.evaluate(async () => {
    document.documentElement.removeAttribute('data-editor-restore');
    document.documentElement.removeAttribute('data-draft-hint');
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });

  const { heroOnlyCls, nonHeroCls } = await page.evaluate(() => ({
    heroOnlyCls: window.__heroOnlyCls,
    nonHeroCls: window.__nonHeroCls,
  }));

  // This is the actual bug this test guards against: previously visible
  // content below the hero (the tool card, follow-ups, anything already
  // painted) must not move at all when a stale restore marker is corrected.
  // Measured on this suite's own fixture, that content stays fully hidden
  // through the correction, so its contribution is exactly 0, not a fudged
  // epsilon.
  expect(nonHeroCls).toBe(0);

  // The hero itself necessarily changes when stale work becomes a fresh visit.
  // Until HERO-05 that was a few pixels (the h1's font-size step from the
  // condensed 1.75rem to the expanded 2rem; 0.0009 here, 0.0014 on GitHub's
  // runner). A fresh desktop visit is now the full-height first screen, so the
  // condensed row becomes the stacked hero centred in a one-screen grid: measured
  // 0.041 here with everything else (the tool, the follow-ups) still hidden and
  // nonHeroCls exactly 0. That is a rare path (a pointer whose file is gone) and
  // still well under the 0.1 "good" line, so the bound is 0.06.
  expect(heroOnlyCls).toBeLessThanOrEqual(0.06);
});

// ToolPageLayout.astro once held the hero+card wrapper to a full viewport
// `min-height` and centred #app inside it, which left up to 461px of blank
// space between the card and "How it works" at 1280x900 (viewport-driven,
// not content-driven). The page flows at its own height now; this guards
// that the card's bottom edge stays close to the very next section.
// `[class*="tool-card"]` matches the CSS-Modules-hashed class BasePdfTool
// renders (PdfTool.module.css).
test('keeps the tool card close to the section below it, not padded to the viewport', async ({ page }) => {
  // HERO-02/05: at 1024px and up the empty first screen of every tool is one
  // screen tall on purpose, so the card is meant to sit apart from the section
  // below. Below 1024px Sign and Redact still flow at their own height (the
  // card under the hero), which is the state this check keeps.
  await page.setViewportSize({ width: 1000, height: 900 });
  for (const route of toolRoutes) {
    if (!editorRoutes.includes(route)) continue;
    await page.goto(route);

    const card = page.locator('[class*="tool-card"]').first();
    await expect(card, route).toBeVisible();

    const gap = await page.evaluate(() => {
      const cardEl = document.querySelector('[class*="tool-card"]');
      const mainEl = document.querySelector('main');
      // The first <section> that comes after <main> in document order -
      // #app is a <section> too, but it's inside <main>, not after it.
      const nextSection = [...document.querySelectorAll('section')].find(
        (section) =>
          section.id !== 'app' &&
          !mainEl.contains(section) &&
          mainEl.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING,
      );
      if (!cardEl || !nextSection) return null;
      // The airplane-mode line (SEO-37) sits in this gap on the tools that
      // don't carry it above the card; it is content, not viewport padding.
      const note = document.querySelector('[data-airplane-note]');
      const noteStyle = note && getComputedStyle(note);
      const noteHeight = note ? note.getBoundingClientRect().height + parseFloat(noteStyle.marginTop) + parseFloat(noteStyle.marginBottom) : 0;
      return nextSection.getBoundingClientRect().top - cardEl.getBoundingClientRect().bottom - noteHeight;
    });

    expect(gap, route).not.toBeNull();
    expect(gap, route).toBeLessThanOrEqual(140);
  }
});

// The same wrapper's `items-center` (below 1024px) centred a short card
// vertically on phones, so /compress-image/'s pre-result state jumped ~108px
// the instant a result made the page tall enough to stop being centred
// (SEO-25). The card sits directly under the hero now.
test('does not vertically centre a short tool card below the hero on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/compress-image/');

  // The header has no box of its own on the phone first screen (display: contents); this is its last line above the card.
  const hero = page.locator('[data-hero-line]');
  const card = page.locator('[class*="tool-card"]').first();
  await expect(card).toBeVisible();

  const [heroBox, cardBox] = await Promise.all([hero.boundingBox(), card.boundingBox()]);
  if (!heroBox || !cardBox) {
    throw new Error('/compress-image/: hero or tool card layout box is unavailable');
  }

  expect(Math.abs(cardBox.y - (heroBox.y + heroBox.height))).toBeLessThanOrEqual(40);
});

// DropzoneEmptyState server-renders a phone and a desktop wording and CSS shows one: at each
// width exactly one span per slot (heading, privacy line) has a box, and it is the right one.
test("Merge's sheet shows exactly one wording variant per width", async ({ page }) => {
  const cases = [
    {
      size: { width: 390, height: 844 },
      heading: 'Drop PDFs or photos here',
      body: 'Private. Files never leave your device.',
    },
    {
      size: { width: 1440, height: 820 },
      heading: 'Drop PDFs or photos here, or paste',
      body: 'Your pages appear here, in order, before you download. Files never leave your device.',
    },
  ];
  for (const { size, heading, body } of cases) {
    await page.setViewportSize(size);
    await page.goto('/merge');
    const sheet = page.locator('[data-empty-state]');
    await expect(sheet).toBeVisible();
    const slots = { heading: sheet.locator('strong > span'), body: sheet.locator('p > span') };
    for (const [slot, expected] of [
      ['heading', heading],
      ['body', body],
    ]) {
      const spans = slots[slot];
      await expect(spans, `${size.width}px ${slot}: both variants are in the markup`).toHaveCount(2);
      const shown = [];
      for (const span of await spans.all()) {
        const box = await span.boundingBox();
        if (box && box.width > 0 && box.height > 0) shown.push((await span.textContent()).trim());
      }
      expect(shown, `${size.width}px ${slot}`).toEqual([expected]);
    }
  }
});

test('redaction guide images load without page overflow on desktop and mobile', async ({ page }) => {
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/blur-vs-blackout-vs-delete-pdf/');

    const figures = page.locator('main figure img');
    await expect.poll(() => figures.count()).toBeGreaterThanOrEqual(3);
    for (const figure of await figures.all()) {
      await figure.scrollIntoViewIfNeeded();
      await expect.poll(() => figure.evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true);
      const dimensions = await figure.evaluate((img) => ({
        expectedRatio: Number(img.getAttribute('width')) / Number(img.getAttribute('height')),
        actualRatio: img.naturalWidth / img.naturalHeight,
      }));
      expect(dimensions.actualRatio).toBeCloseTo(dimensions.expectedRatio, 2);
    }

    const pageOverflows = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(pageOverflows, `Guide overflows the ${width}px viewport`).toBe(false);
    // The guide carries more than one comparison table, so assert each of them
    // rather than a bare getByRole('table') - that resolves to several elements
    // and fails Playwright's strict mode rather than the layout it is checking.
    const tables = page.getByRole('table');
    await expect.poll(() => tables.count()).toBeGreaterThanOrEqual(2);
    for (const table of await tables.all()) await expect(table).toBeVisible();
  }
});

// On a phone the loaded Sign/Redact card drops its frame (Workspace.module.css): the
// toolbar and each page carry their own border, and the card's 24px padding on top
// of the page gutter cost the document about 14% of the screen width (Shlomi,
// 2026-10-28). The page spans the card edge to edge; the card paints nothing.
test('gives the Sign and Redact page the full phone width inside the gutter', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const route of editorRoutes) {
    await openTool(page, route, {
      file: { name: 'phone-width.pdf', buffer: await makePdfBuffer('Phone width') },
      overlaySelector: '[class*="page-wrapper"]',
    });
    const look = await page.evaluate(() => {
      const card = document.querySelector('[data-tool-card]');
      const sheet = document.querySelector('[class*="page-wrapper"]');
      const c = card.getBoundingClientRect();
      const p = sheet.getBoundingClientRect();
      const style = getComputedStyle(card);
      return { left: p.left - c.left, right: c.right - p.right, border: style.borderLeftWidth, shadow: style.boxShadow };
    });
    expect(look.left, `${route}: page inset from the card's left edge`).toBeLessThanOrEqual(1);
    expect(look.right, `${route}: page inset from the card's right edge`).toBeLessThanOrEqual(1);
    expect(look.border, `${route}: card border`).toBe('0px');
    expect(look.shadow, `${route}: card shadow`).toBe('none');
  }
});

const boxes = (page) => page.evaluate(() => {
  const box = (el) => { const r = el.getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top + scrollY), bottom: Math.round(r.bottom + scrollY) }; };
  const grid = document.querySelector('[aria-labelledby="more-tools-heading"] ul');
  return {
    lead: box(document.querySelector('[data-guide="lead"]')),
    picks: [...document.querySelectorAll('[data-guide="pick"]')].map(box),
    also: document.querySelectorAll('[data-guide="also"] a').length,
    grid: box(grid),
  };
});

test('a tool\'s guide leads, with its two closest guides beside it on desktop and under it on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/compress/');
  const wide = await boxes(page);
  expect(wide.picks).toHaveLength(2);
  expect(wide.also).toBe(2);
  expect(wide.lead.left).toBe(wide.grid.left);
  expect(wide.picks[0].right).toBe(wide.grid.right);
  expect(wide.lead.right).toBeLessThan(wide.picks[0].left);
  expect(Math.abs(wide.lead.top - wide.picks[0].top)).toBeLessThanOrEqual(1);
  expect(Math.abs(wide.lead.bottom - wide.picks[1].bottom)).toBeLessThanOrEqual(1);

  await page.setViewportSize({ width: 390, height: 844 });
  const narrow = await boxes(page);
  expect(narrow.lead.bottom).toBeLessThan(narrow.picks[0].top);
  expect(narrow.picks[0].bottom).toBeLessThan(narrow.picks[1].top);
  for (const pick of narrow.picks) expect([pick.left, pick.right]).toEqual([narrow.lead.left, narrow.lead.right]);
});

test('a tool with one guide shows it across the whole row', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/merge/');
  const { lead, picks, also, grid } = await boxes(page);
  expect(picks).toHaveLength(0);
  expect(also).toBe(0);
  expect([lead.left, lead.right]).toEqual([grid.left, grid.right]);
});
