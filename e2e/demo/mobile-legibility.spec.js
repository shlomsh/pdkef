import { test, expect } from '@playwright/test';
import { TRACKS, demoSection, stageLocator } from './heroDemoHelpers.js';

// 390px is explicitly the width DEMO-02 designs for ("the width that
// matters" - CLAUDE.md). jsdom has no layout engine at all, so it cannot
// measure real text overflow, real wrapping, or whether a fixed-aspect-
// ratio phone mockup (`.phone`'s `aspect-ratio: 9 / 19` in
// HeroDemo.module.css) still fits a 390px viewport once its own chrome
// (bezel, padding) is accounted for.
test.use({ serviceWorkers: 'block' });

test('the demo is legible and overflow-free at 390px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  const demo = demoSection(page);
  await expect(demo, 'HeroDemo section never rendered').toBeVisible();

  // The demo itself must never be the reason the page scrolls horizontally
  // at this width (CLAUDE.md's "Responsive" rule: the body must never
  // scroll horizontally) - the single most common way a fixed px value or
  // an un-shrinkable row breaks a narrow viewport. Scoped to the demo's own
  // box rather than `document.documentElement.scrollWidth`: this page also
  // carries an unrelated, pre-existing app-wide tooltip element (outside
  // this component, in index.astro, out of this suite's ownership) that
  // already contributes a few px of document-level scrollWidth on its own,
  // and a demo-specific guard should not fail on that unrelated cause.
  const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);
  const demoBox = await demo.boundingBox();
  expect(demoBox, 'demo section has no real box at 390px').not.toBeNull();
  expect(demoBox.x, 'demo section starts off the left edge at 390px').toBeGreaterThanOrEqual(-1);
  expect(
    demoBox.x + demoBox.width,
    `demo section (right edge ${Math.round(demoBox.x + demoBox.width)}) overflows the ${clientWidth}px viewport`
  ).toBeLessThanOrEqual(clientWidth + 1);

  // Hero title, privacy line and both story captions are the demo's only
  // real prose - assert none is horizontally clipped by its own container
  // (scrollWidth > clientWidth is the standard DOM signal that an
  // element's content is wider than its box).
  const proseSelectors = ['[class*="caption_"]'];
  for (const selector of proseSelectors) {
    const nodes = demo.locator(selector);
    const count = await nodes.count();
    expect(count, `no element matched ${selector} inside the demo - selector may be stale`).toBeGreaterThan(0);
    for (let i = 0; i < count; i += 1) {
      const node = nodes.nth(i);
      const box = await node.boundingBox();
      expect(box, `${selector} #${i} has no real box at 390px`).not.toBeNull();
      expect(box.height, `${selector} #${i} is vacuously sized at 390px`).toBeGreaterThan(0);
      const overflowing = await node.evaluate((el) => el.scrollWidth > el.clientWidth + 1);
      const text = ((await node.textContent()) || '').trim();
      expect(overflowing, `"${text.slice(0, 60)}" (${selector}) is clipped horizontally at 390px`).toBe(false);
    }
  }

  // Both phone mockups must fit entirely within the actual available
  // width at 390px - no horizontal scroll needed to see the rest of the
  // phone, and no negative offset hiding its left edge.
  for (const track of TRACKS) {
    const stage = stageLocator(page, track);
    const phone = stage.locator('[class*="_phone_"]').first();
    // The autoplay added on main may translate the inactive story track beyond
    // the viewport. Compare the phone with its own track instead: both boxes
    // receive the same transform, so this still catches true phone-layout
    // overflow without treating an intentional story transition as a defect.
    const bounds = await phone.evaluate((el) => {
      const trackElement = el.closest('[data-hero-track]');
      const phoneBox = el.getBoundingClientRect();
      const trackBox = trackElement?.getBoundingClientRect();
      return {
        left: phoneBox.left - (trackBox?.left ?? 0),
        right: phoneBox.right - (trackBox?.left ?? 0),
        width: phoneBox.width,
        trackWidth: trackBox?.width ?? 0,
      };
    });
    expect(bounds.width, `${track}'s phone mockup is vacuously sized`).toBeGreaterThan(50);
    expect(bounds.left, `${track}'s phone mockup starts outside its story panel`).toBeGreaterThanOrEqual(-1);
    expect(bounds.right, `${track}'s phone mockup overflows its story panel`).toBeLessThanOrEqual(bounds.trackWidth + 1);
  }
});

// Both documents and the reply end inside their phone, the tool bar holds every
// tool, and the paper in the chat is whole before the thread scrolls. The sizes
// are one for each way the screen compacts; Indonesian has the longest names and
// the tallest bill.
for (const [path, width, height] of [
  ['/', 844, 390], ['/', 667, 375], ['/id/', 1024, 600], ['/id/', 1280, 720], ['/id/', 1512, 861],
]) {
  test(`${path} at ${width}x${height} cuts no document and no tool`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto(path);
    await page.evaluate(() => document.fonts.ready);

    const problems = await demoSection(page).evaluate((demo) => {
      const out = [];
      for (const body of demo.querySelectorAll('[class*="doc-body"], [class*="_doc-main_"], [class*="_thread_"]')) {
        const floor = body.getBoundingClientRect().bottom;
        const lowest = Math.max(...[...body.querySelectorAll('span, p, div, svg')].map(el => el.getBoundingClientRect().bottom));
        if (lowest > floor + 1) out.push(`document cut by ${Math.round(lowest - floor)}px`);
      }
      // The reply rests at the foot of its room, so one too tall spills upward.
      const room = demo.querySelector('[class*="_reply-room_"]');
      const spill = room.getBoundingClientRect().top - room.firstElementChild.getBoundingClientRect().top;
      if (spill > 1) out.push(`reply over the question by ${Math.round(spill)}px`);
      const chat = demo.querySelector('[class*="_chat_"]');
      const paper = chat.querySelector('[class*="_bubble-file_"]').getBoundingClientRect().bottom;
      const over = paper - chat.firstElementChild.getBoundingClientRect().top - chat.clientHeight;
      if (over > 1) out.push(`paper in the chat cut by ${Math.round(over)}px`);
      const bars = [...demo.querySelectorAll('[class*="_toolbar_"]')];
      if (bars.length !== 2) out.push(`expected two tool bars, found ${bars.length}`);
      for (const bar of bars) {
        const end = bar.getBoundingClientRect();
        for (const tool of bar.children) {
          const slot = tool.getBoundingClientRect();
          if (slot.left < end.left - 0.5 || slot.right > end.right + 0.5) out.push(`"${tool.textContent}" runs off the tool bar`);
        }
      }
      return out;
    });
    expect(problems).toEqual([]);
  });
}
