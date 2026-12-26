#!/usr/bin/env node
/**
 * Some chunks must never be in a page's first paint. This is what proves it.
 *
 * Two kinds are listed below. Form-field detection is Sign-only work. The two
 * PDF libraries are every tool's work, but none of it until somebody opens a
 * file, and together they are 1 MB (DEBT-20: pdf-lib alone was eager on all
 * eleven tool pages and on both home pages, because five shape modules imported
 * it for a colour constructor).
 *
 * Nothing in the language stops a future `import { detectPageRegions } from
 * '...'`, or an `import { rgb } from '@cantoo/pdf-lib'`, at the top of a shared
 * module from pulling the whole thing into the chunk every tool loads on first
 * paint. It would still build, still pass every unit test, and still work. It
 * would just cost every visitor a payload they have no use for, silently. That
 * is exactly how pdf-lib got there, and it sat there unnoticed because the
 * chunk was named `es.<hash>.js` after the package's entry file.
 *
 * So this walks the built output the way a browser does. For each tool page it
 * takes the real entry points (the island's `component-url`, its renderer, any
 * `<script src>` and any `modulepreload` - a preload is a download, so it
 * counts as eager), follows **static** imports transitively, and fails if a
 * lazy-only chunk turns up in that set. Dynamic `import()` is deliberately not
 * followed: that is the whole mechanism being protected.
 *
 * Runs after `npm run build`, beside `test:csp` and `test:weight`, because
 * chunking is a property of the bundle and `astro dev` does not have one.
 *
 * ARCH-24 put all five of these modules behind one entry point,
 * `detectFormFields.ts`. Step A stopped the hook assembling `formWidgets.js`,
 * `formGrid.js`, `formCells.js` and `fieldRegions.js` itself; a follow-up
 * closed the last gap by having the entry point export `pageGeometry` and
 * re-export `toPageTextRuns`, so the hook no longer reaches `pageInk.js` (for
 * the page geometry) or `textRuns.js` directly either. With every production
 * importer of `pageInk.js` now behind the one entry point, it no longer builds
 * as a chunk of its own - confirmed on the built output - so the five rows
 * this list used to carry (two, after step A) collapse to the one below. A
 * future source (OCR, metadata extraction) is exactly the kind of thing that
 * must not land in everyone's first paint either, and inherits this guard
 * through the entry point rather than needing its own row.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fullClosure, pageEntries, staticClosure } from './precacheClosure.mjs';
import { isEntry } from './is-entry.mjs';

const DEFAULT_DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');

/**
 * Chunks no page may load eagerly, by the module each is named after.
 *
 * Rollup names a chunk after its entry module, so this is keyed on the source
 * file's name rather than a hash. If that naming ever changes, the guard would
 * quietly match nothing - which is what the non-vacuity check below is for.
 * The two library rows are only this legible because `astro.config.mjs` names
 * those chunks deliberately; read the comment there before renaming either.
 *
 * `reachableFrom` is the other half of each row, and it is not optional
 * bookkeeping. Absence alone is cheap to satisfy: delete the feature and the
 * guard goes green. So each row also names pages that must still reach the
 * chunk *lazily*, which is what proves the deferral works rather than that the
 * code is gone. List the pages whose core job needs it, not every page that
 * touches it.
 */
