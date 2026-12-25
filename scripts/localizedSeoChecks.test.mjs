// LOC-02's sabotage fixtures for the guards verify-seo.js runs over dist/.
// Each guard gets a page built to violate it, so a regression that stops the
// guard firing fails here before it would ever need a full build to notice.
// Guards 1 and 2 (reciprocal hreflang, lang/dir) were already generic in
// verify-seo.js and are exercised by every preview build.
import { JSDOM } from 'jsdom';
import vercelConfig from '../vercel.json';
import { describe, expect, it } from 'vitest';
import {
  MIN_SCRIPT_PURITY,
  inlinedToolDescription,
  markdownLinkProblem,
  pagesMissingMarkdownTwin,
  TARGET_SCRIPTS,
  hasLastUpdatedDate,
  localeForRelPath,
  localizedPageProblems,
  scriptPurity,
  sitemapIsNoindexed,
  sitemapLocations,
  sitemapUrlsMissingLastmod,
  visibleText,
} from './localizedSeoChecks.mjs';

const SITE = 'https://pdkef.com';
const HEBREW = 'מזגו ואחדו קבצי PDF לקובץ אחד, בחינם ובלי הגבלה. גררו לסדר הרצוי, הוסיפו מספרי עמודים והורידו. הקובץ נשאר אצלכם במכשיר.';
const ENGLISH = 'Combine multiple PDFs into a single document, reorder pages by drag-and-drop, and optionally add page numbers before you export.';

function page({ path, lang = 'he', noindex = false, body = '', tool = true, appText = '', toolControlsEnglish = false }) {
  const html = `<!doctype html><html lang="${lang}" dir="rtl"><head>
    <link rel="canonical" href="${SITE}${path}">
    ${noindex ? '<meta name="robots" content="noindex, follow">' : ''}
    <script>var notVisible = "this text is code, not copy, and stays out of the count";</script>
    <style>.x{content:"neither is this"}</style>
  </head><body>
    ${tool ? `<section id="app">${appText}</section>` : ''}
    ${toolControlsEnglish ? '<p data-tool-controls-english>Editor controls are in English.</p>' : ''}
    <h1>${body}</h1>
  </body></html>`;
  return new JSDOM(html).window.document;
}

const distPath = (sitePath) => `dist${sitePath}index.html`;

function check(document, sitePath, { sitemap = [] } = {}) {
  return localizedPageProblems({
    relPath: distPath(sitePath),
    document,
    sitemapLocs: new Set(sitemap.map((path) => `${SITE}${path}`)),
  });
}

describe('language purity (guard 3)', () => {
  it('counts only visible letters, in the target script, against all letters', () => {
    const document = page({ path: '/he/merge/', body: `${HEBREW} PDF PDkef` });
    const { purity, letters, scriptLetters } = scriptPurity(visibleText(document), TARGET_SCRIPTS.he);
    expect(scriptLetters).toBeGreaterThan(80);
    expect(letters - scriptLetters).toBe('PDF'.length + 'PDkef'.length + 'PDF'.length);
    expect(purity).toBeGreaterThan(MIN_SCRIPT_PURITY.he);
  });

  it('passes a page whose copy is in the target script', () => {
    expect(check(page({ path: '/he/merge/', noindex: true, body: HEBREW }), '/he/merge/')).toEqual([]);
  });

  it('SABOTAGE: fails a Hebrew headline over English content', () => {
    const document = page({ path: '/he/merge/', noindex: true, body: `מיזוג PDF ${ENGLISH} ${ENGLISH} ${ENGLISH}` });
    const problems = check(document, '/he/merge/');
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/language purity 0\.\d+ .* is below 0\.5/);
  });

  it('runs no purity check for a locale with no measured floor, rather than guessing one', () => {
    const document = page({ path: '/hi/merge/', lang: 'hi', noindex: true, body: ENGLISH });
    expect(check(document, '/hi/merge/')).toEqual([]);
  });

  it('is not a localized page at all at the English root', () => {
    expect(localeForRelPath('dist/merge/index.html')).toBeNull();
    expect(localeForRelPath('dist/he/merge/index.html')).toEqual({ prefix: 'he' });
  });

  // LOC-03: /he/sign/ keeps its editor English on purpose (ToolPageLayout's
  // "controls are in English" notice, LOC-02's pilot decision) and SSR-renders
  // that whole island's English UI text before hydration. Without an
  // exception this would fail the same purity guard as a real Hebrew-headline-
  // over-English-tool page, for a reason that is disclosed rather than an
  // incumbent-style defect - so the marker element that notice renders lets
  // the guard exclude #app's text on exactly those pages.
  it('excludes the #app island from the purity count when the editor-stays-English notice is present', () => {
    const document = page({
      path: '/he/sign/',
      noindex: true,
      body: HEBREW,
      appText: `${ENGLISH} ${ENGLISH} ${ENGLISH} ${ENGLISH}`,
      toolControlsEnglish: true,
    });
    expect(check(document, '/he/sign/')).toEqual([]);
  });

  it('SABOTAGE: an English island still fails purity without the editor-stays-English notice', () => {
    const document = page({
      path: '/he/sign/',
      noindex: true,
      body: HEBREW,
      appText: `${ENGLISH} ${ENGLISH} ${ENGLISH} ${ENGLISH}`,
      toolControlsEnglish: false,
    });
    const problems = check(document, '/he/sign/');
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/language purity 0\.\d+ .* is below 0\.5/);
  });

  // LOC-16: the home page's HeroDemo is translated through
  // src/i18n/heroDemoMessages.ts, so it gets no exemption any more (the
  // data-hero-demo-english-notice marker and its [data-home-demo] exclusion
  // are both gone - see visibleText's own header comment). [data-home-demo]
  // text now counts toward purity exactly like the rest of the page: a real
  // Hebrew demo passes on its own, and an English one fails the same as any
  // other untranslated content would, with no marker able to excuse it.
  function homePage({ body, demoText }) {
    const html = `<!doctype html><html lang="he" dir="rtl"><head>
      <link rel="canonical" href="${SITE}/he/">
      <meta name="robots" content="noindex, follow">
    </head><body>
      <h1>${body}</h1>
      <section data-home-demo>${demoText}</section>
    </body></html>`;
    return new JSDOM(html).window.document;
  }

  it('passes a home page whose demo copy is in the target script too, with no exemption needed', () => {
    const document = homePage({ body: HEBREW, demoText: HEBREW });
    expect(check(document, '/he/')).toEqual([]);
  });

  it('SABOTAGE: an English demo fails purity, with no marker able to exempt it any more', () => {
    const document = homePage({ body: HEBREW, demoText: `${ENGLISH} ${ENGLISH} ${ENGLISH} ${ENGLISH}` });
    const problems = check(document, '/he/');
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/language purity 0\.\d+ .* is below 0\.5/);
  });
});

