import { test, expect } from '@playwright/test';
import { scrollStory, stageLocator } from './heroDemoHelpers.js';
import { ownAppTime, passAppTime } from '../support/appTime.js';

test.use({ serviceWorkers: 'block' });

test('the visible demo plays without scrolling, scroll scrubs it, and story two arrives as a panel', async ({ page }) => {
  await ownAppTime(page);
  await page.goto('/');

  const signStage = stageLocator(page, 'sign');
  await expect.poll(() => signStage.evaluate(el => el.style.getPropertyValue('--p-track'))).not.toBe('');

  const { scrollY, progress } = await signStage.evaluate(el => ({
    scrollY: window.scrollY,
    progress: Number(el.style.getPropertyValue('--p-track')),
  }));
  // Page time, not a sleep: 700ms of the demo's own frames, in which the page must not scroll.
  await passAppTime(page, 700);
  await expect.poll(() => signStage.evaluate(el => Number(el.style.getPropertyValue('--p-track')))).toBeGreaterThan(progress + 0.005);
  expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);

  // At the handoff, the old complete panel is pushed left while the next
  // complete panel enters from the right. This deliberately rules out the
  // former same-place fade between two unrelated demos.
  // Exercise the two track endpoints directly. The following live scrub
  // check verifies ScrollDriver's timeline; splitting that concern from this
  // geometry guard avoids sampling a coalesced programmatic scroll mid-frame.
  const handoff = await page.evaluate(() => {
    // ScrollDriver updates this property once per animation frame. Keep the
    // override and measurement in one task so the test observes its explicit
    // endpoints rather than a subsequent autoplay frame.
    document.querySelector('[data-hero-track="sign"]')?.style.setProperty('--story-slide', '-100%');
    document.querySelector('[data-hero-track="blur"]')?.style.setProperty('--story-slide', '100%');
    const root = document.querySelector('[data-home-demo]')?.getBoundingClientRect();
    const sign = document.querySelector('[data-hero-track="sign"]')?.getBoundingClientRect();
    const blur = document.querySelector('[data-hero-track="blur"]')?.getBoundingClientRect();
    if (!root || !sign || !blur) throw new Error('demo tracks are missing');
    // PDK-183: nothing cuts a phone inside the page. The clip is open to the window's edge, the parked
    // panel stays off the launcher, and the outgoing phone has faded before it would reach it.
    const launcher = document.querySelector('.workspace-launcher').getBoundingClientRect();
    let covered = 0;
    for (let x = 0.1; x < 1; x += 0.2) for (let y = 0.1; y < 1; y += 0.2) {
      if (document.elementFromPoint(launcher.left + launcher.width * x, launcher.top + launcher.height * y)?.closest('[data-home-demo]')) covered += 1;
    }
    const sideways = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    document.querySelector('[data-hero-track="sign"]').style.setProperty('--story-slide', '-40%');
    const phone = document.querySelector('[data-hero-track="sign"] [class*="phone"]');
    return {
      rootLeft: root.left, width: root.width, signLeft: sign.left, blurLeft: blur.left,
      covered, sideways, outgoing: Number(getComputedStyle(phone).opacity),
      clip: getComputedStyle(document.querySelector('[data-home-demo]')).overflowX,
    };
  });
  expect(handoff.clip, 'the demo column cuts whatever slides past it').toBe('visible');
  expect(handoff.covered, 'the parked story covers the launcher').toBe(0);
  expect(handoff.sideways, 'the parked story widens the page').toBeLessThanOrEqual(0);
  expect(handoff.outgoing, 'the outgoing phone is still visible beside the launcher').toBe(0);
  expect(handoff.signLeft).toBeLessThan(handoff.rootLeft - handoff.width * 0.45);
  expect(handoff.blurLeft).toBeGreaterThan(handoff.rootLeft + handoff.width * 0.45);

  // Page scrolling jumps to a precise moment and temporarily owns the clock.
  await scrollStory(page, 'blur', 0.15);
  await expect.poll(() => stageLocator(page, 'blur').evaluate(el => Number(el.style.getPropertyValue('--p-track')))).toBeCloseTo(0.15, 2);
});
