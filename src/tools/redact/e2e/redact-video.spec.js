import { test, expect } from '@playwright/test';
import { waitForIsland } from '../../../../e2e/support/tool.js';

/** The poster and the logo laid over it: both load, and the logo keeps its round disc. */
async function expectCover(cover) {
  const pictures = cover.locator('img');
  await expect(pictures).toHaveCount(2);
  await expect.poll(() => pictures.evaluateAll((imgs) => imgs.every((img) => img.naturalWidth > 0))).toBe(true);
  const { width, height } = await pictures.nth(1).boundingBox();
  expect(Math.abs(width - height)).toBeLessThan(1);
}

// SEO-59: the video plays in place. Nothing reaches the player's host before a press, and
// the frame passes this page's CSP after one, which astro dev cannot show.
test('the Redact video reaches its host only on press, and its frame passes the CSP', async ({ page }) => {
  const playerRequests = [];
  await page.route('https://www.youtube-nocookie.com/**', (route) => {
    playerRequests.push(route.request().url());
    return route.fulfill({ contentType: 'text/html', body: '<title>player</title>' });
  });
  await page.addInitScript(() => {
    window.__cspViolations = [];
    document.addEventListener('securitypolicyviolation', (e) => window.__cspViolations.push(e.blockedURI));
  });

  await page.goto('/redact/');
  const video = page.locator('[data-tool-video]');
  await video.scrollIntoViewIfNeeded();
  await expectCover(video);
  expect(playerRequests).toEqual([]);
  // The button lies over the whole poster, so any background of its own hides the picture.
  await expect(video.getByRole('button', { name: /^Play/ })).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');

  const playerResponded = page.waitForResponse('https://www.youtube-nocookie.com/**');
  await video.getByRole('button', { name: /^Play/ }).click();
  await expect(video.locator('iframe')).toBeVisible();
  // A browser draws a border on every iframe, and this site has no reset to take it off.
  await expect(video.locator('iframe')).toHaveCSS('border-top-width', '0px');
  await playerResponded;
  expect(playerRequests).toHaveLength(1);
  expect(await page.evaluate(() => window.__cspViolations)).toEqual([]);
});

test('the home video is a card after The O, and plays in place', async ({ page }) => {
  await page.route('https://www.youtube-nocookie.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '<title>player</title>' }));
  await page.goto('/');
  const card = page.locator('[data-home-video]');
  await card.scrollIntoViewIfNeeded();
  await expectCover(card);
  await card.getByRole('button', { name: /^Play/ }).click();
  await expect(card.locator('iframe')).toBeVisible();
});

// The same video, offered inside the tool to someone new.
test('the empty sheet offers the video in a dialog that loads it only on press', async ({ page }) => {
  const playerRequests = [];
  await page.route('https://www.youtube-nocookie.com/**', (route) => {
    playerRequests.push(route.request().url());
    return route.fulfill({ contentType: 'text/html', body: '<title>player</title>' });
  });
  await page.addInitScript(() => {
    window.__cspViolations = [];
    document.addEventListener('securitypolicyviolation', (e) => window.__cspViolations.push(e.blockedURI));
  });

  await page.goto('/redact/');
  await waitForIsland(page);
  const offer = page.locator('[data-video-offer="start"]');
  await expect(offer).toBeVisible();
  expect(playerRequests).toEqual([]);

  const playerResponded = page.waitForResponse('https://www.youtube-nocookie.com/**');
  await offer.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('iframe')).toBeVisible();
  await playerResponded;
  expect(playerRequests).toHaveLength(1);
  expect(await page.evaluate(() => window.__cspViolations)).toEqual([]);

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(offer).toBeFocused();
});
