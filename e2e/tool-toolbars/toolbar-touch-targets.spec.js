import { test, expect } from '@playwright/test';
import { makePdfBuffer as buildPdf } from '../support/pdf.js';
import { openTool as openSharedTool } from '../support/tool.js';

// 44 CSS px is the touch-target minimum WCAG 2.5.5 (AAA) and Apple's HIG both
// settle on, and the value `--btn-min-size` encodes in SignToolbar.module.css -
// the CSS module Sign and Redact's main toolbar both share.
const MIN_TARGET = 44;

const makePdfBuffer = () => buildPdf(null, { title: false, lines: [{ text: 'Toolbar target-size fixture' }] });

const openTool = async (page, toolPath, fixtureName) => {
  await openSharedTool(page, toolPath, { file: { name: fixtureName, buffer: await makePdfBuffer() }, expectToolbar: true });
};

// Reads the rendered rect of every top-level toolbar control, grouped into the
// rows they wrapped onto. Some controls are a bare <button>, others are a
// <div class=dropdown> wrapping the popover trigger — the two used to size
// differently, which is half the point here.
async function readToolbar(page) {
  return page.evaluate(() => {
    const toolbar = document.querySelector('[role="toolbar"]');
    const toolbarRect = toolbar.getBoundingClientRect();
    // Not every control is a <button> or wraps one: Sign's Feedback control was
    // once a bare link, and reading only buttons made
    // this helper silently DROP it, so a real 4+4+2 wrap was reported as 4+3+2 -
    // a wrong shape, from a row the helper could not see. Take the child itself
    // whenever it is already a control, and only reach inside for wrappers.
    const controls = [...toolbar.children]
      .map((child) => (child.tagName === 'BUTTON' || child.tagName === 'A' ? child : child.querySelector('button, a')))
      .filter((button) => button && button.offsetParent !== null)
      .map((button) => {
        const rect = button.getBoundingClientRect();
        return {
          name: button.textContent.trim() || button.title,
          width: rect.width,
          height: rect.height,
          top: Math.round(rect.top),
          left: rect.left,
          right: rect.right,
        };
      });

    const byTop = new Map();
    for (const control of controls) {
      if (!byTop.has(control.top)) byTop.set(control.top, []);
      byTop.get(control.top).push(control);
    }
    const rows = [...byTop.values()].map((row) => ({
      count: row.length,
      leadGap: row[0].left - toolbarRect.left,
      trailGap: toolbarRect.right - row[row.length - 1].right,
    }));

    return { viewportWidth: window.innerWidth, controls, rows };
  });
}

// The two tools take different branches of the same shared module: Sign
// counts twelve controls and takes --controls-per-row:6, Redact counts nine
// and takes 5 (the counted set skips, where a
// Share button exists, the desktop-only Download). Both tools' widths were
// picked the same way: narrow enough to force wrapping, one step below the
// shared 920px icon-only breakpoint for the single/double-row case.
// A wrap case carries what its split must be: balanced to within one control per row, or a pinned split.
const balanced = (width) => ({ width, split: /^\d+(\+\d+)*$/, maxSpread: 1 });
const pinned = (width, split, maxSpread) => ({ width, split: new RegExp(`^${split.replaceAll('+', '\\+')}$`), maxSpread });
const tools = [
  // Measured 2026-09-20, headless Chromium, after the History control came
  // out; widths moved 2026-10-28 when the loaded card dropped its frame below
  // 768px, which gave the toolbar 50px more box (the viewport less 62.8px in
  // this band, 46.8px on a phone). Re-measured 2026-11-12 for SIGN-49's ghost
  // row, macOS Chromium, in 1px steps with Share absent (this spec stubs none,
  // so eleven controls): one line down to 595px, 6+5 from 594px to 335px, and
  // 4+4+3 from 334px to 301px. 594 is the top end of the wrapped band (it
  // stranded one control, 10+1, until the eleven-control rule moved from 531px to
  // 532px, where the comment above it says they stop fitting) and 334 the first
  // 4+4+3 width; 320, 360, 390, 430 and 500 sit between.
  { name: 'Sign', path: '/sign/?next=0', fixture: 'sign-toolbar-e2e.pdf', wrapCases: [320, 334, 360, 390, 430, 500, 593, 594].map(balanced) },
  // RED-31 made it eleven (Peek joined) and Clear twelve (2026-12-31), so 300-320px packs 4+4+4.
  // RED-02 made Redact ten controls (Find joined). At 300-320px the 44px touch
  // floor caps a line at four, and ten can only pack 4+4+2 there (the comment
  // above the 251px rule in SignToolbar.module.css works through why 4+3+3 is
  // unreachable). Shlomi chose that split over moving or hiding Find
  // (2026-09-27), so those widths pin it exactly: a lone stranded control
  // still fails.
  { name: 'Redact', path: '/redact', fixture: 'redact-toolbar-e2e.pdf', wrapCases: [pinned(300, '4+4+4', 0), pinned(320, '4+4+4', 0), balanced(340)] },
];

