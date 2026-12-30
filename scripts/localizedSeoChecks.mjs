// LOC-02 guards 3 and 4, as pure functions so
// verify-seo.js can run them over dist/ and scripts/localizedSeoChecks.test.mjs
// can run them over sabotage fixtures without a build. Guards 1 and 2
// (reciprocal hreflang with x-default, lang/dir from the registry) were
// already generic in verify-seo.js and cover tool pages unchanged.
import { LOCALIZED_PATH_PREFIXES } from '../src/i18n/localePrefixes.js';
import { markdownRoute } from '../src/site-lib/acceptNegotiation.js';

/**
 * Which Unicode block a locale's own text lives in. A locale absent here gets
 * no purity check rather than a guessed one; add a row when its first page
 * is measured.
 */
export const TARGET_SCRIPTS = {
  he: /[֐-׿]/g,
};

/**
 * Language purity floor per locale, as the share of Unicode letters on the
 * page that are in the target script. Set from the first page, deliberately
 * below the measurement so an ordinary copy edit cannot trip it, and never
 * raised without a new measurement.
 *
 * he: 0.5308 measured on /he/merge/ (2026-09-11, LOC-02's draft fixture,
 * 1,223 Hebrew of 2,304 letters). What holds it at ~53% rather than higher,
 * in order of weight: the eight cross-link cards' titles and descriptions
 * (English by design - tools.js is untouched and they link to English
 * pages), the shared dropzone/dialog shell strings in BasePdfTool (out of
 * LOC-02's scope, see the ticket), the three trust chips, the footer
 * credit, and PDkef/PDF/Chrome/Mac/Windows/iOS as terms. A Hebrew headline
 * over an English tool - the incumbent failure this guard exists to catch -
 * measured 0.46 before the island and About-card chrome were localized,
 * so 0.50 separates the two cases with a margin on both sides.
 */
export const MIN_SCRIPT_PURITY = {
  he: 0.5,
};

const NON_VISIBLE = 'script, style, noscript, template';

/**
 * The text a reader sees: body content minus scripts, styles and templates.
 *
 * `excludeIsland`, LOC-03: a page whose editor stays English on purpose
 * (ToolPageLayout's `data-tool-controls-english` notice - the Sign/Redact
 * pilot decision from LOC-02.md) SSR-renders that entire English island
 * inside `#app` before hydration, which is disclosed and intentional, not
 * the incumbent failure this guard exists to catch (a translated headline
 * over an untranslated tool). Excluding `#app`'s text on exactly those pages
 * measures what LOC-02/LOC-03 actually translate - the static shell around
 * the island - rather than penalizing a page for the one part of it that is
 * honestly labeled English.
 *
 * The home page's scroll-driven demo (HeroDemo.astro) used to get the same
 * treatment under a `[data-home-demo]` exclusion, disclosed via a "the demo
 * is still shown in English" notice - LOC-09 shipped it that way because the
 * demo's own RTL/direction-of-motion question (docs/home-page-localization-
 * plan.md, section 4.2) was still open. LOC-16 settled that question and
 * translated the demo through src/i18n/heroDemoMessages.ts, so the notice
 * and this exclusion are both gone: HeroDemo.astro is ordinary server-
 * rendered Astro markup like the rest of the page, in whichever locale the
 * page is in, and its text counts toward purity the same as everything else.
 *
 * A page with no `data-tool-controls-english` marker is scored on its full
 * body, unchanged.
 */
export function visibleText(document, { excludeIsland = false } = {}) {
  const clone = document.body.cloneNode(true);
  clone.querySelectorAll(NON_VISIBLE).forEach((node) => node.remove());
  if (excludeIsland) clone.querySelectorAll('#app').forEach((node) => node.remove());
  return clone.textContent ?? '';
}

export function scriptPurity(text, pattern) {
  const letters = (text.match(/\p{L}/gu) ?? []).length;
  const scriptLetters = (text.match(pattern) ?? []).length;
  return { letters, scriptLetters, purity: letters === 0 ? 0 : scriptLetters / letters };
}

/**
 * The locale prefix of a built page, from its dist-relative path
 * (`dist/he/merge/index.html` -> { prefix: 'he' }), or null for an
 * English-root page. Read off localePrefixes.js (plain JS, so this runs
 * under Node without a TypeScript loader), which a unit test pins to the
 * registry in documentationLocales.ts.
 */
export function localeForRelPath(relPath) {
  const match = /^dist\/([a-z]{2,3}(?:-[a-z0-9]+)?)\//.exec(relPath);
  return match && LOCALIZED_PATH_PREFIXES.includes(match[1]) ? { prefix: match[1] } : null;
}

/**
 * Problems with one localized page. `sitemapLocs` is the set of absolute
 * <loc> URLs in dist/sitemap.xml.
 */
