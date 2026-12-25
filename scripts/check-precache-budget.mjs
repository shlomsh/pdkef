import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { pageHash } from './pageHash.mjs';
import { findRepoOnlyFiles } from './repoOnlyFiles.mjs';
import { isImportStub, isReexportStub } from './dropStubRequests.mjs';
import { ruleKeys } from './linkClientSheets.mjs';
import { describeUiIcons, misplacedUiIcons, readUiIcons } from './uiIcons.mjs';

/*
 * Budgets what the service worker downloads: the shell, the closure of
 * each page (dist/precache-manifest.json, "pages"), and, since MEM-35, the
 * largest single-page install, summed in brotli bytes at
 * the quality check-page-weight.js uses. Also refuses a page whose closure
 * carries another tool's island entry chunk or lacks its own, and any
 * script, style or wasm file in dist/_astro/ that no list of the install names.
 *
 * These are budgets, not ratchets (CLAUDE.md): a number is raised only by a
 * decision, never to make a red run green. Measured 2026-10-27 (brotli bytes, from `--table`):
 *
 *     shell                          360,580   (41 urls)
 *     whole install                3,203,299   (183 urls, shell plus every page)
 *     /sign/ and /he/sign/         1,453,772   (heaviest tool)
 *     /redact/                       978,780
 *     / and /he/                     151,553 / 148,841   (carry the Redact sample PDF)
 *     heaviest article (/open/)       35,329
 *
 * MEM-35 (2026-11-11), after the worker stopped installing the whole app and the policy dropped the
 * sample PDF, guide media and codec wasm: shell 319,995 (49 urls); whole app, no longer installed at
 * once, 2,788,676 (245 urls); largest single-page install 1,406,074 (/he/sign/, 86 urls); / 110,968.
 *
 * Per-page budgets are the heaviest measured closure of their kind plus 15 to
 * 20% headroom (tool pages: 1,700,000, +17%). The install budget is a decision, not headroom (see below).
 */