const LAZY_ONLY = [
  // MEM-44: the code a tool loads late is grouped per tool (`<tool>-late`), so these rows name the bundle that
  // now holds each module. Each keeps its meaning: never in a first paint, reachable from the pages listed.
  { chunk: /^sign-vendor\./, why: "Sign's font library and what it pulls in (MEM-44): the third-party half of Sign's late code, a file of its own so an edit to Sign does not re-download it", reachableFrom: ['sign', 'he/sign', 'id/sign'] },
  { chunk: /^sign-late\./, why: "Sign's late code, field detection among it - the one entry point (ARCH-24, MEM-44)", reachableFrom: ['sign'] },
  {
    chunk: /^pdf-lib\./,
    why: 'pdf-lib, 628 KiB: nothing needs it until a file is opened',
    // Every tool that writes a PDF. /pdf-to-image/ is deliberately absent: it
    // reads with pdf.js and never builds a document, so it should not reach
    // pdf-lib at all, and listing it here would make that a requirement.
    reachableFrom: ['sign', 'redact', 'highlight-pdf', 'merge', 'split', 'compress', 'unlock', 'image-to-pdf', 'scan-to-pdf', 'organize-pdf', 'rotate-pdf', 'remove-pages', 'add-page-numbers-to-pdf', 'extract-pdf-pages'],
  },
  {
    chunk: /^pdf\./,
    why: 'pdf.js, 421 KiB: nothing needs it until a file is opened',
    // Already true when this row was added, and guarded so it stays true.
    // `/^pdf\./` needs the literal dot: it must not also match `pdf-lib.`,
    // whose row is right above and means something different.
    reachableFrom: ['sign', 'redact', 'compress', 'split', 'pdf-to-image'],
  },
  {
    chunk: /^scan-late\./,
    why: 'Scan\'s warp, filters, edge guess (SCAN-01) and live camera (SCAN-08): nothing loads them until a photo is in or Start scanning (MEM-44)',
    reachableFrom: ['scan-to-pdf'],
  },
  { chunk: /^page\.worker-/, why: "Scan's page worker (SCAN-21): the pipeline starts it once the first photo is in", reachableFrom: ['scan-to-pdf'] },
  { chunk: /^highlight-late\./, why: "Highlight's late code, the rough.js pencil outline loaded on the first open mark among it (READ-13, MEM-44)", reachableFrom: ['highlight-pdf'] },
  { chunk: /^editor-late\./, why: 'the editors\' late code: rough.js and its pencil hatch (READ-13, READ-14), the PDF writers (MEM-44)', reachableFrom: ['highlight-pdf', 'sign', 'redact'] },
];

/**
 * Pages to check. Every one must be free of the list above.
 *
 * All ten tool pages and their four landing variants, both localized tool pages, and both home pages. The home
 * pages are here because that is where this last went wrong unseen: the Hebrew
 * home was carrying 628 KiB of pdf-lib through the editor registry, and no
 * budget or ratchet said a word. '' is the site root.
 */
const PAGES = [
  '', 'he',
  'sign', 'redact', 'merge', 'compress', 'compress-image', 'split',
  'unlock', 'image-to-pdf', 'scan-to-pdf', 'organize-pdf', 'rotate-pdf', 'remove-pages',
  'add-page-numbers-to-pdf', 'extract-pdf-pages', 'pdf-to-image', 'highlight-pdf',
  'he/sign', 'he/merge', 'he/compress', 'id/sign', 'id/compress', 'id/redact', 'id',
  'about', 'blur-vs-blackout-vs-delete-pdf', 'he/photo-and-signature-size-for-forms',
];

/**
 * MEM-37: the home page's bundle (`home.js`) belongs to the home pages alone. A page script that also runs on tool
 * pages (OfflineProof, VideoPoster, PinnedNotes) once counted as "home" and dragged its 121 KB onto /sign/.
 *
 * MEM-41: the guard must prove it looked. The home pages are not listed by hand: they are the built pages that carry
 * HOME_MARKER, which only HomePageLayout.astro writes (`<main id="home-content">`) and which is not the bundle
 * itself, so a bundle loading somewhere new cannot make a page "home". It fails when no file matches the chunk, when
 * the marker finds no pages or not `/`, and when a home page does not load the chunk on first paint.
 */
const HOME_CHUNK = /^home\./;
const HOME_MARKER = 'id="home-content"';

const pagePath = (page) => (page ? `/${page}/` : '/');
const pageOf = (relative) => (relative === 'index.html' ? '' : relative.replace(/\/?index\.html$/, '').replace(/\.html$/, ''));

/** The built pages rendered by the home layout, as page names ('' is the site root). */
export function homePagesOf(files) {
  return new Set([...files].filter(([relative, html]) => relative.endsWith('.html') && html.includes(HOME_MARKER)).map(([relative]) => pageOf(relative)));
}

