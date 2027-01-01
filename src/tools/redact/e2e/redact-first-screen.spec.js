import { test, expect } from '@playwright/test';
import { waitForIsland } from '../../../../e2e/support/tool.js';

const PROMISE = 'Sensitive file? It never leaves your device.';
const outline = (page) => page.locator('h1, h2, h3').allTextContents();

// The A/B test of the first screen (firstScreenTest.ts). Only a build shows it: its script and style must pass the CSP.
for (const [name, viewport] of [['computer', { width: 1366, height: 640 }], ['phone', { width: 390, height: 664 }]]) {
  test(`the device first screen says the file stays, draws it in the ${name}, and keeps every way in`, async ({ page }) => {
    await page.route('https://www.youtube-nocookie.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '<title>player</title>' }));
    await page.addInitScript(() => {
      window.__cspViolations = [];
      document.addEventListener('securitypolicyviolation', (e) => window.__cspViolations.push(e.blockedURI));
    });
    await page.setViewportSize(viewport);

    await page.goto('/redact/');
    await expect(page.getByText(PROMISE)).toBeHidden();
    await expect(page.locator('[data-device-bar]')).toBeHidden();
    const before = await outline(page);

    await page.goto('/redact/?first-screen=device');
    await waitForIsland(page);
    for (const seen of [page.getByText(PROMISE), page.getByRole('link', { name: 'See how we compare with the big PDF sites' }), page.locator('h1'), page.locator('#app [data-pick-row] label')]) {
      await expect(seen).toBeInViewport({ ratio: 1 });
    }
    expect(await outline(page)).toEqual(before);
    const [screen, letter] = await Promise.all(['[data-device-screen]', '[data-letter-paper]'].map((at) => page.locator(at).boundingBox()));
    expect(letter.x).toBeGreaterThan(screen.x);
    expect(letter.x + letter.width).toBeLessThan(screen.x + screen.width);
    expect(letter.y).toBeGreaterThan(screen.y);

    const demo = page.getByRole('button', { name: 'Watch the demo' });
    await demo.click();
    await expect(page.getByRole('dialog').locator('iframe')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Try a practice letter' }).click();
    await expect(page.locator('[data-tool-shell]').first()).toBeVisible();
    await expect(page.getByText(PROMISE)).toBeHidden();
    expect(await page.evaluate(() => window.__cspViolations)).toEqual([]);
  });
}
