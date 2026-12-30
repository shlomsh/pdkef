import fs from 'fs';
import path from 'path';
import { JSDOM } from 'jsdom';
import { hasLastUpdatedDate, inlinedToolDescription, localizedPageProblems, sitemapIsNoindexed, sitemapLocations, sitemapUrlsMissingLastmod, markdownLinkProblem, pagesMissingMarkdownTwin } from './localizedSeoChecks.mjs';
import { ratedPageProblems, ratedPageTest } from './ratedPages.mjs';
import { TOOL_PAGES } from '../src/lib/app/toolIds.ts';

const distDir = path.join(process.cwd(), 'dist');

function getHtmlFiles(dir, fileList = []) {
  if (!fs.existsSync(dir)) return fileList;
  const files = fs.readdirSync(dir);
  for (const file of files) {
    const filePath = path.join(dir, file);
    if (fs.statSync(filePath).isDirectory()) {
      getHtmlFiles(filePath, fileList);
    } else if (filePath.endsWith('.html')) {
      fileList.push(filePath);
    }
  }
  return fileList;
}

const htmlFiles = getHtmlFiles(distDir);
let hasError = false;
const toolList = JSON.parse(fs.readFileSync(path.join(distDir, 'webmcp-tools.json'), 'utf8'));
if (toolList.length === 0 || !toolList.every((tool) => tool.slug && tool.name && tool.description && tool.url)) {
  console.error('[ERROR] webmcp-tools.json: every tool needs a slug, name, description and url, and the list is never empty');
  hasError = true;
}
const pagesByCanonical = new Map();
const alternateLinks = [];
// LOC-02: the localized-page guards (language purity, sitemap membership) need every page's canonical and noindex state first, so they
// run in a second pass below.
const localizedPages = [];
const sitemapPath = path.join(distDir, 'sitemap.xml');
const sitemapXml = fs.existsSync(sitemapPath) ? fs.readFileSync(sitemapPath, 'utf8') : null;
const sitemapLocs = sitemapXml ? sitemapLocations(sitemapXml) : new Set();

// 2026-09-14 shallow-clone incident: the English content pages, one YAML per
// slug in src/content/content-pages/. getStaticPaths in [contentPage].astro
// already fails the build if this set and dist/ disagree, so every slug here
// is guaranteed to have a dist/<slug>/index.html once the build succeeds.
const contentPageSlugs = new Set(
  fs
    .readdirSync(path.join(process.cwd(), 'src/content/content-pages'))
    .filter((file) => file.endsWith('.yaml'))
    .map((file) => file.replace(/\.yaml$/, '')),
);

/** SEO-63: the rating sits on the home page and every tool page, in any language, and nowhere else. */
const isRatedPage = ratedPageTest(TOOL_PAGES.map((page) => page.slug));
const ratingByPage = new Map();

