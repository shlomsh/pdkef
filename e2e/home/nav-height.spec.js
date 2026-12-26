import { test, expect } from '@playwright/test';

// --home-nav-height (HomePageLayout.astro) is AppBar.astro's h-14 row plus its
// hairline, and the home page gives [data-home-bar] that height, so the value
// holds on every screen without measuring the bar. A script used to measure it
// and write it back, which restyled the whole page during startup. This guard
// fails if the two drift apart.
test.use({ serviceWorkers: 'block' });

async function resolvedNavHeight(page) {
  return page.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.position = 'absolute';
    probe.style.visibility = 'hidden';
    probe.style.height = 'var(--home-nav-height)';
    document.body.appendChild(probe);
    const height = probe.getBoundingClientRect().height;
    probe.remove();
    return height;
  });
}

for (const [width, height] of [[1280, 720], [390, 844]]) {
  test(`--home-nav-height matches [data-home-bar]'s rendered height at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');

    const bar = page.locator('[data-home-bar]');
    await expect(bar).toBeVisible();

    const barHeight = await bar.evaluate(el => el.getBoundingClientRect().height);
    const resolved = await resolvedNavHeight(page);

    expect(
      resolved,
      `--home-nav-height resolves to ${resolved}px, but [data-home-bar] actually renders at ${barHeight}px`,
    ).toBeCloseTo(barHeight, 1);
  });
}