/** MEM-37, MEM-41: the home bundle exists, the home pages (derived) load it on first paint, no other page does. */
export function homeBundleErrors(view, homeChunk = HOME_CHUNK) {
  const errors = [];
  const shared = view.paths.filter((file) => file.startsWith('shared/')).map((file) => file.slice('shared/'.length));
  if (!shared.some((file) => homeChunk.test(file))) {
    errors.push(`No file in dist/shared matches ${homeChunk} (the home pages' bundle). The \`home\` group of astro.config.mjs was renamed or dropped, so the home-only check below looked at nothing.`);
  }
  const homePages = homePagesOf(view.files);
  if (homePages.size === 0 || !homePages.has('')) {
    errors.push(`No built page carries ${HOME_MARKER} (found: ${[...homePages].map(pagePath).join(', ') || 'none'}), or not the site root. HomePageLayout.astro lost its marker, so the home pages cannot be told from the rest.`);
  }
  for (const [relative, html] of view.files) {
    if (!relative.endsWith('.html')) continue;
    const page = pageOf(relative);
    const eager = names(staticClosure(view, pageEntries(html)));
    const homeFiles = [...eager].filter((file) => homeChunk.test(file));
    if (homePages.has(page)) {
      if (homeFiles.length === 0) errors.push(`${pagePath(page)} is a home page (${HOME_MARKER}) but does not load the home bundle ${homeChunk} on first paint.`);
    } else if (homeFiles.length > 0) {
      errors.push(
        `${pagePath(page)} loads ${homeFiles.join(', ')} (the home pages' bundle) on first paint.\n`
        + '    A client script that runs on this page is classified as home in astro.config.mjs\n'
        + '    entryKind(). Only entries listed in HOME_ENTRY may be home; the rest are site-wide.',
      );
    }
  }
  return errors;
}

/**
 * MEM-37, MEM-48: the UI glue (`ui.js`: Preact, its hooks, the code the home page, /open/
 * and the tools share, the draft hash, the pinned-notes widget) is for pages that have an island. The island client entry
 * once counted as site-wide and folded into site.js, which hauled Preact onto every static content page.
 */
const ISLAND_RUNTIME = /^ui\./;
// MEM-48: the files `ui.js` replaced. One built again means a regrouping split the glue back into requests.
const MERGED_INTO_UI = ['preact', 'preact-hooks', 'signals', 'islands-tools', 'home-tools', 'sha256'];
// Pages that must carry `ui.js` on first paint, the proof that the merge landed where the island pages load it.
const UI_PAGES = ['', 'redact', 'sign'];

/**
 * PDK-37: no island is passed a signal, yet the renderer's lazy `import('@preact/signals')` put the library in the
 * UI glue every island page loads. astro.config.mjs (noSignals) swaps it for an empty module in the client build.
 */
export const SIGNALS_MARK = 'preact-signals';

export function signalsErrors(view) {
  const errors = [];
  for (const [relative, text] of view.files) {
    if (relative.endsWith('.js') && text.includes(SIGNALS_MARK)) {
      errors.push(`dist/${relative} carries @preact/signals (PDK-37). noSignals in astro.config.mjs keeps it out of the client build; something imports it by another name, or the plugin was dropped.`);
    }
    if (relative.endsWith('.html') && text.includes(`data-${SIGNALS_MARK}=`)) {
      errors.push(`dist/${relative} hands an island a signal, and the client build has no signals library (PDK-37, astro.config.mjs noSignals). Pass a plain value, or drop that plugin and this check together.`);
    }
  }
  return errors;
}

/**
 * src/data/tools.js is the pages' copy (titles, how-to, FAQ), already in the HTML. The home islands once imported it
 * for a tool's name and sent all of it again as script, 24 KB brotli. An island reads names from src/lib/app/toolIds.ts.
 */
export const PAGE_COPY_MARK = 'seoDescription';

export function pageCopyErrors(view) {
  return [...view.files]
    .filter(([relative, text]) => relative.endsWith('.js') && text.includes(PAGE_COPY_MARK))
    .map(([relative]) => `dist/${relative} carries the tool pages' copy (src/data/tools.js). A client module imports it: read names and links from src/lib/app/toolIds.ts instead.`);
}

/**
 * PDK-37: /drive/ once downloaded all of the tools' shared file (78 KB brotli) for two small modules it shares with
 * them, which astro.config.mjs now puts in `ui` (UI_DRIVE_SHARED). test:weight lists /drive/, but its limit is far
 * too loose to notice, so this is its guard. The same holds for the editors' code and any one tool's.
 */
const TOOL_CODE = /^(?:tools-common|editor-core|[\w-]+-tool)\.js$/;