for (const file of htmlFiles) {
  const relPath = path.relative(process.cwd(), file);
  if (relPath.includes('404') || relPath.includes('google2c4730f55b90649a')) continue;

  const content = fs.readFileSync(file, 'utf8');
  const dom = new JSDOM(content);
  const document = dom.window.document;

  const error = (msg) => {
    console.error(`[ERROR] ${relPath}: ${msg}`);
    hasError = true;
  };

  // An iPhone turns a number that looks like a phone number into an underlined call link, which hit the
  // demo's form and its bill's account number. Only Safari on iOS does it, so no browser test sees it.
  if (document.querySelector('meta[name="format-detection"]')?.getAttribute('content') !== 'telephone=no') {
    error('Missing <meta name="format-detection" content="telephone=no">');
  }

  const inlined = inlinedToolDescription(document, toolList);
  if (inlined) error(`A script carries the tool list ("${inlined}"); it belongs only in /webmcp-tools.json`);

  // 1. Exactly one <h1>
  const h1s = document.querySelectorAll('h1');
  if (h1s.length !== 1) {
    error(`Expected exactly 1 <h1>, found ${h1s.length}`);
  }

  // 1b. 2026-12-08: Google's snippets read "1Open your PDF" and "1הוסיפו": a step badge's digit was
  // page text flush against the step. A list item's text never opens with a number glued to a word;
  // the badges draw their digit from CSS (STEP_NUMBER_CLASS with data-step).
  const glued = Array.from(document.querySelectorAll('li'), (li) => li.textContent.trim()).filter((text) => /^\d+\p{L}/u.test(text));
  if (glued.length > 0) {
    error(`${glued.length} list item(s) open with a number glued to the text, e.g. "${glued[0].slice(0, 30)}"`);
  }

  // 2. <title>, meta description, canonical
  if (!document.querySelector('title')) error(`Missing <title>`);
  if (!document.querySelector('meta[name="description"]')) error(`Missing meta description`);
  if (!document.querySelector('link[rel="canonical"]')) error(`Missing canonical link`);
  const canonical = document.querySelector('link[rel="canonical"]')?.href;
  if (canonical) pagesByCanonical.set(canonical, { relPath, document });

  const html = document.documentElement;
  const isLocalizedDocumentation = /^dist\/[a-z]{2,3}(?:-[A-Za-z0-9]+)?\//.test(relPath);
  if (isLocalizedDocumentation) {
    if (!html.getAttribute('lang')) error('Localized documentation is missing html lang');
    if (!['ltr', 'rtl'].includes(html.getAttribute('dir') || 'ltr')) error('html dir must be ltr or rtl');
    localizedPages.push({ relPath, document, error });
  }

  const isNoindex = Boolean(document.querySelector('meta[name="robots"][content*="noindex"]'));
  if (canonical) pagesByCanonical.get(canonical).isNoindex = isNoindex;
  const alternates = Array.from(document.querySelectorAll('link[rel="alternate"][hreflang]'));
  if (isNoindex && alternates.length > 0) {
    error('Noindex preview page must not advertise hreflang alternates');
  }
  alternates.forEach((link) => {
    alternateLinks.push({
      relPath,
      canonical,
      hreflang: link.getAttribute('hreflang'),
      href: link.href,
    });
  });

  // 2b. PDK-225: the page's Markdown copy is advertised, and the address is real.
  const markdownProblem = markdownLinkProblem(
    {
      pagePath: `/${path.relative(distDir, path.dirname(file)).split(path.sep).join('/')}/`.replace('//', '/'),
      href: document.querySelector('link[rel="alternate"][type="text/markdown"]')?.getAttribute('href'),
      isNoindex,
    },
    (twin) => fs.existsSync(path.join(distDir, twin)),
  );
  if (markdownProblem) error(markdownProblem);

  // 3. OG/Twitter present
  const ogTags = ['og:title', 'og:description', 'og:url', 'og:type'];
  for (const og of ogTags) {
    if (!document.querySelector(`meta[property="${og}"]`)) error(`Missing ${og}`);
  }
  const twitterTags = ['twitter:card', 'twitter:title', 'twitter:description'];
  for (const tw of twitterTags) {
    if (!document.querySelector(`meta[name="${tw}"]`)) error(`Missing ${tw}`);
  }

  // 4. JSON-LD
  const jsonLdScripts = document.querySelectorAll('script[type="application/ld+json"]');
  let hasSoftwareApp = false;
  let faqSchema = null;
  let softwareAppData = null;
  let organizationSchema = null;

  for (const script of jsonLdScripts) {
    try {
      const data = JSON.parse(script.textContent);
      if (data['@type'] === 'SoftwareApplication') {
        hasSoftwareApp = true;
        softwareAppData = data;
      }
      if (data['@type'] === 'FAQPage') faqSchema = data;
      if (data['@type'] === 'Organization') organizationSchema = data;
    } catch (e) {
      error(`Invalid JSON-LD syntax: ${e.message}`);
    }
  }

  // 4b. The site-wide Organization schema (BaseLayout -> OrganizationSchema.astro)
  // must reach every page with the fields agent-readiness checks look for.
  // contactPoint is the one that can silently regress: it is what lets an
  // agent verify the site is a real, reachable thing.
  if (!organizationSchema) {
    error('Missing Organization JSON-LD');
  } else {
    if (organizationSchema.name !== 'PDkef') error(`Organization JSON-LD name is "${organizationSchema.name}", expected "PDkef"`);
    const cp = organizationSchema.contactPoint;
    if (!cp || cp['@type'] !== 'ContactPoint' || !cp.contactType || !cp.url) {
      error('Organization JSON-LD is missing a ContactPoint with contactType and url');
    }
  }

  // 5. SoftwareApplication schema is expected on all main pages except licenses and the
  // installed app's "Open with" landing (/open/), neither of which is a page to search for
  if (!hasSoftwareApp && !relPath.includes('licenses') && !/(^|\/)(open|drive|feedback)\/index\.html$/.test(relPath)) {
    error(`Missing SoftwareApplication JSON-LD`);
  }

  // 5b. SEO-46/58: aggregateRating is never required, but when a page carries one it must be a real
  // one: PDkef's, at least 10 votes, a value in 1..5, and the visible badge must show the same numbers.
  const agg = softwareAppData && softwareAppData.aggregateRating;
  ratingByPage.set(relPath, Boolean(agg));
  if (agg) {
    const value = Number(agg.ratingValue);
    const count = Number(agg.ratingCount);
    if (softwareAppData.name !== 'PDkef') error(`aggregateRating rates "${softwareAppData.name}", not PDkef`);
    if (!(count >= 10)) error(`aggregateRating ratingCount ${agg.ratingCount} is under the 10-vote minimum`);
    if (!(value >= 1 && value <= 5)) error(`aggregateRating ratingValue ${agg.ratingValue} is outside 1..5`);
    const badge = document.querySelector('[data-rating]');
    const text = badge ? badge.textContent : '';
    if (!badge) error('aggregateRating without a visible [data-rating] badge');
    else if (!text.includes(String(agg.ratingValue)) || !text.includes(String(agg.ratingCount))) {
      error(`rating badge "${text.trim()}" does not show ${agg.ratingValue} and ${agg.ratingCount}`);
    }
  } else if (document.querySelector('[data-rating]')) {
    error('visible [data-rating] badge without aggregateRating JSON-LD');
  }

  // 6. FAQ schema matches on-page FAQ
  if (faqSchema) {
    const schemaQuestions = faqSchema.mainEntity.map(e => e.name.trim());
    const pageQuestionsNodes = document.querySelectorAll('.faq-item h3, .faq-card h3');
    const pageQuestions = Array.from(pageQuestionsNodes).map(node => node.textContent.trim());

    if (schemaQuestions.length !== pageQuestions.length) {
      error(`FAQ schema length (${schemaQuestions.length}) does not match on-page FAQ length (${pageQuestions.length})`);
    } else {
      for (let i = 0; i < schemaQuestions.length; i++) {
        if (schemaQuestions[i] !== pageQuestions[i]) {
          error(`FAQ schema question mismatch at index ${i}: Schema="${schemaQuestions[i]}" vs Page="${pageQuestions[i]}"`);
        }
      }
    }
    const schemaAnswers = faqSchema.mainEntity.map((entry) => entry.acceptedAnswer?.text?.trim());
    const pageAnswers = Array.from(document.querySelectorAll('.faq-item p, .faq-card p')).map((node) => node.textContent.trim());
    if (pageAnswers.length === schemaAnswers.length) {
      schemaAnswers.forEach((answer, index) => {
        if (answer !== pageAnswers[index]) error(`FAQ schema answer mismatch at index ${index}`);
      });
    }
  } else {
    const pageQuestionsNodes = document.querySelectorAll('.faq-item h3, .faq-card h3');
    if (pageQuestionsNodes.length > 0) {
      error(`Page has FAQ elements but no FAQPage JSON-LD`);
    }
  }

  // 7. 2026-09-14 shallow-clone incident: an English content page (one of the
  // src/content/content-pages/*.yaml slugs) must carry the git-derived "Last
  // updated" <time> element - see hasLastUpdatedDate's own comment and
  // src/site-lib/gitLastModified.js's header. Localized editions are checked
  // in the second pass below, where their published/preview state is known.
  const contentSlugMatch = /^dist\/([a-z0-9-]+)\/index\.html$/.exec(relPath);
  if (contentSlugMatch && contentPageSlugs.has(contentSlugMatch[1]) && !hasLastUpdatedDate(document)) {
    error('Missing "Last updated" <time datetime> - a shallow git clone cannot date this page (src/site-lib/gitLastModified.js)');
  }
}

