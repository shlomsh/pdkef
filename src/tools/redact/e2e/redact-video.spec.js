import { test, expect } from '@playwright/test';
import { waitForIsland } from '../../../../e2e/support/tool.js';

/** The poster is there, and its file loads. */
async function expectPoster(cover) {
  const poster = cover.locator('img');
  await expect(poster).toHaveCount(1);
  await expect.poll(() => poster.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
}

/** Scrolls to a share of the story's pin. */
const toShare = (page, share) => page.evaluate((at) => {
  const track = document.querySelector('.rs-track');
  const stage = document.querySelector('.rs-stage');
  window.scrollTo({ top: track.getBoundingClientRect().top + scrollY - parseFloat(getComputedStyle(stage).top) + (track.offsetHeight - stage.offsetHeight) * at, behavior: 'instant' });
}, share);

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

  // In the night the button is behind the picture and takes no press.
  await toShare(page, 0.1);
  await expect(watch).toHaveCSS('pointer-events', 'none');
  await expect(page.locator('.rs-stage')).toHaveCSS('position', 'sticky');

  // From the keyboard, reaching the button brings its scene.
  await watch.focus();
  await expect(watch).toHaveCSS('pointer-events', 'auto');
  await expect(watch).toBeInViewport();

  await toShare(page, WHILE_IT_PLAYS);
  await expectPoster(screen);
  await expect.poll(() => screen.locator('video').evaluate((v) => !v.paused && v.currentTime > 0)).toBe(true);
  expect(playerRequests).toEqual([]);

  // Offline, the button says why it does nothing. The night's switch and Wi-Fi are the real ones:
  // on a computer it is a Wi-Fi switch, on until the Wi-Fi goes.
  const signal = page.locator('.rs-w3');
  const switchOn = page.locator('.rs-switch-on');
  await expect(signal).toHaveCSS('opacity', '1');
  await expect(switchOn).toHaveCSS('opacity', '1');
  await page.context().setOffline(true);
  await expect(screen.getByRole('button', { name: /^The demo video needs Wi-Fi/ })).toBeVisible();
  await expect(signal).toHaveCSS('opacity', '0.2');
  await expect(switchOn).toHaveCSS('opacity', '0');
  await page.context().setOffline(false);
  await expect(signal).toHaveCSS('opacity', '1');

  // Pressed from the night, where it still has the keyboard, it never plays unseen.
  await watch.focus();
  await toShare(page, 0.1);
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

// PDK-266: nobody can turn their Wi-Fi off from a page, so the switch says where theirs is, and the
// way on to the tool is right there.
test('the night answers a press on the switch, and its button opens the file picker', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 560 }); // short: the hint has the least room under the switch
  await page.goto('/redact/');
  await waitForIsland(page);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  const go = page.locator('.rs-go');
  const flip = page.locator('.rs-switch');

  // Offline before the scroll gets to "It still works.": the way on is there, and a pressed switch stays in its pill.
  await toShare(page, 5 / 76);
  await expect(go).toHaveCSS('opacity', '0');
  await page.context().setOffline(true);
  await expect(page.getByRole('heading', { name: /Now open a PDF/ })).toBeVisible();
  await expect(go).toHaveCSS('opacity', '1');
  await expect(go).toHaveCSS('pointer-events', 'auto');
  await flip.click({ force: true });
  expect(await flip.evaluate((button) => {
    const knob = button.querySelector('.rs-knob');
    for (const animation of knob.getAnimations()) {
      if (animation instanceof CSSTransition) animation.finish();
      else if (!(animation instanceof CSSAnimation)) { animation.pause(); animation.currentTime = 173; }
    }
    const [pill, dot] = [button, knob].map((el) => el.getBoundingClientRect());
    return dot.left >= pill.left && dot.right <= pill.right;
  })).toBe(true);
  await page.context().setOffline(false);

  await toShare(page, 0.2);
  await expect(page.getByRole('heading', { name: /^Turn off your Wi-Fi/ })).toBeVisible();
  await page.getByRole('button', { name: 'Show me how to go offline' }).click();
  const hint = page.locator('.rs-hint');
  await expect(hint).toHaveText(/^This one's yours to flip\./);
  await expect(hint).toBeInViewport({ ratio: 1 });

  const chooser = page.waitForEvent('filechooser');
  await go.focus();
  await page.keyboard.press('Enter');
  await chooser;
  await expect(page.locator('#app')).toBeInViewport();
  await expect(page.locator('#app :focus')).toHaveCount(1); // the next Tab carries on in the tool, not down in the story
});

// The short clip is the site's own, so it plays with the Wi-Fi off, as the night just asked for.
test('the clip on the seat plays offline once the night has been seen', async ({ page }) => {
  await page.goto('/redact/');
  await toShare(page, 0.1);
  const clip = page.locator('.rs-clip');
  await expect.poll(() => clip.evaluate((v) => v.readyState)).toBeGreaterThan(0);
  await page.context().setOffline(true);
  await toShare(page, WHILE_IT_PLAYS);
  await expect(clip).toBeVisible();
  await expect.poll(() => clip.evaluate((v) => !v.paused && v.currentTime > 0)).toBe(true);
  // Round the loop: nothing is asked of the network again.
  await clip.evaluate((v) => { v.currentTime = v.duration - 0.2; });
  await expect.poll(() => clip.evaluate((v) => !v.paused && v.currentTime > 0.1 && v.currentTime < v.duration / 2)).toBe(true);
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

// The same video, offered to someone new from the first screen's last row (PDK-267).
test('the first screen offers the video in a dialog that loads it only on press', async ({ page }) => {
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
  await page.locator('[data-tool-page] [data-hero-demo] astro-island:not([ssr]) [data-video-offer="start"]').waitFor();
  const offer = page.getByRole('button', { name: 'Watch the demo 1:16' });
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

// Google renders a page in a very tall window and never scrolls. A video it finds there is reported as one
// that "isn't on a watch page", so the clip exists only once somebody has scrolled.
test('the story has no video element until someone scrolls', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 6000 });
  await page.goto('/redact/', { waitUntil: 'load' });
  // The story's script has run: it measures the stage just before its first pass over the scroll.
  await page.waitForFunction(() => document.querySelector('[data-redact-story]').style.getPropertyValue('--rs-fit') !== '');
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await expect(page.locator('video')).toHaveCount(0);

  await toShare(page, 0.1);
  await expect(page.locator('.rs-clip')).toHaveCount(1);
});

// PDK-311: a browser can hold an older copy of the page than the script, from when the clip stood
// outside a template. The story is a decoration and bundled with the tool, so it must not stop it.
test('the tool starts when the page is older than the story script', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  let templates = 0;
  await page.route('**/redact/', async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(/<template>(<video class="rs-clip"[\s\S]*?<\/video>)<\/template>/, (_, video) => { templates += 1; return video; });
    await route.fulfill({ response, body });
  });
  await page.goto('/redact/');
  await waitForIsland(page);
  expect(templates).toBe(1);
  expect(errors).toEqual([]);
});