export function driveBundleErrors(view) {
  const html = view.files.get('drive/index.html');
  if (html === undefined) return ['dist/drive/index.html is missing - the /drive/ check looked at nothing.'];
  if (!view.paths.includes('shared/tools-common.js')) {
    return ['No dist/shared/tools-common.js (the tools\' shared file). It was renamed or dropped, so the /drive/ check looked at nothing.'];
  }
  const tool = [...names(staticClosure(view, pageEntries(html)))].filter((file) => TOOL_CODE.test(file));
  if (tool.length === 0) return [];
  return [`/drive/ loads ${tool.join(', ')} on first paint (PDK-37). The Drive panel now imports a module the tools share: add it to UI_DRIVE_SHARED in astro.config.mjs, or import() it where it is used.`];
}

/**
 * The glyph table of src/editor/text/fontCoverageTable.js is for checking text, which only Sign does. It was 12 KB
 * brotli of editor-core.js on Redact and Highlight too, until Sign began registering it (src/tools/sign/lib/fontCoverageData.ts).
 */
export const COVERAGE_TABLE_MARK = /Arimo-Regular\.ttf"?:\[\[/;

export function coverageTableErrors(view) {
  const holders = [...view.files]
    .filter(([relative, text]) => relative.endsWith('.js') && COVERAGE_TABLE_MARK.test(text))
    .map(([relative]) => relative);
  if (holders.join() === 'shared/sign-tool.js') return [];
  return [`The font coverage table is in ${holders.map((file) => `dist/${file}`).join(', ') || 'no built file'}, expected dist/shared/sign-tool.js alone. Only fontCoverageData.ts imports the table, and only Sign imports that.`];
}

/** Dist as the pure closure functions see it: every text file, plus the list of all paths. */
function readDist(dist) {
  const files = new Map();
  const paths = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else {
        const relative = path.relative(dist, full).split(path.sep).join('/');
        paths.push(relative);
        if (/\.(?:html|js|css)$/.test(relative)) files.set(relative, fs.readFileSync(full, 'utf8'));
      }
    }
  };
  walk(dist);
  return { files, paths };
}

const STRIP = /^(?:_astro|shared)\//;
const names = (closure) => new Set([...closure].filter((file) => STRIP.test(file)).map((file) => file.replace(STRIP, '')));

/**
 * MEM-44: a tool's late code comes as `<tool>-late.js`, code several editors share as `editor-late.js` and code
 * other tools share rides in `tools-common.js` (MEM-46). Three promises, read off every built page (not only PAGES):
 *   1. no page loads a `*-late.js` on first paint (a late group that became eager costs every visit);
 *   2. `<tool>-late.js` is in the closure of that tool's pages only, the ones that load `<tool>-tool.js` eagerly,
 *      so no tool carries another tool's code; `editor-late.js` only in Sign, Redact and Highlight; `enhance-late.js` only in Scan and Highlight;
 *   3. a page's lazy JS file count stays at its measured figure, the files a worker install fetches beyond what
 *      the page loaded (pdf.js, pdf-lib and the workers are the engine and not counted).
 */
const LATE = /^(?:[\w-]+-late|sign-vendor)\.js$/;
// Every late bundle expected today. One going missing means a grouping rule broke, not that the code is gone.
const EXPECTED_LATE = ['sign-late', 'sign-vendor', 'redact-late', 'scan-late', 'compress-late', 'merge-late', 'highlight-late', 'editor-late', 'enhance-late'];
const EDITOR_TOOL_BUNDLES = ['sign-tool.js', 'redact-tool.js', 'highlight-tool.js'];
// enhance-late.js (page straightening) is Scan's and Highlight's alone.
const ENHANCE_TOOL_BUNDLES = ['scan-tool.js', 'highlight-tool.js'];
const ENGINE = /^(?:pdf|pdf-lib)\.js$|[Ww]orker/;
// Set to the measured counts. Budgets only go down. A page with no entry is not an island page and has 1.
// MEM-48: sha256 is in ui.js, eager, and there is no signals file (PDK-37 leaves the library out), so each page lost those two.
const LAZY_FILE_BUDGET = { '': 0, he: 0, sign: 3, 'he/sign': 3, 'id/sign': 3, redact: 2, 'highlight-pdf': 3, merge: 1, 'he/merge': 1, compress: 1, 'he/compress': 1, 'id/compress': 1, 'id/redact': 2, id: 0, 'compress-image': 1, 'scan-to-pdf': 2, split: 0, unlock: 0, 'image-to-pdf': 0, 'organize-pdf': 0, 'rotate-pdf': 0, 'remove-pages': 0, 'add-page-numbers-to-pdf': 0, 'extract-pdf-pages': 0, 'pdf-to-image': 0, 'he/split': 0, 'he/image-to-pdf': 0, 'he/pdf-to-image': 0 };