export const BUDGETS = {
  shell: 460_000,
  tool: 1_700_000, // measured 1,453,772 for /sign/ (and /he/sign/), +17%
  home: 132_000, // measured 110,968 for / (107,418 /he/), +19%: MEM-35 took the Redact sample PDF out of the list (was 180,000)
  // MEM-48: owner-approved rise (2026-11-12): /open/ and /drive/ now load the one UI file, which carries ~8 KB of
  // home and tool glue they do not use; measured 44,156 for /open/ in a build with the real notes.
  // MEM-45: owner-approved rise (2026-11-12): the page-measure code (request counts, LCP, open and export time)
  // adds ~850 B to /shared/ui.js; measured 45,146 for /open/ with the real notes (45,200 approved).
  // MEM-45: owner-approved rise (2026-11-12): the first-view cohort (`since`) and the second-destination sender
  // add ~360 B; measured 45,504 for /open/ (45,600 approved).
  // MEM-45: owner-approved rise (2026-11-12): device, browser, operating system and referrer buckets on the
  // second destination add ~610 B; measured 46,114 for /open/ (46,200 approved). MEM-50 looks at why every
  // telemetry change lands on this page.
  // MEM-45: owner-approved rise (2026-11-13): the page view's mount time and the result helpers for hand-offs
  // and Drive saves add ~100 B; measured 46,269 for /open/ with the real notes (46,300 approved).
  // DRIVE-11: owner-approved rise (2026-11-14): the shared Open with chooser shows while a Drive file is still
  // downloading and holds a tool picked early, ~100 B; measured 46,373 for /open/ in a local build, which has
  // no notes store (46,400 approved).
  // SCAN-58/59/60: owner-approved rise (2026-11-14): no /open/ file grew; the island uid Astro writes into
  // /open/index.html changed with the build and compresses 24 B worse; measured 46,413 (46,500 approved).
  // MEM-45 owner-approved rise (2026-11-15): the home page, /open/ and /drive/ name themselves on a hand-off;
  // measured 46,506 locally, CI's build with notes runs about 55 B larger (46,600 approved).
  // PDK-146: owner-approved rise (2026-12-13): the step diary (last 20 page steps, sent only with an error
  // report) lives in /shared/site.js with the error reporter, +449 B; measured 46,691 for /open/ locally
  // against 46,242 on main, CI's build runs about 55 B larger (46,800 approved).
  // PDK-147: owner-approved rise (2026-12-14): every mapped JS file carries the error tracker's chunk id (a one-line prefix
  // and a trailing comment, ~130-145 B brotli each), so error stacks resolve to source; measured 47,248 for /open/
  // locally, CI runs about 55 B larger (47,400 approved).
  // PDK-147: owner-approved rise (2026-12-14): every error report also goes to the analytics host's error tracking as a
  // `$exception` with chunk ids and our context; /shared/site.js +419 B; measured 47,667 for /open/ locally,
  // CI runs about 55 B larger (47,800 approved).
  // PDK-147: owner-approved rise (2026-12-14): error reports carry the scrubbed message (Sign's FORM-11 scrubber,
  // now shared), up to 3 causes and 20 frames; /shared/site.js +563 B; measured 48,230 for /open/ locally,
  // CI runs about 55 B larger (48,350 approved).
  // PDK-147: owner-approved rise (2026-12-14): on-device storage gets time limits and reports a blocked open
  // (draftIdb.ts with withDeadline); /shared/ui.js +314 B; measured 48,544 for /open/ locally, CI runs about
  // 55 B larger (48,650 approved).
  // PDK-147: owner-approved rise (2026-12-14): time limits measure silence when the work reports progress, with a
  // ceiling (withDeadline's progress and max); measured 48,659 for /open/ locally, CI runs about 55 B larger
  // (48,750 approved).
  // Launch: owner-approved rise (2026-12-15): errors we raise carry their facts and group by name, step and tool
  // (diagnosedError.ts, exceptionEvent.ts, the watchdog's facts); measured 49,301 for /open/ locally, CI runs about
  // 55 B larger (49,400 approved).
  // Launch: owner-approved rise (2026-12-15): one error class per case on three pillar bases (document, code,
  // work); /open/ carries the bases and the on-device store's three cases; measured 49,499 locally (49,600 approved).
  // Owner-approved rise (2026-12-16): every time limit counts only visible, awake time (watchdog.ts's clock, also
  // the editor's open limit), and error facts carry size and page-count bands; measured 49,843 for /open/ locally
  // (50,000 approved, room for CI's larger build).
  // Owner-approved rise (2026-12-16): the on-device store's stall report says how much a slow transaction wrote
  // (draftIdb.ts); /open/ measured 50,139 locally (50,300 approved).
  // Owner-approved rise (2026-12-16): the chunk-reload guard keeps its record in window.name when per-tab storage is unusable,
  // and dropped reports say what kind of parse error; /open/ measured 50,492 locally (50,550 approved).
  // PDK-158: owner-approved rise (2026-12-17): a just-picked file rides a chunk-failure reload (~435 B in /shared/ui.js),
  // and the chunk_load drop names the failed file (/shared/site.js); /open/ measured 51,444 locally against 50,512 on
  // main, CI's build runs about 55 B larger (51,550 approved).
  // PDK-162: owner-approved rise (2026-12-20): a failed on-device save says how much it was storing and what the
  // device had; /open/ measured 51,681 locally, CI's build runs about 55 B larger (51,800 approved).
  // PDK-167: owner-approved rise (2026-12-20): a save writes the marks alone, beside the stored PDF, and entries saved
  // the old way still open; /open/ measured 52,060 locally, CI's build runs about 55 B larger (52,200 approved).
  // PDK-165: owner-approved rise (2026-12-20): Redact reports roughly how big an opened file and the device are, and
  // hears of every failure so it can lower its memory for drawn pages; /open/ measured 52,538 locally against 52,117 on
  // the base, CI's build runs about 55 B larger (52,600 approved).
  // PDK-170: owner-approved rise (2026-12-21): an error report names the failures the page saw just before it, and a
  // message is cut only between whole facts; /shared/site.js +323 B; /open/ measured 52,832 locally against 52,509 on
  // the base, CI's build runs about 55 B larger (52,950 approved).
  // PDK-181: owner-approved rise (2026-12-22): Redact's check of the saved copy says how it ended, why it held the copy
  // and what the person did; /open/ measured 53,172 locally, CI's build runs about 55 B larger (53,300 approved).
  // PDK-243: owner-approved rise (2026-12-25): every error report names what failed and why, with its cause chain, a
  // timeline, and device, network and open-file facts; CI measured 51,769 for /open/ before it. A build without the
  // PostHog tool measures 55,447; its chunk ids add about 415 B over the page's five scripts (55,900 approved).
  // PDK-20: owner-approved rise (2026-12-25): the Google Drive trademark line in the footer and its styles add 71 B;
  // measured 56,132 for /open/ against 56,061 on main, chunk ids included, 56,144 with PR 73 (56,400 approved).
  other: 56_400, // was 55,900, 53,300, 52,950, 52,600, 52,200, 51,800, 51,550, 50,550, 50,300, 50,000, 49,600, 49,400, 48,750, 48,650, 48,350, 47,800, 47,400, 46,800, 46,600, 46,500, 46,400, 46,300, 46,200, 45,600, 45,200, 44,200, 42,000 before MEM-48 (measured 35,329 for /open/, +19%)
  // Not headroom: a decision (MEM-15, MEM-35). The worker installs only the tools a person uses, so a first
  // visit costs the `/` document plus one page's closure: the heaviest of those (see installPaths) stays under this.
  // MEM-35 lowered it from the whole-app 5,000,000 (3,203,299 measured, 183 urls) to the single-page line.
  install: 1_500_000, // measured 1,407,385 for /he/sign/ (the `/` document plus its closure; MEM-40 took the home closure out), +6.6%
};