for (const problem of ratedPageProblems(ratingByPage, isRatedPage)) {
  console.error(`[ERROR] ${problem}`);
  hasError = true;
}

// LOC-02 guards 3-4 over every localized page, now that every page's
// canonical and noindex state is known. See scripts/localizedSeoChecks.mjs.
for (const page of localizedPages) {
  // 2026-09-14 shallow-clone incident: a published (indexed) localized
  // content page must carry the same "Last updated" <time> element as its
  // English counterpart. A draft/preview page (noindex), a tool page (has
  // #app, not rendered by ContentPageLayout) and a locale's home page
  // (HomePageLayout never shows this line - dist/<locale>/index.html, no
  // slug segment) are excluded, so only guard 7's counterpart is checked here.
  const isNoindex = Boolean(page.document.querySelector('meta[name="robots"][content*="noindex"]'));
  const isToolPage = Boolean(page.document.querySelector('#app'));
  const isLocaleHome = /^dist\/[a-z]{2,3}(?:-[a-z0-9]+)?\/index\.html$/.test(page.relPath);
  if (!isToolPage && !isLocaleHome && !isNoindex && !hasLastUpdatedDate(page.document)) {
    page.error('Missing "Last updated" <time datetime> - a shallow git clone cannot date this page (src/site-lib/gitLastModified.js)');
  }

  for (const problem of localizedPageProblems({
    relPath: page.relPath,
    document: page.document,
    sitemapLocs,
  })) {
    page.error(problem);
  }
}