export function localizedPageProblems({ relPath, document, sitemapLocs }) {
  const problems = [];
  const locale = localeForRelPath(relPath);
  if (!locale) return problems;

  const html = document.documentElement;
  const isNoindex = Boolean(document.querySelector('meta[name="robots"][content*="noindex"]'));
  const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? '';
  const isToolPage = Boolean(document.querySelector('#app'));

  // Guard 3: language purity.
  const lang = html.getAttribute('lang') ?? '';
  const pattern = TARGET_SCRIPTS[lang];
  const floor = MIN_SCRIPT_PURITY[lang];
  if (pattern && floor !== undefined) {
    const excludeIsland = Boolean(document.querySelector('[data-tool-controls-english]'));
    const { purity, letters, scriptLetters } = scriptPurity(visibleText(document, { excludeIsland }), pattern);
    if (purity < floor) {
      problems.push(
        `language purity ${purity.toFixed(3)} (${scriptLetters} of ${letters} letters in the ${lang} script) is below ${floor}: ` +
          'a localized page must not be a translated headline over English content',
      );
    }
  }

  // Guard 4: sitemap membership follows publication. Tool pages only - the
  // guides' sitemap rule predates LOC-02 and is unchanged here.
  if (isToolPage && canonical) {
    const listed = sitemapLocs.has(canonical);
    if (isNoindex && listed) problems.push(`draft (noindex) localized tool page is listed in sitemap.xml: ${canonical}`);
    if (!isNoindex && !listed) problems.push(`published localized tool page is missing from sitemap.xml: ${canonical}`);
  }

  return problems;
}

/** All <loc> URLs in a sitemap document. */
export function sitemapLocations(xml) {
  return new Set([...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1].trim()));
}

/**
 * Whether a page's rendered DOM carries the git-derived "Last updated" <time>
 * element (SEO-29). 2026-09-14: on a shallow clone, git dates every file with
 * the shallow boundary commit instead of its real history; gitLastModified.js
 * now refuses that date (returns null) rather than fake one, so
 * ContentPageLayout.astro omits the whole "Last updated" line instead of
 * rendering an undated one. If this is ever false for a real, indexable
 * content page, the build that produced it read a shallow clone.
 */
export function hasLastUpdatedDate(document) {
  const time = document.querySelector('time[datetime]');
  return Boolean(time && /^\d{4}-\d{2}-\d{2}$/.test(time.getAttribute('datetime') ?? ''));
}

/**
 * <loc> URLs in a sitemap document whose <url> block has no <lastmod> entry.
 * 2026-09-14: the same shallow-clone incident above means a page's date can
 * legitimately be unknowable, but every sitemap entry must carry that choice
 * explicitly (src/pages/sitemap.xml.js omits <lastmod> rather than fake it),
 * so this fails loudly naming which URLs went undated instead of shipping a
 * lastmod-optional sitemap nobody would notice regressing.
 */
export function sitemapUrlsMissingLastmod(xml) {
  return [...xml.matchAll(/<url>([\s\S]*?)<\/url>/g)]
    .filter(([, block]) => !/<lastmod>/.test(block))
    .map(([, block]) => (block.match(/<loc>([^<]+)<\/loc>/)?.[1] ?? '').trim());
}

/**
 * Whether vercel.json serves /sitemap.xml with an X-Robots-Tag: noindex header.
 * 2026-10-07: Google listed the sitemap file under "Crawled - currently not
 * indexed"; the header keeps the file itself out of search without changing how
 * Google reads it as a sitemap. robots.txt must never block it instead.
 */
export function sitemapIsNoindexed(vercelConfig) {
  return (vercelConfig.headers ?? [])
    .filter((rule) => rule.source === '/sitemap.xml')
    .flatMap((rule) => rule.headers)
    .some(({ key, value }) => key.toLowerCase() === 'x-robots-tag' && /\bnoindex\b/.test(value));
}

/** Pages documented as having no Markdown twin: middleware.ts answers them with the Markdown 404 fallback. */
export const NO_MARKDOWN_TWIN = new Set(['/licenses/', '/open/', '/drive/', '/feedback/', '/he/feedback/', '/id/feedback/']);

/**
 * What is wrong with a page's `<link rel="alternate" type="text/markdown">`, or null. An indexed page
 * links its own twin and the file is in dist; a noindex page links none. An advertised address that
 * serves HTML or a 404 is worse for an agent than no link.
 */
export function markdownLinkProblem({ pagePath, href, isNoindex }, twinExists) {
  if (isNoindex) return href ? 'a noindex page advertises a Markdown copy' : null;
  if (!href) return 'no Markdown link (<link rel="alternate" type="text/markdown">)';
  const { path: expected } = markdownRoute(pagePath, new Set());
  const { pathname } = new URL(href, 'https://pdkef.com');
  if (pathname !== expected) return `Markdown link is ${pathname}, expected ${expected}`;
  return twinExists(expected.slice(1)) ? null : `Markdown link points at ${expected}, which is not in dist`;
}

/**
 * PDK-44: the WebMCP tool list is one shared file. A script or data block that also carries it makes a changed
 * description a new copy of every page. Returns the first tool description found in one, or null.
 */
export function inlinedToolDescription(document, toolList) {
  const blocks = Array.from(document.querySelectorAll('script:not([type="application/ld+json"])'), (s) => s.textContent);
  return toolList.map((tool) => tool.description).find((text) => blocks.some((block) => block.includes(text))) ?? null;
}

/**
 * The URL paths ('/', '/he/sign/') whose built page has no sibling Markdown
 * twin. `pagePaths` come from dist/**\/index.html; `twinExists` takes a dist
 * path ('index.md', 'he/sign.md'). A twin is what middleware.ts's
 * markdownRoute() fetches, so a missing one is a silent Markdown 404.
 */
export function pagesMissingMarkdownTwin(pagePaths, twinExists, allowlist = NO_MARKDOWN_TWIN) {
  return pagePaths.filter((pagePath) => {
    if (allowlist.has(pagePath)) return false;
    const twin = pagePath === '/' ? 'index.md' : `${pagePath.replace(/^\/|\/$/g, '')}.md`;
    return !twinExists(twin);
  });
}