// A localized home is `/` or `/<xx>/`.
const HOME_PAGE = /^\/(?:[a-z]{2}\/)?$/;

/*
 * Source-level cross-tool imports are already refused by test:module-boundaries
 * (a tool may not import another tool), so this check does not re-derive them.
 * It catches the build-level leak: a shared chunk that grew another tool's
 * island, or a manifest that listed one.
 */

// Tool islands are the Pdf*Tool entry chunks Astro names in component-url.
// MEM-25: /site/Pdf<X>Tool.js is the stable name; a hashed /_astro/ name still counts.
// MEM-37: dropStubRequests.mjs points component-url at the tool's chunk, /shared/<tool>-tool.js.
export const TOOL_ISLAND = /^\/(?:(?:_astro|site)\/Pdf\w+Tool(?:\.[\w-]+)?|shared\/[a-z-]+-tool)\.js$/;

// `sizes` holds only files that exist in dist/; a listed URL with no entry is reported by findMissingFiles.
export function closureBytes(files, sizes) {
  let total = 0;
  for (const f of new Set(files)) total += sizes[f] ?? 0;
  return total;
}

// Every URL some page's install could name: the shell plus every page closure, each URL once. The worker never
// installs all of them at once (MEM-35); this is what the orphan check measures against.
export function installUrls({ shell, pages }) {
  return [...new Set([...shell, ...Object.values(pages).flat()])];
}

// MEM-35, MEM-40: what the worker installs for one page: that page's closure plus the one `/` document
// (the build check, not a fallback), each URL once; `/` itself keeps its closure. Mirrors
// installPaths in public/sw.js (a classic script cannot import this); sw.test.mjs asserts they agree.
export function installPaths(pages, page) {
  return [...new Set(['/', ...(pages[page] ?? [])])];
}

// The heaviest single-page install: { page, bytes }, or null for no pages.
export function largestPageInstall({ pages, sizes }) {
  let largest = null;
  for (const page of Object.keys(pages)) {
    const bytes = closureBytes(installPaths(pages, page), sizes);
    if (!largest || bytes > largest.bytes) largest = { page, bytes };
  }
  return largest;
}

export function findMissingFiles({ shell, pages, sizes }) {
  const failures = [];
  for (const f of new Set(shell)) if (!(f in sizes)) failures.push(`shell: lists ${f}, which is not in dist/`);
  for (const [page, files] of Object.entries(pages)) {
    for (const f of new Set(files)) if (!(f in sizes)) failures.push(`${page}: closure lists ${f}, which is not in dist/`);
  }
  return failures;
}