// The two viewports below the 920px icon-only breakpoint where every control's
// size is checked: one wide enough for a single row, one narrow enough to wrap.
const SIZE_WIDTHS = [700, 390];

async function measureAt(page, width) {
  await page.setViewportSize({ width, height: 900 });
  const measured = await readToolbar(page);
  expect(measured.viewportWidth, `measured at ${width}px`).toBe(width);
  return measured;
}

for (const tool of tools) {
  test.describe(`${tool.name} toolbar touch targets`, () => {
    // jsdom has no layout, so only a real browser can prove the rendered rects.
    test(`keeps icon-only controls at least ${MIN_TARGET}px and equal, and wraps into evenly filled rows`, async ({ page }) => {
      await page.setViewportSize({ width: SIZE_WIDTHS[0], height: 900 });
      await openTool(page, tool.path, tool.fixture);

      for (const width of SIZE_WIDTHS) {
        await test.step(`every control's size at ${width}px`, async () => {
          const { controls, rows } = await measureAt(page, width);
          expect(controls.length, `controls at ${width}px`).toBeGreaterThan(5);

          for (const control of controls) {
            expect(
              control.width,
              `At ${width}px "${control.name}" is ${control.width}px wide, below the ${MIN_TARGET}px touch target`,
            ).toBeGreaterThanOrEqual(MIN_TARGET);
            expect(
              control.height,
              `At ${width}px "${control.name}" is ${control.height}px tall, below the ${MIN_TARGET}px touch target`,
            ).toBeGreaterThanOrEqual(MIN_TARGET);
          }

          // Icon-only controls all carry the same content, so any difference in
          // rendered width is a layout bug, not a design choice. The dropdown
          // wrappers used to land ~13px narrower than the buttons beside them.
          const widths = controls.map((control) => control.width);
          const spread = Math.max(...widths) - Math.min(...widths);
          expect(
            spread,
            `At ${width}px toolbar controls differ in width by ${spread}px: ${controls
              .map((control) => `${control.name}=${control.width}`)
              .join(', ')}`,
          ).toBeLessThanOrEqual(1);

          // Each wrapped line is centred on its own, so a short final row reads as
          // deliberate instead of stranded against the leading edge. This is the
          // part grid could not do - its rows share one set of columns.
          for (const [index, row] of rows.entries()) {
            expect(
              Math.abs(row.leadGap - row.trailGap),
              `At ${width}px row ${index + 1} (${row.count} controls) is off-centre: ${row.leadGap}px before, ${row.trailGap}px after`,
            ).toBeLessThanOrEqual(1);
          }
        });
      }

      // Flex packs greedily left to right, so without the per-line cap in
      // SignToolbar.module.css these widths strand one or two controls on a line
      // of their own (390px used to give 6+3, 500px gave 8+1, for Sign's control
      // count - Redact's own widths were found the same way against its own,
      // smaller control count).
      for (const { width, split, maxSpread } of tool.wrapCases) {
        await test.step(`splits into evenly filled rows at ${width}px`, async () => {
          const { rows } = await measureAt(page, width);
          expect(rows.length, `rows at ${width}px`).toBeGreaterThan(1);

          const counts = rows.map((row) => row.count);
          expect(counts.join('+'), `The split chosen at ${width}px`).toMatch(split);
          expect(
            Math.max(...counts) - Math.min(...counts),
            `Rows are unbalanced at ${width}px: ${counts.join('+')}`,
          ).toBeLessThanOrEqual(maxSpread);

          // No row may spill past the toolbar it sits in.
          for (const row of rows) {
            expect(row.leadGap, `space before a row at ${width}px`).toBeGreaterThanOrEqual(0);
            expect(row.trailGap, `space after a row at ${width}px`).toBeGreaterThanOrEqual(0);
          }
        });
      }
    });
  });
}
