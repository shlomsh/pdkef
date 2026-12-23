import { test, expect } from '@playwright/test';

// PDK-218: once the window had changed height, Chrome kept drawing the O of "Open source" from the
// old height, over its "p", while every number the page reports was right. So this looks at the
// pixels, and scrolls with the wheel: a scripted jump draws it correctly.
const TALL = { width: 1512, height: 861 };
const SHORT = { width: 1512, height: 761 };

// How far down "Open source" stands lit and still, as a share of the story's pin (theOTimeline.ts).
const OPEN_SOURCE = 0.4;

async function wheelToOpenSource(page) {
  const target = await page.evaluate((share) => {
    const story = document.querySelector('.the-o').getBoundingClientRect();
    return Math.round(story.top + window.scrollY + (story.height - window.innerHeight) * share);
  }, OPEN_SOURCE);
  await page.mouse.move(700, 400);
  for (let at = await page.evaluate(() => window.scrollY); at !== target;) {
    const step = Math.max(-700, Math.min(700, target - at));
    await page.mouse.wheel(0, step);
    at += step;
    await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(at);
  }
  await expect(page.locator('.b4 .o-word')).toHaveCSS('opacity', '1');
}

const dueO = (page) => page.locator('.b4 .o-ring').evaluate((el) => {
  const { left, top, bottom, width } = el.getBoundingClientRect();
  return { left, top, bottom, width };
});

// The box of the light pixels around the place the O is due, read from what was painted. The clip
// stops short of the "p" beside it and of the line under it.
async function drawnO(page, due) {
  const clip = { x: Math.round(due.left) - 20, y: Math.round(due.top) - 60, width: Math.round(due.width) + 20, height: Math.round(due.bottom - due.top) + 80 };
  const png = await page.screenshot({ clip, scale: 'css' });
  return page.evaluate(async ({ base64, clip }) => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: 'image/png' }));
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    const box = { left: Infinity, top: Infinity, bottom: -Infinity };
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] < 150) continue;
      const [x, y] = [clip.x + ((i / 4) % bitmap.width), clip.y + Math.floor(i / 4 / bitmap.width)];
      box.left = Math.min(box.left, x);
      box.top = Math.min(box.top, y);
      box.bottom = Math.max(box.bottom, y + 1);
    }
    return box;
  }, { base64: png.toString('base64'), clip });
}

test('the O lands in "Open source" after the window has changed height', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  for (const [name, size] of [['grown', TALL], ['shrunk', SHORT]]) {
    await page.setViewportSize(size);
    await wheelToOpenSource(page);
    const due = await dueO(page);
    const drawn = await drawnO(page, due);
    for (const edge of ['left', 'top', 'bottom']) {
      expect.soft(Math.abs(drawn[edge] - due[edge]), `${name}: the O's ${edge} is drawn at ${drawn[edge]}, due at ${due[edge]}`).toBeLessThanOrEqual(1.5);
    }
  }
});