describe('sitemap membership follows publication (guard 4)', () => {
  it('passes a draft that is not listed and a published page that is', () => {
    expect(check(page({ path: '/he/merge/', noindex: true, body: HEBREW }), '/he/merge/', { sitemap: ['/merge/'] })).toEqual([]);
    expect(check(page({ path: '/he/merge/', body: HEBREW }), '/he/merge/', { sitemap: ['/merge/', '/he/merge/'] })).toEqual([]);
  });

  it('SABOTAGE: fails a draft (noindex) tool page that is listed in the sitemap', () => {
    const problems = check(page({ path: '/he/merge/', noindex: true, body: HEBREW }), '/he/merge/', { sitemap: ['/he/merge/'] });
    expect(problems).toEqual([expect.stringContaining('draft (noindex) localized tool page is listed in sitemap.xml')]);
  });

  it('SABOTAGE: fails a published tool page missing from the sitemap', () => {
    const problems = check(page({ path: '/he/merge/', body: HEBREW }), '/he/merge/', { sitemap: ['/merge/'] });
    expect(problems).toEqual([expect.stringContaining('published localized tool page is missing from sitemap.xml')]);
  });

  it('reads <loc> entries out of a sitemap document', () => {
    expect(sitemapLocations('<urlset><url><loc>https://pdkef.com/merge/</loc></url><url><loc> https://pdkef.com/he/merge/ </loc></url></urlset>'))
      .toEqual(new Set(['https://pdkef.com/merge/', 'https://pdkef.com/he/merge/']));
  });
});

// 2026-09-14 shallow-clone incident: a shallow build dates every content page
// with its boundary commit (or, before this incident, a build timestamp)
// instead of refusing to date it - see src/site-lib/gitLastModified.js's
// header comment. These two guards fail a build that shipped an undated page
// or sitemap entry, which a shallow clone produces silently otherwise.
describe('"Last updated" is present (guard for the 2026-09-14 shallow-clone incident)', () => {
  it('passes a page with a valid dated <time> element', () => {
    const document = new JSDOM('<!doctype html><html><body><p>Last updated <time datetime="2026-08-29">August 29, 2026</time></p></body></html>').window.document;
    expect(hasLastUpdatedDate(document)).toBe(true);
  });

  it('SABOTAGE: fails a page with no <time> element at all - a shallow clone omits the whole line', () => {
    const document = new JSDOM('<!doctype html><html><body><p>No date here.</p></body></html>').window.document;
    expect(hasLastUpdatedDate(document)).toBe(false);
  });

  it('SABOTAGE: fails a <time> element with no usable datetime', () => {
    const document = new JSDOM('<!doctype html><html><body><time>recently</time></body></html>').window.document;
    expect(hasLastUpdatedDate(document)).toBe(false);
  });
});