// Extensions scripts/precacheClosure.mjs knows how to walk or carry; anything else in dist/_astro/ could escape every closure.
const HANDLED_ASTRO_EXTENSIONS = new Set(['.js', '.mjs', '.css', '.wasm', '.webp', '.png', '.jpg', '.jpeg', '.gif', '.avif', '.svg']);

export function findUnhandledAssets(astroFiles) {
  return astroFiles
    .filter((f) => !HANDLED_ASTRO_EXTENSIONS.has(path.extname(f).toLowerCase()))
    .map((f) => `${f}: extension not handled by the precache closure walker (scripts/precacheClosure.mjs)`);
}

// Script, style and wasm files in dist/_astro/ that no list of the install may leave out: the worker would never cache them.
const CODE_EXTENSIONS = new Set(['.js', '.mjs', '.css', '.wasm']);

// Files that are in dist/ on purpose and in no list, keyed by name without the hash ("PageWorkspace.css"), each with its reason.
export const KNOWN_ORPHANS = {
  'PageWorkspace.css': 'its rules are inlined into the pages that use it and no file or page names the file',
  'DriveOpen.js': 'MERGE-25: the /drive/ island is online-only on purpose (it signs in with Google), so /drive/ and its chunk stay out of the install',
};

const withoutHash = (file) => path.basename(file).replace(/\.[\w-]+(\.[a-z]+)$/i, '$1');

// MEM-37: dropStubRequests.mjs leaves the previous build's one-line entry stubs in dist/ for pages cached
// from that build; no page of this build names them, which is the point. `isKeptStub(file)` says a file is one.
export function findOrphanedAssets({ astroFiles, shell, pages, isKeptStub = () => false }) {
  const installed = new Set(installUrls({ shell, pages }));
  return astroFiles
    .filter((f) => CODE_EXTENSIONS.has(path.extname(f).toLowerCase()) && !installed.has(`/${f}`) && !(withoutHash(f) in KNOWN_ORPHANS) && !isKeptStub(f))
    .map((f) => `${f}: in dist/ (_astro, site or shared) but in no list of the install, so it is never cached for offline use (a closure walker gap; list it in KNOWN_ORPHANS with a reason only if nothing needs it)`);
}

// MEM-41: dropStubRequests.mjs names the stubs it kept in dist/kept-stubs.json. A missing or unreadable list is a
// failure, never an empty list, and a listed file that is gone or no longer a stub is one too.
export function readKeptStubs(dist) {
  const none = (why) => ({ kept: new Set(), problems: [`kept-stubs.json: ${why} (written by scripts/dropStubRequests.mjs; run npm run build)`] });
  let list;
  try {
    list = JSON.parse(fs.readFileSync(path.join(dist, 'kept-stubs.json'), 'utf8'));
  } catch (error) {
    return none(`cannot be read (${error.code ?? error.message})`);
  }
  if (!Array.isArray(list) || !list.every((f) => typeof f === 'string')) return none('is not a JSON array of dist-relative paths');
  const problems = [];
  for (const f of list) {
    const file = path.join(dist, f);
    if (!fs.existsSync(file)) problems.push(`kept-stubs.json: ${f} is listed but is not in dist/`);
    else {
      const code = fs.readFileSync(file, 'utf8');
      if (isImportStub(code) === null && isReexportStub(code) === null) problems.push(`kept-stubs.json: ${f} is listed but is no longer a stub that only imports or re-exports`);
    }
  }
  return { kept: new Set(list), problems };
}

// A tool page's own island entry chunk must be in its closure, or the tool cannot start offline.
export function findMissingIslands({ pages, islands }) {
  const failures = [];
  for (const [page, chunks] of Object.entries(islands)) {
    const listed = new Set(pages[page] ?? []);
    for (const chunk of chunks) if (!listed.has(chunk)) failures.push(`${page}: closure lacks its own island ${chunk}`);
  }
  return failures;
}

