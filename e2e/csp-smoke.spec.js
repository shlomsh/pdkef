import { test, expect } from '@playwright/test';

// E7.8(b) - a runtime-CSP smoke that fails on *any* unexpected
// securitypolicyviolation event, not just the two editor tools' gesture
// flows. `npm run test:csp` (scripts/verify-csp.js) only diffs the emitted
// `<meta>` CSP hash list against the static inline scripts/styles it can see
// in the built HTML - it cannot observe an actual violation firing in a
// browser. E1.7 wired the securitypolicyviolation listener into the Sign and
// Redact editor specs; this spec reuses the same listener but sweeps every
// indexed route on a plain page load, so a regression on the marketing/SEO
// surface (or any future route) is caught even if it never touches the
// editor gesture path.
//
// Uses page.addInitScript so the listener is attached before any script on
// the page runs, including the astro-island hydration bootstrap - matching
// the pattern in src/tools/sign/e2e/sign-editor.spec.js and src/tools/redact/e2e/redact-editor.spec.js.

const routes = [
  '/',
  '/merge',
  '/split',
  '/compress',
  '/pdf-to-image',
  '/image-to-pdf',
  '/scan-to-pdf',
  '/scan-book-to-pdf',
  '/highlight-pdf',
  '/unlock',
  '/sign',
  '/sign/?next=0',
  '/redact',
  '/organize-pdf',
  '/rotate-pdf',
  '/extract-pdf-pages',
  '/licenses',
];

async function collectCspViolations(page) {
  await page.addInitScript(() => {
    window.__cspViolations = [];
    window.addEventListener('securitypolicyviolation', (e) => {
      window.__cspViolations.push(`${e.effectiveDirective}: ${e.blockedURI || e.sourceFile}`);
    });
  });
}

test('every indexed route loads with zero CSP violations', async ({ page }) => {
  for (const route of routes) {
    await collectCspViolations(page);
    await page.goto(route);
    // Directive-agnostic on purpose: the home page's island is `client:only`,
    // which never carries `client="load"`, so a load-only selector stops
    // waiting for hydration there - and because the wait is swallowed, the
    // route would still pass while only ever being observed pre-hydration.
    // `:not([ssr])` covers `client:load` once it hydrates; the visibility wait
    // covers `client:only`, whose island is present but empty until it renders.
    await page.locator('astro-island:not([ssr])').first().waitFor({ timeout: 10_000 }).catch(() => {});

    const violations = await page.evaluate(() => window.__cspViolations || []);
    expect(violations, `${route} produced unexpected CSP violations:\n${violations.join('\n')}`).toEqual([]);
  }
});
