import { test, expect } from '@playwright/test';

// A build reads the pinned notes from the store only when it has the token, so CI builds a board with the
// stars alone while production builds one with up to 45 papers, far taller. The home card must fit the laptop
// band either way, so this gives the board papers of its own: the island's props are rewritten in the page's
// HTML, the same data the build would have baked in.

const WORDS = 'A note a person agreed to show, long enough to fold on the paper once the words run past the lines it has. '.repeat(3);
const TOOLS = ['merge', 'sign', 'redact', 'compress'];
const notes = (n) => Array.from({ length: n }, (_, i) => [0, {
  tool: [0, TOOLS[i % TOOLS.length]],
  stars: [0, 5 - (i % 2)],
  ...(i % 3 === 0 ? { comment: [0, WORDS], place: [0, 'Nakuru, Kenya'] } : { country: [0, 'KE'] }),
  day: [0, '2026-11-0' + (1 + (i % 9))],
}]);

async function withNotes(page, n) {
  await page.route('**/', async (route) => {
    const res = await route.fetch();
    // The island is found by its props, not its file: a build may bundle it into a shared chunk.
    const html = (await res.text()).replace(/(<astro-island[^>]*?props=")([^"]*)(")/g, (whole, a, props, z) => {
      const parsed = JSON.parse(props.replaceAll('&quot;', '"'));
      if (!('notes' in parsed && 'byLine' in parsed)) return whole;
      parsed.notes = [1, notes(n)];
      return a + JSON.stringify(parsed).replaceAll('"', '&quot;') + z;
    });
    await route.fulfill({ response: res, body: html });
  });
}

/** The card stays pinned, clear of the home bar above it and the footer below. */
async function expectFits(card) {
  await expect(card).not.toHaveAttribute('data-stack-overflow', '');
  const gaps = await card.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return {
      top: r.top - document.querySelector('[data-home-bar]').getBoundingClientRect().bottom,
      bottom: document.querySelector('.card-stack footer').getBoundingClientRect().top - r.bottom,
    };
  });
  expect(gaps.top).toBeGreaterThanOrEqual(15);
  expect(gaps.bottom).toBeGreaterThanOrEqual(15);
}

test('the rating board card, with nine notes, fits the laptop band like its neighbours', async ({ page }) => {
  await withNotes(page, 9);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  const card = page.locator('.card-stack .board.card-reveal');
  await expect(card.locator('ul > li')).toHaveCount(9);
  await card.evaluate((el) => {
    const nav = document.querySelector('[data-home-bar]').getBoundingClientRect().height;
    window.scrollTo(0, el.getBoundingClientRect().top + scrollY - nav - 16);
  });
  await expectFits(card);
});

// PDK-223: only a browser can say that the fourth column peeks, that the strip is what moves (never the page
// sideways), and that the wheel over the papers still scrolls the page.
test('the papers go sideways inside the board, with the next column peeking', async ({ page }) => {
  await withNotes(page, 27);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  const card = page.locator('.card-stack .board.card-reveal');
  const strip = card.locator('ul');
  await expect(card.locator('ul > li')).toHaveCount(27);
  await card.evaluate((el) => {
    const nav = document.querySelector('[data-home-bar]').getBoundingClientRect().height;
    window.scrollTo(0, el.getBoundingClientRect().top + scrollY - nav - 16);
  });
  // The arrows are a row more than nine notes had: the card still fits.
  await expectFits(card);
  const view = await strip.boundingBox();
  const fourth = await card.locator('ul > li').nth(9).boundingBox();
  expect(fourth.x).toBeLessThan(view.x + view.width - 8);
  expect(fourth.x + fourth.width).toBeGreaterThan(view.x + view.width);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  // The card's frame is what cuts the peeking column, not an edge in mid-air.
  const inner = (el) => { const r = el.getBoundingClientRect(); return { left: r.left + el.clientLeft, right: r.right - el.clientLeft }; };
  expect(view.x + view.width).toBeCloseTo((await card.evaluate(inner)).right, 0);

  await card.getByRole('button', { name: 'Next notes' }).click();
  await expect(card.getByRole('button', { name: 'Previous notes' })).toBeEnabled();
  await expect.poll(async () => (await card.locator('ul > li').nth(9).boundingBox()).x).toBeLessThan(view.x + 60);

  const y = await page.evaluate(() => scrollY);
  await page.mouse.move(view.x + view.width / 2, view.y + view.height / 2);
  await page.mouse.wheel(0, 200);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(y + 100);

  // On a phone the frame cuts both sides, and the five stars have a row of their own, never squeezed.
  await page.setViewportSize({ width: 390, height: 844 });
  const phone = await strip.boundingBox();
  const frame = await card.evaluate(inner);
  expect(phone.x).toBeCloseTo(frame.left, 0);
  expect(phone.x + phone.width).toBeCloseTo(frame.right, 0);
  const rate = await card.locator('ul > li').first().evaluate((li) => {
    const stars = getComputedStyle(li.querySelector('svg'));
    // Layout sizes, so the drop-in and the tilt do not count. A star is 17.6 of the drawing's 120 by 24.
    const star = 17.6 * Math.min(parseFloat(stars.width) / 120, parseFloat(stars.height) / 24);
    const time = li.querySelector('time');
    return { star, under: getComputedStyle(time.parentElement).flexDirection === 'column' };
  });
  expect(rate.star).toBeGreaterThanOrEqual(11);
  expect(rate.under).toBe(true);

  // A paper wholly on screen has settled: none waits, faded, for more of the strip to scroll in.
  await strip.evaluate((el) => window.scrollTo({ top: el.getBoundingClientRect().top + scrollY - 250, behavior: 'instant' }));
  await expect.poll(() => strip.evaluate((el) => [...el.children]
    .filter((li) => li.offsetLeft - el.offsetLeft < el.clientWidth / 2 && li.getBoundingClientRect().bottom < innerHeight)
    .map((li) => Number(getComputedStyle(li).opacity))
    .reduce((least, o) => Math.min(least, o), 2))).toBe(1);
});