/** Runs the whole check; `io.dist` overrides dist/ for tests. Returns the exit code. */
export function main(argv = [], io = {}) {
  io = { log: console.log, error: console.error, dist: DEFAULT_DIST, ...io };
  const DIST = io.dist;
  // MEM-31: chunks are dist/shared/<name>.js; only the workers are still content-hashed in dist/_astro.
  const ASSET_DIRS = ['_astro', 'shared'].map((dir) => path.join(DIST, dir));
  const errors = [];
  const notes = [];

  if (!ASSET_DIRS.every((dir) => fs.existsSync(dir))) {
    io.error('No dist/_astro or dist/shared. Run `npm run build` first.');
    return 1;
  }

  const view = readDist(DIST);

  // Non-vacuity, first: a guard that matches nothing passes forever. Every
  // lazy-only module must still exist as a chunk of its own, or the chunk naming
  // changed underneath this check and it is no longer looking at anything.
  const built = ASSET_DIRS.flatMap((dir) => fs.readdirSync(dir));
  for (const { chunk, why } of LAZY_ONLY) {
    if (!built.some((file) => chunk.test(file))) {
      errors.push(`No built chunk matches ${chunk} (${why}). Chunk naming changed, so this guard is blind - fix the pattern, do not delete the row.`);
    }
  }

  errors.push(...homeBundleErrors(view));
  errors.push(...signalsErrors(view));
  errors.push(...pageCopyErrors(view));
  errors.push(...driveBundleErrors(view));
  errors.push(...coverageTableErrors(view));

  for (const page of PAGES) {
    const html = view.files.get(path.posix.join(page, 'index.html'));
    if (html === undefined) {
      errors.push(`dist/${page}/index.html is missing - PAGES is stale.`);
      continue;
    }
    const entries = pageEntries(html);
    const eager = names(staticClosure(view, entries));
    for (const { chunk, why } of LAZY_ONLY) {
      const leaked = [...eager].filter((file) => chunk.test(file));
      if (leaked.length > 0) {
        errors.push(
          `/${page}/ loads ${leaked.join(', ')} (${why}) on first paint.\n`
          + '    Something now imports it statically from a chunk this page already loads.\n'
          + '    Find that import and put it behind a dynamic import() on the path that\n'
          + '    actually needs it. Do not delete the row.',
        );
      }
    }
    if (!html.includes('<astro-island')) {
      const runtime = [...eager].filter((file) => ISLAND_RUNTIME.test(file));
      if (runtime.length > 0) {
        errors.push(
          `/${page}/ has no island but loads ${runtime.join(', ')} (Preact's runtime) on first paint.\n`
          + '    The island client entry is classified as site-wide in astro.config.mjs entryKind().\n'
          + '    It is its own kind, `client`, so pages without an island never load it.',
        );
      }
    }
    // And prove the mechanism still works, rather than only that the chunk is
    // absent: a feature deleted outright would pass the check above.
    const owed = LAZY_ONLY.filter(({ reachableFrom }) => reachableFrom.includes(page));
    if (owed.length > 0) {
      const reachable = names(fullClosure(view, entries));
      const unreachable = owed
        .filter(({ chunk }) => ![...reachable].some((file) => chunk.test(file)))
        .map(({ why }) => why);
      if (unreachable.length > 0) {
        errors.push(`/${page}/ cannot reach ${unreachable.join('; ')} even lazily - that work could never run.`);
      } else {
        notes.push(`/${page}/ reaches ${owed.length} lazy-only chunk(s), none on first paint`);
      }
    }
  }



  // MEM-46: tools-late was folded into tools-common and swInstallReport into site; a regrouping that builds either
  // file again undoes it (two more requests on every first visit).
  for (const folded of [['tools-late', 'tools-common'], ['swInstallReport', 'site']]) {
    if (built.includes(`${folded[0]}.js`)) errors.push(`dist/shared/${folded[0]}.js exists: folded into ${folded[1]} by MEM-46, a regrouping undid it.`);
  }
  // And proof the folded code landed where it was meant to, not in some other eager file: the install report's
  // exported function is named in site.js.
  if (!fs.readFileSync(path.join(DIST, 'shared', 'site.js'), 'utf8').includes('reportSwInstallFailures')) {
    errors.push('dist/shared/site.js does not carry reportSwInstallFailures: src/site-lib/swInstallReport.ts left the site bundle (MEM-46).');
  }
  // MEM-48: one file holds the UI glue. It exists, the files it replaced do not, and the island pages load it on first paint.
  if (!built.includes('ui.js')) errors.push('No dist/shared/ui.js: the UI glue group of astro.config.mjs (MEM-48) is not built.');
  for (const name of MERGED_INTO_UI) {
    if (built.includes(`${name}.js`)) errors.push(`dist/shared/${name}.js exists: merged into ui.js by MEM-48, a regrouping undid it.`);
  }
  for (const page of UI_PAGES) {
    const html = view.files.get(path.posix.join(page, 'index.html'));
    if (html === undefined) errors.push(`dist/${page}/index.html is missing - UI_PAGES is stale.`);
    else if (!names(staticClosure(view, pageEntries(html))).has('ui.js')) errors.push(`/${page}/ does not load ui.js on first paint: the island pages carry the UI glue in that one file (MEM-48).`);
  }
  const lateBuilt = built.filter((file) => LATE.test(file));
  for (const name of EXPECTED_LATE) {
    if (!lateBuilt.includes(`${name}.js`)) errors.push(`No dist/shared/${name}.js: a late bundle of astro.config.mjs (MEM-44) is not built, so its modules are loose files again.`);
  }
  for (const [relative, html] of view.files) {
    if (!relative.endsWith('index.html') && !relative.endsWith('.html')) continue;
    const page = relative === 'index.html' ? '' : relative.replace(/\/?index\.html$/, '').replace(/\.html$/, '');
    const entries = pageEntries(html);
    const eager = names(staticClosure(view, entries));
    const reach = names(fullClosure(view, entries));
    for (const file of eager) {
      if (LATE.test(file)) errors.push(`/${page}/ loads ${file} on first paint. A late bundle holds only modules no entry reaches statically (astro.config.mjs lateBundleOf).`);
    }
    for (const file of reach) {
      if (!LATE.test(file)) continue;
      const owner = file.replace(/-(?:late|vendor)\.js$/, '');
      const shared = owner === 'editor' ? EDITOR_TOOL_BUNDLES : owner === 'enhance' ? ENHANCE_TOOL_BUNDLES : null;
      const allowed = shared ? shared.some((bundle) => eager.has(bundle)) : eager.has(`${owner}-tool.js`);
      if (!allowed) errors.push(`/${page}/ lists ${file} but does not run the ${owner === 'editor' ? 'Sign, Redact or Highlight' : owner === 'enhance' ? 'Scan or Highlight' : owner} tool: a tool's late bundle may be reached by its own pages only.`);
    }
    if (page in LAZY_FILE_BUDGET) {
      const lazy = [...reach].filter((file) => /\.js$/.test(file) && !eager.has(file) && !ENGINE.test(file));
      if (lazy.length > LAZY_FILE_BUDGET[page]) {
        errors.push(`/${page}/ has ${lazy.length} lazy JS files (${lazy.join(', ')}), budget ${LAZY_FILE_BUDGET[page]}. Each is a request on a first visit (MEM-44).`);
      } else {
        notes.push(`/${page}/ lazy JS files: ${lazy.length} of ${LAZY_FILE_BUDGET[page]}`);
      }
    }
  }

  if (errors.length > 0) {
    io.error('Lazy-module check failed:\n');
    for (const error of errors) io.error(`  - ${error}`);
    return 1;
  }

  io.log(`Lazy-module check passed: ${PAGES.length} pages, none loads a lazy-only chunk eagerly.`);
  for (const note of notes) io.log(`  ${note}`);

  return 0;
}

if (isEntry(import.meta.url)) process.exit(main(process.argv.slice(2)));