describe('every sitemap <url> carries a <lastmod> (guard for the 2026-09-14 shallow-clone incident)', () => {
  it('passes when every <url> has a <lastmod>', () => {
    const xml = `<urlset><url><loc>https://pdkef.com/merge/</loc><lastmod>2026-08-29T00:00:00.000Z</lastmod></url></urlset>`;
    expect(sitemapUrlsMissingLastmod(xml)).toEqual([]);
  });

  it('SABOTAGE: reports a <url> with no <lastmod> - what a shallow build silently ships', () => {
    const xml = `<urlset>
      <url><loc>https://pdkef.com/merge/</loc><lastmod>2026-08-29T00:00:00.000Z</lastmod></url>
      <url><loc>https://pdkef.com/sign/</loc></url>
    </urlset>`;
    expect(sitemapUrlsMissingLastmod(xml)).toEqual(['https://pdkef.com/sign/']);
  });
});

describe('the sitemap file itself is served noindex (2026-10-07 GSC "Crawled - currently not indexed" row)', () => {
  const rule = (source, key, value) => ({ headers: [{ source, headers: [{ key, value }] }] });

  it('passes a /sitemap.xml rule carrying X-Robots-Tag: noindex, whatever the header key case', () => {
    expect(sitemapIsNoindexed(rule('/sitemap.xml', 'X-Robots-Tag', 'noindex'))).toBe(true);
    expect(sitemapIsNoindexed(rule('/sitemap.xml', 'x-robots-tag', 'noindex, follow'))).toBe(true);
  });

  it('SABOTAGE: fails when the header is missing, on another path, or not noindex', () => {
    expect(sitemapIsNoindexed({ headers: [] })).toBe(false);
    expect(sitemapIsNoindexed(rule('/robots.txt', 'X-Robots-Tag', 'noindex'))).toBe(false);
    expect(sitemapIsNoindexed(rule('/sitemap.xml', 'X-Robots-Tag', 'nofollow'))).toBe(false);
  });

  it('holds for the real vercel.json', () => {
    expect(sitemapIsNoindexed(vercelConfig)).toBe(true);
  });
});

describe('pagesMissingMarkdownTwin', () => {
  const has = (files) => (twin) => files.includes(twin);

  it('names a page whose sibling .md is missing, root included', () => {
    expect(pagesMissingMarkdownTwin(['/', '/sign/', '/he/sign/'], has(['sign.md']))).toEqual(['/', '/he/sign/']);
  });

  it('skips the documented exceptions', () => {
    expect(pagesMissingMarkdownTwin(['/licenses/'], has([]))).toEqual([]);
  });
});

describe('markdownLinkProblem', () => {
  const twins = (twin) => ['index.md', 'sign.md', 'he/sign.md'].includes(twin);
  const problem = (pagePath, href, isNoindex = false) => markdownLinkProblem({ pagePath, href, isNoindex }, twins);

  it('accepts a page that links its own twin', () => {
    expect(problem('/', 'https://pdkef.com/index.md')).toBeNull();
    expect(problem('/sign/', 'https://pdkef.com/sign.md')).toBeNull();
    expect(problem('/he/sign/', 'https://pdkef.com/he/sign.md')).toBeNull();
  });

  it('names an indexed page with no link', () => {
    expect(problem('/sign/', undefined)).toMatch(/no Markdown link/);
  });

  it('names a link to another page, or to a file that was not built', () => {
    expect(problem('/sign/', 'https://pdkef.com/index.md')).toMatch(/expected .*\/sign\.md/);
    expect(problem('/merge/', 'https://pdkef.com/merge.md')).toMatch(/not in dist/);
  });

  it('a page kept out of search carries none', () => {
    expect(problem('/licenses/', undefined, true)).toBeNull();
    expect(problem('/licenses/', 'https://pdkef.com/licenses.md', true)).toMatch(/noindex/);
  });
});

describe('inlinedToolDescription', () => {
  const list = [{ description: 'Combine PDFs.' }, { description: 'Sign a PDF.' }];
  const page = (body) => new JSDOM(body).window.document;
  it('finds a tool description in a data block or a script', () => {
    expect(inlinedToolDescription(page(`<script type="application/json">${JSON.stringify(list)}</script>`), list)).toBe('Combine PDFs.');
    expect(inlinedToolDescription(page('<script>const d = "Sign a PDF.";</script>'), list)).toBe('Sign a PDF.');
  });
  it('allows the text a page shows and its structured data', () => {
    expect(inlinedToolDescription(page('<p>Sign a PDF.</p><script type="application/ld+json">{"description":"Sign a PDF."}</script>'), list)).toBeNull();
  });
});