export function findBudgetFailures({ shell, pages, toolPages, sizes, budgets }) {
  const failures = [];
  const shellBytes = closureBytes(shell, sizes);
  if (shellBytes > budgets.shell) {
    failures.push(`shell: ${shellBytes} brotli bytes, budget ${budgets.shell}`);
  }
  for (const [page, files] of Object.entries(pages)) {
    const bytes = closureBytes(files, sizes);
    const budget = toolPages.has(page) ? budgets.tool : HOME_PAGE.test(page) ? budgets.home : budgets.other;
    if (bytes > budget) {
      const heaviest = [...new Set(files)].sort((a, b) => (sizes[b] ?? 0) - (sizes[a] ?? 0))[0];
      failures.push(`${page}: closure is ${bytes} brotli bytes, budget ${budget} (heaviest asset ${heaviest}, ${sizes[heaviest] ?? 0} bytes)`);
    }
  }
  const largest = largestPageInstall({ pages, sizes });
  if (largest && largest.bytes > budgets.install) {
    failures.push(`install: ${largest.bytes} brotli bytes for the largest single-page install (${largest.page}), budget ${budgets.install}. Trim what that page reaches, do not raise the budget`);
  }
  return failures;
}

export function findForeignIslands({ pages, islands, sizes }) {
  const owner = new Map();
  for (const [page, chunks] of Object.entries(islands)) {
    for (const chunk of chunks) if (!owner.has(chunk)) owner.set(chunk, page);
  }
  const failures = [];
  for (const [page, files] of Object.entries(pages)) {
    const own = new Set(islands[page] ?? []);
    for (const f of new Set(files)) {
      if (owner.has(f) && !own.has(f)) {
        failures.push(`${page}: closure carries ${f} (${sizes[f] ?? 0} brotli bytes), the island of ${owner.get(f)}`);
      }
    }
  }
  return failures;
}

export function checkPrecache({ shell, pages, islands, sizes, budgets, astroFiles = [], isKeptStub }) {
  const toolPages = new Set(Object.keys(islands).filter((p) => islands[p].length > 0));
  return [
    ...findMissingFiles({ shell, pages, sizes }),
    ...findBudgetFailures({ shell, pages, toolPages, sizes, budgets }),
    ...findForeignIslands({ pages, islands, sizes }),
    ...findUnhandledAssets(astroFiles),
    ...findOrphanedAssets({ astroFiles, shell, pages, isKeptStub }),
    ...findMissingIslands({ pages, islands }),
  ];
}

// Every file in dist/fonts/, as a URL: a font pack fetches them at runtime, so each needs a hash.
export function distFontUrls(distDir) {
  const fontsDir = path.join(distDir, 'fonts');
  return fs.existsSync(fontsDir) ? fs.readdirSync(fontsDir).map((f) => `/fonts/${f}`) : [];
}

// MEM-22: the manifest names its build (the id in sw.js's CACHE_VERSION) and the hash of the final bytes of
// every precached URL that is not a content-hashed /_astro/ file, plus every dist font (a font pack fetches those
// at runtime). `readPage(url)` returns the bytes dist/ holds; `distFonts` lists the /fonts/<name> URLs there.
export function manifestIdentityProblems(manifest, { readPage, workerSource, distFonts = [] }) {
  const problems = [];
  if (!manifest.build) problems.push('manifest: no "build" id');
  else if (workerSource.split(manifest.build).length - 1 < 2) problems.push(`manifest: build ${manifest.build} must appear twice in the worker (BUILD_ID and CACHE_VERSION)`);
  const hashes = manifest.hashes ?? {};
  const expected = new Set([...manifest.shell, ...Object.values(manifest.pages).flat(), ...distFonts].filter((url) => !url.startsWith('/_astro/')));
  for (const url of expected) if (!(url in hashes)) problems.push(`${url}: is served unhashed but has no hash`);
  for (const url of Object.keys(hashes)) {
    if (url.startsWith('/_astro/')) problems.push(`${url}: a content-hashed /_astro/ file needs no hash`);
    else if (!expected.has(url)) problems.push(`${url}: has a hash but is not in the precache set`);
  }
  for (const [url, hash] of Object.entries(hashes)) {
    if (expected.has(url) && pageHash(readPage(url)) !== hash) problems.push(`${url}: hash ${hash} does not match the file in dist/`);
  }
  // PDK-146: every precached /_astro/ file must still be the bytes the manifest recorded (a step that rewrites chunks after it).
  // The generator always emits codeChecks; a manifest without it means the guard would pass on nothing.
  if (manifest.codeChecks === undefined || manifest.codeChecks === null) problems.push('manifest: no "codeChecks" (the generator always writes it)');
  {
    const codeChecks = manifest.codeChecks ?? {};
    const astro = new Set([...manifest.shell, ...Object.values(manifest.pages).flat()].filter((url) => url.startsWith('/_astro/')));
    for (const url of astro) if (!(url in codeChecks)) problems.push(`${url}: is a precached /_astro/ file but has no codeChecks entry`);
    for (const [url, check] of Object.entries(codeChecks)) {
      if (!astro.has(url)) {
        problems.push(`${url}: has a codeChecks entry but is not a precached /_astro/ file`);
        continue;
      }
      const bytes = readPage(url);
      const actual = `${pageHash(bytes)}:${Buffer.byteLength(bytes)}`;
      if (actual !== check) problems.push(`${url}: codeChecks ${check} does not match the file in dist/ (${actual}); was it rewritten after the manifest?`);
    }
  }
  return problems;
}

