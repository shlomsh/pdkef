import { test, expect } from '@playwright/test';
import { waitForIsland } from '../../../../e2e/support/tool.js';

/** The poster is there, and its file loads. */
async function expectPoster(cover) {
  const poster = cover.locator('img');
  await expect(poster).toHaveCount(1);
  await expect.poll(() => poster.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
}

const WHILE_IT_PLAYS = 33 / 76; // redactStoryTimeline.ts: between `play` and `back`

// SEO-59, PDK-266: the video plays on the seat screen of the scroll story. Nothing reaches the
// player's host before a press, and the frame passes this page's CSP after one, which astro dev
// cannot show. The story's own style and script pass it too, or the stage would not pin.
test('the Redact story plays its video on press only, inside the CSP', async ({ page }) => {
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
  const screen = page.locator('[data-tool-video]');
  const watch = screen.getByRole('button', { name: /^Watch how it works/ });
  const toShare = (share) => page.evaluate((at) => {
    const track = document.querySelector('.rs-track');
    const stage = document.querySelector('.rs-stage');
    window.scrollTo({ top: track.getBoundingClientRect().top + scrollY - parseFloat(getComputedStyle(stage).top) + (track.offsetHeight - stage.offsetHeight) * at, behavior: 'instant' });
  }, share);

  // In the night the button is behind the picture and takes no press.
  await toShare(0.1);
  await expect(watch).toHaveCSS('pointer-events', 'none');
  await expect(page.locator('.rs-stage')).toHaveCSS('position', 'sticky');

  // From the keyboard, reaching the button brings its scene.
  await watch.focus();
  await expect(watch).toHaveCSS('pointer-events', 'auto');
  await expect(watch).toBeInViewport();

  await toShare(WHILE_IT_PLAYS);
  await expectPoster(screen);
  await expect.poll(() => screen.locator('video').evaluate((v) => !v.paused && v.currentTime > 0)).toBe(true);
  expect(playerRequests).toEqual([]);

  // Offline, the button says why it does nothing. The night's switch and Wi-Fi are the real ones.
  const signal = page.locator('.rs-w3');
  const switchOn = page.locator('.rs-switch-on');
  await expect(signal).toHaveCSS('opacity', '1');
  await expect(switchOn).toHaveCSS('opacity', '0');
  await page.context().setOffline(true);
  await expect(screen.getByRole('button', { name: /^This one needs Wi-Fi/ })).toBeVisible();
  await expect(signal).toHaveCSS('opacity', '0.2');
  await expect(switchOn).toHaveCSS('opacity', '1');
  await page.context().setOffline(false);
  await expect(signal).toHaveCSS('opacity', '1');

  // Pressed from the night, where it still has the keyboard, it never plays unseen.
  await watch.focus();
  await toShare(0.1);
  const playerResponded = page.waitForResponse('https://www.youtube-nocookie.com/**');
  await page.keyboard.press('Enter');
  await expect(page.locator('.rs-film')).toHaveCSS('opacity', '0');
  await expect(screen.locator('iframe')).toBeVisible();
  await expect(screen.locator('iframe')).toHaveCSS('border-top-width', '0px');
  await expect(screen.locator('video')).toHaveCount(0);
  await playerResponded;
  expect(playerRequests).toHaveLength(1);
  expect(await page.evaluate(() => window.__cspViolations)).toEqual([]);
});

test('the home video is a card after The O, and plays in place', async ({ page }) => {
  await page.route('https://www.youtube-nocookie.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '<title>player</title>' }));
  await page.goto('/');
  const card = page.locator('[data-home-video]');
  await card.scrollIntoViewIfNeeded();
  await expectPoster(card);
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