// hreflang groups must be reciprocal and must point at a real self-canonical
// document. This intentionally does not require every language on every page:
// publication is per article, not per locale.
for (const alternate of alternateLinks) {
  if (!alternate.href || alternate.hreflang === 'x-default') continue;
  const target = pagesByCanonical.get(alternate.href);
  if (!target) {
    console.error(`[ERROR] ${alternate.relPath}: hreflang ${alternate.hreflang} target is not a built canonical page: ${alternate.href}`);
    hasError = true;
    continue;
  }
  if (alternate.canonical && !alternateLinks.some(
    (candidate) => candidate.canonical === alternate.href && candidate.href === alternate.canonical,
  )) {
    console.error(`[ERROR] ${alternate.relPath}: hreflang ${alternate.hreflang} target does not link back reciprocally`);
    hasError = true;
  }
  const targetLanguage = target.document.documentElement.getAttribute('lang');
  if (targetLanguage && targetLanguage !== alternate.hreflang) {
    console.error(`[ERROR] ${alternate.relPath}: hreflang ${alternate.hreflang} does not match target html lang ${targetLanguage}`);
    hasError = true;
  }
}

// 2026-09-14 shallow-clone incident: sitemap.xml.js omits <lastmod> for a URL
// whose date is unknowable rather than fake one (see gitLastModified.js's
// header comment), so a shallow build produces a sitemap that is silently
// missing dates instead of failing loudly. Every <url> must carry one.
if (sitemapXml) {
  for (const loc of sitemapUrlsMissingLastmod(sitemapXml)) {
    console.error(`[ERROR] sitemap.xml: missing <lastmod> for ${loc}`);
    hasError = true;
  }
}

// 2026-10-07: the sitemap file itself stays out of search (see sitemapIsNoindexed).
const vercelConfig = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'vercel.json'), 'utf8'));
if (!sitemapIsNoindexed(vercelConfig)) {
  console.error('[ERROR] vercel.json: /sitemap.xml needs an X-Robots-Tag: noindex header rule');
  hasError = true;
}

// Every built page answers Accept: text/markdown from its sibling .md twin
// (middleware.ts); a page without one, other than the documented exceptions,
// silently gets the Markdown 404.
const pagePaths = htmlFiles
  .map((file) => path.relative(distDir, file).split(path.sep).join('/'))
  .filter((rel) => rel.endsWith('index.html'))
  .map((rel) => `/${rel.slice(0, -'index.html'.length)}`);
for (const pagePath of pagesMissingMarkdownTwin(pagePaths, (twin) => fs.existsSync(path.join(distDir, twin)))) {
  console.error(`[ERROR] ${pagePath}: no Markdown twin in dist (add it to a *.md.ts route, or to NO_MARKDOWN_TWIN if intended)`);
  hasError = true;
}

if (hasError) {
  process.exit(1);
} else {
  console.log(`✅ SEO invariants passed for all ${htmlFiles.length} pages.`);
}