// Repo config that public/ copied into dist/ is served to everyone; scripts/repoOnlyFiles.mjs strips it after the build.
export function repoOnlyProblems(distDir) {
  return findRepoOnlyFiles(distDir).map((f) => `${f}: repo config shipped in dist/ (an Nx project.json inside public/ is copied verbatim and served; run scripts/repoOnlyFiles.mjs or move it)`);
}

const BROTLI_PARAMS = { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 };
const brotli = (buffer) => zlib.brotliCompressSync(buffer, { params: BROTLI_PARAMS }).length;

const cacheId = (url, hashes) => (url.startsWith('/_astro/') ? url : hashes[url] ? `${url}#${hashes[url]}` : null);
const validSize = (n) => Number.isFinite(n) && n >= 0;

// QUAL-37: a brotli size depends only on the bytes, so it is reused between runs by content identity: the URL for a
// content-hashed /_astro/ file, `url#hash` for a URL with a manifest hash (cached only once its bytes match that hash,
// so a stale dist/ never poisons it). Any other URL is always compressed. `cache` is { key, sizes }, discarded when its
// key (brotli params, zlib version) differs or it is malformed; `readBytes(url)` returns the bytes or null. Returns the
// sizes and the cache to write back, pruned to this run's ids.
export function brotliSizes(urls, { readBytes, compress, cache, key, hashes = {} }) {
  const cached = cache && cache.key === key && cache.sizes && typeof cache.sizes === 'object' ? cache.sizes : {};
  const sizes = {};
  const kept = {};
  for (const url of urls) {
    if (url in sizes) continue;
    const id = cacheId(url, hashes);
    if (id && validSize(cached[id])) {
      sizes[url] = kept[id] = cached[id];
      continue;
    }
    const bytes = readBytes(url);
    if (bytes == null) continue;
    sizes[url] = compress(bytes);
    if (id && (id === url || pageHash(bytes) === hashes[url])) kept[id] = sizes[url];
  }
  return { sizes, cache: { key, sizes: kept } };
}

const CACHE_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'node_modules', '.cache', 'pdkef', 'precache-brotli.json');
const CACHE_KEY = `brotli:${JSON.stringify(BROTLI_PARAMS)};zlib:${process.versions.zlib}`;

function readCache() {
  try {
    return JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
  } catch {
    return null;
  }
}

function writeCache(cache) {
  try {
    fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true });
    fs.writeFileSync(CACHE_FILE, JSON.stringify(cache));
  } catch {
    // a cache that cannot be written is a cold next run, never a failure
  }
}

function main() {
  const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
  const manifest = JSON.parse(fs.readFileSync(path.join(dist, 'precache-manifest.json'), 'utf8'));
  const fileOf = (url) => (url.endsWith('/') ? `${url}index.html` : url);
  const { sizes, cache } = brotliSizes([...manifest.shell, ...Object.values(manifest.pages).flat()], {
    readBytes: (url) => {
      const file = path.join(dist, fileOf(url));
      return fs.existsSync(file) ? fs.readFileSync(file) : null;
    },
    compress: brotli,
    cache: readCache(),
    key: CACHE_KEY,
    hashes: manifest.hashes ?? {},
  });
  writeCache(cache);

  // MEM-25, MEM-31: client code is emitted under site (entries) and shared (chunks); _astro holds the hashed workers and assets.
  const astroFiles = ['_astro', 'site', 'shared'].flatMap((dir) => {
    const full = path.join(dist, dir);
    return fs.existsSync(full) ? fs.readdirSync(full).map((f) => `${dir}/${f}`) : [];
  });

  const islands = {};
  for (const page of Object.keys(manifest.pages)) {
    const html = fs.readFileSync(path.join(dist, fileOf(page)), 'utf8');
    islands[page] = [...html.matchAll(/component-url="([^"]+)"/g)].map((m) => m[1]).filter((u) => TOOL_ISLAND.test(u));
  }

  if (process.argv.includes('--table')) {
    const rows = Object.entries(manifest.pages).map(([p, f]) => [closureBytes(f, sizes), f.length, p]).sort((a, b) => b[0] - a[0]);
    console.log(`shell: ${manifest.shell.length} urls, ${closureBytes(manifest.shell, sizes)} brotli`);
    for (const [b, n, p] of rows) console.log(`${p}\t${n} urls\t${b}`);
    const all = installUrls(manifest);
    console.log(`whole app (no longer installed at once): ${all.length} urls, ${closureBytes(all, sizes)} brotli`);
    const largest = largestPageInstall({ pages: manifest.pages, sizes });
    console.log(`largest single-page install: ${largest.page}, ${installPaths(manifest.pages, largest.page).length} urls, ${largest.bytes} brotli`);
  }

  // MEM-47: linkClientSheets.mjs drops a page sheet the browser build's sheet holds whole, and the file stays
  // for a tab still holding the previous build's page. Kept like a stub: every rule is in an installed sheet.
  const installedRules = new Set(installUrls(manifest).filter((u) => u.endsWith('.css')).flatMap((u) => [...ruleKeys(fs.readFileSync(path.join(dist, u), 'utf8'))]));
  // MEM-41: JS stubs are the ones named in dist/kept-stubs.json, not any one-line file. The CSS branch stays: a
  // dropped page sheet is not a stub, so its rule coverage is the only thing that names it.
  const keptStubs = readKeptStubs(dist);
  const isKeptStub = (file) => {
    if (file.endsWith('.css')) return [...ruleKeys(fs.readFileSync(path.join(dist, file), 'utf8'))].every((rule) => installedRules.has(rule));
    return keptStubs.kept.has(file);
  };
  const failures = checkPrecache({ shell: manifest.shell, pages: manifest.pages, islands, sizes, budgets: BUDGETS, astroFiles, isKeptStub });
  failures.push(...keptStubs.problems);
  failures.push(...manifestIdentityProblems(manifest, {
    readPage: (url) => fs.readFileSync(path.join(dist, decodeURIComponent(fileOf(url)))),
    workerSource: fs.readFileSync(path.join(dist, 'sw.js'), 'utf8'),
    distFonts: distFontUrls(dist),
  }));
  failures.push(...repoOnlyProblems(dist));
  // DEBT-76: an icon one tool alone imports must not ride in the ui chunk every island page loads; and when a page
  // that loads ui.js is over budget, name the icons in it and who imports each.
  const uiIcons = readUiIcons(path.join(dist, '..'));
  failures.push(...uiIcons.problems, ...misplacedUiIcons(uiIcons.icons, uiIcons.users));
  if (failures.some((f) => / budget \d+ \(heaviest asset /.test(f) && manifest.pages[f.split(':')[0]]?.includes('/shared/ui.js'))) {
    failures.push(`/shared/ui.js carries ${uiIcons.icons.length} lucide icons:`, ...describeUiIcons(uiIcons.icons, uiIcons.users));
  }
  if (failures.length) {
    console.error(failures.join('\n'));
    console.error(`FAIL: ${failures.length} precache budget problem(s)`);
    process.exit(1);
  }
  console.log(`PASS: shell and ${Object.keys(manifest.pages).length} page closures within budget`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
