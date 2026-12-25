import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { availableParallelism } from 'node:os';
import { distSheetReader, pageCssBlocks } from './pageCss.mjs';
import { scriptRefs } from './precacheClosure.mjs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { isEntry } from './is-entry.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BROTLI_PARAMS = { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 };

// This file is also its own worker: `runCompressionPool` below respawns it via
// `new Worker(new URL(import.meta.url), ...)`, so importing it re-runs every
// top-level declaration in the worker thread too. Everything above and below
// this branch is side-effect-free (function/const declarations only) except
// this branch itself and `main()`, which is why only `main()` needs the
// `isMainThread` guard at the bottom of the file. A worker never reaches that
// guard as true, does its assigned brotli calls, posts the results back, and
// exits - it does not read dist/ or print anything.
if (!isMainThread) {
  const { jobs } = workerData;
  const results = jobs.map((job) => [
    job.id,
    brotli(job.kind === 'file' ? fs.readFileSync(job.path) : Buffer.from(job.text, 'utf8')),
  ]);
  parentPort.postMessage(results);
}

/*
 * Budgets what a visitor downloads before the page is usable: the document
 * (HTML plus the CSS Astro inlines into it) plus the JS that document eagerly
 * references, brotli-compressed, per page.
 *
 * This replaces check-css-bundle.js, which was scaffolding for a migration that
 * has since finished. That guard was added under E1.3 "so the global stylesheet
 * can't silently regrow past a threshold" - a proxy for "the CSS monolith is
 * being dismantled, not fed" while E2/E3 moved styles into CSS Modules and
 * Tailwind. The migration landed, and the invariant it was proxying for is now
 * asserted directly and exactly by check-editor-global-css.js (0 editor
 * selectors in global.css), with correctness covered by
 * check-class-resolution.js and check-dead-utilities.js. A size cap on one
 * asset type had nothing left to catch that those three don't.
 *
 * It also had a scope error worth not inheriting. Measured 2026-08-14 on /sign/,
 * the heaviest page:
 *
 *     document (HTML + inlined CSS)   23,910 brotli   of which CSS is 12,738
 *     eagerly referenced JS           16,074 brotli
 *     first load                      39,984 brotli
 *
 * The old guard watched the 12,738 and ignored the 16,074. CSS is the smaller,
 * more compressible, and far more inert half - utility CSS compresses ~6:1 and
 * grows in small increments. The JS is the half that regresses violently and
 * silently: one static import that should have been dynamic pulls a PDF library
 * into the island chunk, and nothing here would have said a word. This codebase
 * already has form on exactly that axis (see docs/troubleshooting.md on vite.optimizeDeps and
 * the dynamic-import cascade).
 *
 * "Eagerly referenced" starts from every /_astro/, /site/ or /shared/ .js file the built HTML names
 * directly - the astro-island's component-url and renderer-url - and then
 * walks the REAL static-import graph from there, recursively, summing every
 * chunk reached by a plain `import`/`export ... from` edge. Chunks reached
 * only through a runtime import() (pdfjs, fontkit, the font TTFs, SortableJS)
 * are deliberately NOT walked into: they load after first paint, behind a user
 * action, which is the whole point of splitting them out.
 *
 * The graph walk exists because a literal string match against the HTML - what
 * this script did before - only sees the one or two chunks Astro names in the
 * `<astro-island>` tag itself (component-url, renderer-url). Every module those
 * chunks import statically is invisible to that regex even though the browser
 * fetches it eagerly during hydration, because Astro's static-HTML output never
 * names it - only the JS chunk that imports it does. Measured on /sign/,
 * 2026-08-29: the two HTML-named chunks total 62KB raw, but PdfSignTool's own
 * chunk statically imports `useCurrentPage.*.js` (928KB raw - most of the
 * island's own logic), which itself statically imports `es.*.js` (584KB raw -
 * @cantoo/pdf-lib), neither of which the old regex ever saw. The old method
 * reported ~17KB brotli of "eager JS" for a page that, empirically watching a
 * real load, fetches well over 500KB brotli of JS before the tool is usable.
 * This was not a Vite bundling problem - static imports really do get fetched
 * eagerly, correctly - it was this script only looking at the HTML text
 * instead of the module graph the HTML's two named entry chunks pull in.
 *
 * IMAGES ARE A SECOND, SEPARATE BUDGET, and they are here because their absence
 * cost real bytes for months. The brand logo shipped as <img src="/favicon.png">,
 * a 512x512 PNG of 153,946 bytes, painted at 24px in the app bar on 18 of the 21
 * pages. Every first visit from search paid ~150KB for a 24px square, and this
 * script - the one guard whose entire job is "what does a visitor download
 * before the page is usable" - said nothing, because it only ever looked at
 * .js. A budget that watches the two lightest asset types and ignores the
 * heaviest one is not a page-weight budget.
 *
 * Three deliberate choices in how images are counted:
 *
 *   Raw bytes, not brotli. WebP/JPEG/PNG are already compressed and Vercel
 *   serves them as-is, so brotli-ing them here would report a number no
 *   visitor ever experiences. The doc and JS stay brotli because those really
 *   are served compressed. The columns therefore mix units on purpose: each
 *   one is the bytes that actually cross the wire. An SVG is text, which Vercel
 *   does serve compressed, so it counts as brotli for the same reason.
 *
 *   The largest srcset candidate, not the src. A browser downloads exactly one
 *   candidate, and on the retina displays most visitors have that is the 2x. A
 *   budget should measure the worst realistic case, not the cheapest one.
 *
 *   loading="lazy" is excluded, anything else is counted. Absent means eager
 *   per spec, so the default is to count it. Favicons and manifest icons are
 *   also excluded: the browser picks one, fetches it once for the whole origin,
 *   and it is not part of any single page's render path.
 *
 * Images referenced from CSS url() are NOT counted - there are none today, and
 * whether a rule that mentions one actually matches is not decidable from the
 * stylesheet alone. If a background image ever ships, it will be invisible here.
 *
 * The two budgets stay separate rather than summing into one first-load number,
 * for the same reason the file argues against merging a ratchet with a budget
 * below: a JS regression and an image regression have different causes and
 * different fixes, and one number would let a win on either side hide a loss on
 * the other. The combined figure is printed for context and enforces nothing.
 *
 * NOT A RATCHET. Page weight legitimately grows when features ship, so this
 * carries real headroom (48,000 against a measured 39,984, ~20%) and should be
 * raised deliberately when a feature needs it, saying what shipped. The hard
 * ratchets live in check-css-duplication.js, where duplication factor, dead
 * bytes and single-page utilities each measure a mistake rather than a feature,
 * and where "only ever improves" is the correct rule. Keeping those two ideas in
 * one number is what left the old cap with 677 bytes of headroom and no way out
 * but raising it.
 */

// Worst measured page is /sign/ at 48,863 brotli (31,230 document + 17,633 JS).
//
// Raised from 48,000 on 2026-08-28, deliberately and for a feature, which is
// what this budget is for (see the header above - it is not a ratchet). Two
// things moved it. It was already 135 bytes over at the previous commit, from
// the Languages card work; then Punjabi, Telugu and Tamil landed, and each new
// language is a card entry whose note explains what actually works in that
// script - the Punjabi and Telugu ones also have to explain why the font is
// not that script's Noto face (see .claude/rules/fonts-and-text.md). That is 728
// bytes brotli of static, crawlable copy on the one page it belongs on, which
// is the SEO surface earning its keep rather than a regression.
//
// The JS half has not moved at all (17,633 both before and after): the fonts
// themselves are fetched on demand and never counted here, so adding a script
// costs page weight only in the copy that describes it.
// TEMPORARY - 2026-08-29, raised 49,500 -> 50,500 to unblock, NOT a considered
// budget increase. Revisit as soon as the documentation-localization work lands.
//
// /sign/ measured 49,832 (32,814 document + 17,018 eager JS), 332 over. The JS
// half went DOWN by 615; the document half went up ~1,536 because the in-flight
// localization work now puts a documentation-coverage block and 10 hreflang tags
// on /sign/. That work is unfinished, so there is no honest "here is what
// shipped and it is worth the bytes" statement to write yet, which is what this
// budget's header asks for before a raise. 50,500 leaves ~670 bytes of room to
// keep working and nothing more.
//
// What is owed when that work settles: re-measure, then either state what the
// localization surface costs on /sign/ and set the number deliberately, or put
// it back to 49,500 if the coverage block does not belong on the tool page's
// first load. Do not let this line calcify into the new normal - the 2026-08-28
// entry below is what a considered raise looks like.
//
// 2026-08-29 - METHODOLOGY FIX, not a feature raise; every entry above this one
// was computed by a script that undercounted eager JS (see the header comment
// above "Eagerly referenced starts from..."). Once the guard actually walks the
// static-import graph instead of text-matching the HTML, /sign/ measures
// 584,496 (32,931 document + 551,565 eager JS) - the JS figure was always
// close to this; the old ~17,000 number never reflected what the browser
// downloads, because it only ever saw the one or two chunks named in the
// astro-island tag and missed everything those chunks import. Nothing about
// the shipped page changed between the previous measurement and this one.
//
// SIGN-14 completed that split on 2026-09-02. The static Sign entry no longer
// imports the export adapter or its PDF serializer; those load only after the
// user chooses Download. The heaviest first load fell from roughly 582KB to
// 325KB brotli. Keep generous feature headroom without letting that lazy
// boundary disappear unnoticed.
// SIGN-14 split the export adapter from editor hydration on 2026-09-02. The
// heaviest first load fell from roughly 582KB to 325KB brotli; keep generous
// feature headroom without allowing the lazy PDF serializer to become eager
// again unnoticed.
const MAX_FIRST_LOAD_BROTLI = 400_000;

// Worst measured page was /redact/ while its video poster was a photo file:
// 12,898 plus the app bar logo, an SVG every page carries (1,273 brotli),
// 14,171 in all. The poster is an SVG now, 6,112 brotli. The limit is
// deliberately close: this site has no photography by design, so the realistic
// ways this number moves are a genuine new asset (raise it, and say what
// shipped) or an unoptimised one landing on the critical path (the regression). For scale, the defect
// this was written after would have blown it by more than 10x.
const MAX_EAGER_IMAGE_BYTES = 15_000;

function getHtmlFiles(dir, fileList = []) {
  for (const entry of fs.readdirSync(dir)) {
    const filePath = path.join(dir, entry);
    if (fs.statSync(filePath).isDirectory()) getHtmlFiles(filePath, fileList);
    // dist/google*.html is the Search Console verification file: a bare string
    // with no head, no CSS and no scripts. It is not a page anyone loads.
    else if (filePath.endsWith('.html') && !path.basename(filePath).startsWith('google')) {
      fileList.push(filePath);
    }
  }
  return fileList;
}

// The one brotli call, at the fixed quality the budgets above are calibrated
// on. Brotli at a fixed quality is a pure function of its input bytes, so it
// is safe to run these across worker threads: which thread does a given call,
// or in what order, cannot change a single reported byte count.
function brotli(buffer) {
  return zlib.brotliCompressSync(buffer, { params: BROTLI_PARAMS }).length;
}

// Every brotli result this run produces, keyed by a job id: an absolute JS
// chunk path for a JS job, or `${htmlFile}::doc` / `${htmlFile}::css`
// for a page's document/CSS jobs. Populated up front by runCompressionPool
// (see below); getBytes falls back to compressing inline only if a caller
// asks for an id that pool somehow did not cover, so the result is always
// correct even if that pre-population is ever incomplete.
const resultCache = new Map();
function getBytes(id, computeBuffer) {
  const cached = resultCache.get(id);
  if (cached !== undefined) return cached;
  const bytes = brotli(computeBuffer());
  resultCache.set(id, bytes);
  return bytes;
}

// absPath is itself a valid job id (see above), so a JS chunk's bytes are
// just getBytes keyed by its own path - this is the same per-file cache the
// script always had, now warmed by the parallel pool instead of computed the
// first time a page's graph walk reaches the file.
function brotliOf(absPath) {
  return getBytes(absPath, () => fs.readFileSync(absPath));
}

// Profiled 2026-09-13 on this repo's 41-page dist/: brotli quality 11 is
// ~6.7s of single-threaded CPU time, almost the whole of the script's ~6.9s
// wall time (parsing/regex/IO is noise by comparison) - split roughly
// 1.3s across 42 unique JS chunks, 3.8s across 41 document bodies, 1.6s
// across 41 CSS-only re-compressions (see the comment on the `css` field
// below for why that third figure exists at all). All three are CPU-bound
// and independent per file, so they run across a small worker pool sized to
// the machine, instead of one at a time on the main thread.
function runWorker(jobs) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { jobs } });
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', (code) => {
      if (code !== 0) reject(new Error(`brotli worker exited with code ${code}`));
    });
  });
}

// A size depends only on the bytes, so sizes are kept between runs by content hash: a second run on the same
// or a nearly unchanged dist/ compresses only what changed (3.3s of four cores for all of it, 2026-12-25).
const sizeCacheFile = (root) => path.join(root, 'node_modules', '.cache', 'pdkef', 'page-weight-brotli.json');
const SIZE_KEY = `${process.versions.node};${process.versions.brotli};${JSON.stringify(BROTLI_PARAMS)};`;
const bytesOf = (job) => (job.kind === 'file' ? fs.readFileSync(job.path) : Buffer.from(job.text, 'utf8'));

function readSizeCache(root) {
  try {
    return JSON.parse(fs.readFileSync(sizeCacheFile(root), 'utf8')) ?? {};
  } catch {
    return {}; // no cache, or an unreadable one: everything is compressed
  }
}

async function measureSizes(jobs, root) {
  resultCache.clear(); // keyed by path, so a second run in one process must not read the first one's
  const known = readSizeCache(root);
  const hashes = new Map(jobs.map((job) => [job.id, createHash('sha256').update(SIZE_KEY).update(bytesOf(job)).digest('hex')]));
  for (const [id, hash] of hashes) if (Number.isInteger(known[hash])) resultCache.set(id, known[hash]);
  await runCompressionPool(jobs.filter((job) => !resultCache.has(job.id)));
  try {
    fs.mkdirSync(path.dirname(sizeCacheFile(root)), { recursive: true });
    fs.writeFileSync(sizeCacheFile(root), JSON.stringify(Object.fromEntries([...hashes].map(([id, hash]) => [hash, resultCache.get(id)]))));
  } catch {
    // a cache that cannot be written is a slower next run, never a failure
  }
}

// Runs every compression job across up to 8 workers (or fewer, capped to the
// machine's core count and to the job count itself) and fills resultCache.
// Jobs are dealt out largest-first (longest-processing-time-first
// scheduling): a handful of documents and JS chunks are far bigger than the
// rest, and round-robin by count alone would let one worker draw all of the
// small pages while another drew every large one.
async function runCompressionPool(jobs) {
  if (jobs.length === 0) return;
  const poolSize = Math.max(1, Math.min(availableParallelism(), 8, jobs.length));
  if (poolSize === 1) {
    for (const job of jobs) {
      resultCache.set(job.id, brotli(bytesOf(job)));
    }
    return;
  }
  const buckets = Array.from({ length: poolSize }, () => []);
  [...jobs].sort((a, b) => b.size - a.size).forEach((job, i) => buckets[i % poolSize].push(job));

  const bucketResults = await Promise.all(buckets.filter((b) => b.length > 0).map(runWorker));
  for (const bucketResult of bucketResults) {
    for (const [id, bytes] of bucketResult) resultCache.set(id, bytes);
  }
}

// Static import/export edges only. Besides `import ... from` / `export ...
// from`, Rollup emits bare side-effect imports (`import "./chunk.js"`) for
// some chunks. Those are just as eager, so excluding them would turn the graph
// walk back into an undercount. Dynamic `import(...)` cannot match: it has an
// opening parenthesis where a quoted specifier is required. Rollup writes plain
// quoted literals here, so this remains a small dependency-free graph reader.
const STATIC_IMPORT_RE = /\b(?:import|export)\s*(?:[^'";]*?\s*from\s*)?["']([^"']+\.[cm]?js)["']/g;

// Every chunk reachable from `entryFiles` by a static import/export edge,
// recursively - the actual set of JS the browser fetches before an eagerly-
// hydrated island runs, as opposed to only the chunk(s) named in the HTML.
// Returns a Set of absolute paths, deduped by file so a chunk shared between
// multiple entries (or multiple pages) is counted once.
//
// This is discovery only - it does not compress anything. It used to (via
// brotliOf) but that meant a shared chunk's bytes were computed exactly once
// only because this walk happened to hit it first for some earlier page,
// which serialized all compression behind the graph walk order. Compression
// now runs separately, as a batch of jobs across a worker pool (see
// runCompressionPool); this function's only job is figuring out which files
// exist to compress and which page(s) need which totals.
function discoverEagerFiles(entryFiles) {
  const visited = new Set();
  const stack = [...entryFiles];
  while (stack.length) {
    const file = stack.pop();
    if (visited.has(file) || !fs.existsSync(file)) continue;
    visited.add(file);
    const source = fs.readFileSync(file, 'utf8');
    for (const match of source.matchAll(STATIC_IMPORT_RE)) {
      const spec = match[1];
      if (!spec.startsWith('.')) continue; // bundled output only ever uses relative specifiers between its own chunks
      const resolved = path.normalize(path.join(path.dirname(file), spec));
      if (!visited.has(resolved)) stack.push(resolved);
    }
  }
  return visited;
}

// One srcset candidate list -> the URLs in it. A candidate is "<url> <descriptor>"
// and descriptors never contain a comma, so splitting on commas is safe for the
// hashed, comma-free filenames Astro emits.
function srcsetUrls(value) {
  return value
    .split(',')
    .map((candidate) => candidate.trim().split(/\s+/)[0])
    .filter(Boolean);
}

// Every image the document makes the browser fetch before it is usable, as a
// map of resolved dist path -> bytes. Deduped by URL, because two elements
// pointing at the same file cost one download.
function eagerImages(html, distDir) {
  const found = new Map();

  const consider = (urls) => {
    // A browser picks exactly one candidate; assume the largest (see header).
    let worstPath = null;
    let worstBytes = -1;
    for (const url of urls) {
      if (!url.startsWith('/')) continue; // data: URIs and off-origin: not our bytes
      const assetPath = path.join(distDir, url.split('?')[0]);
      if (!assetPath.startsWith(distDir) || !fs.existsSync(assetPath)) continue;
      const bytes = assetPath.endsWith('.svg') ? brotliOf(assetPath) : fs.statSync(assetPath).size;
      if (bytes > worstBytes) {
        worstBytes = bytes;
        worstPath = assetPath;
      }
    }
    if (worstPath) found.set(worstPath, worstBytes);
  };

  for (const [tag] of html.matchAll(/<img\b[^>]*>/gi)) {
    if (/\bloading\s*=\s*["']?lazy\b/i.test(tag)) continue;
    const srcset = tag.match(/\bsrcset\s*=\s*"([^"]*)"/i);
    const src = tag.match(/\bsrc\s*=\s*"([^"]*)"/i);
    consider(srcset ? srcsetUrls(srcset[1]) : src ? [src[1]] : []);
  }

  // <picture><source srcset> - unused today, but it is the other way an eager
  // image reaches the page, and a guard that misses it invites the same bug back.
  for (const [tag] of html.matchAll(/<source\b[^>]*>/gi)) {
    const srcset = tag.match(/\bsrcset\s*=\s*"([^"]*)"/i);
    if (srcset) consider(srcsetUrls(srcset[1]));
  }

  // An explicit preload is as eager as it gets.
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    if (!/\brel\s*=\s*["']?preload\b/i.test(tag)) continue;
    if (!/\bas\s*=\s*["']?image\b/i.test(tag)) continue;
    const imagesrcset = tag.match(/\bimagesrcset\s*=\s*"([^"]*)"/i);
    const href = tag.match(/\bhref\s*=\s*"([^"]*)"/i);
    consider(imagesrcset ? srcsetUrls(imagesrcset[1]) : href ? [href[1]] : []);
  }

  return found;
}

// `cwd` is the folder holding dist/ (the repo root; the default is this file's parent, as before).
export async function main(_argv = [], { cwd = path.join(__dirname, '..'), log = console.log, err = console.error } = {}) {
  const distDir = path.join(cwd, 'dist');
  const readSheet = distSheetReader(distDir);
  if (!fs.existsSync(distDir)) {
    err(`dist directory not found: ${distDir}. Run npm run build first.`);
    return 1;
  }

  const htmlFiles = getHtmlFiles(distDir).sort();
  if (htmlFiles.length === 0) {
    err('No HTML files found in the build output.');
    return 1;
  }

  // Phase 1: read every page and work out what it needs compressed - the
  // document, its inline and linked CSS, and (via the static-import graph walk) the set
  // of JS chunks it eagerly loads. This is cheap (fs + regex, no brotli) so it
  // stays sequential; only the actual compression is batched below.
  const pages = [];
  const jsFileSizes = new Map(); // absolute path -> size, deduped across every page's graph
  for (const file of htmlFiles) {
    const buffer = fs.readFileSync(file);
    const html = buffer.toString('utf8');

    const entryFiles = scriptRefs(html).map((ref) => path.join(distDir, ref));
    const jsFiles = discoverEagerFiles(entryFiles);
    for (const f of jsFiles) {
      if (!jsFileSizes.has(f)) jsFileSizes.set(f, fs.statSync(f).size);
    }

    // Inline CSS is part of the document's bytes and reported for context only. Linked sheets
    // (MEM-27, `inlineStylesheets: 'auto'`) block first paint just the same, so their brotli bytes
    // join the budget; a sheet shared by many pages is one compression job, like a shared chunk.
    const blocks = pageCssBlocks(html, readSheet);
    const css = blocks.filter((block) => !block.href).map((block) => block.css).join('');
    const cssFiles = new Set(blocks.filter((block) => block.href).map((block) => path.join(distDir, block.href)));
    for (const f of cssFiles) {
      if (!jsFileSizes.has(f)) jsFileSizes.set(f, fs.statSync(f).size);
    }

    // As served: an SVG at its brotli size, every other image raw (it is already compressed).
    const images = eagerImages(html, distDir);
    let imgBytes = 0;
    for (const bytes of images.values()) imgBytes += bytes;

    pages.push({ file, buffer, jsFiles, cssFiles, css, images, imgBytes });
  }

  // Phase 2: every brotli call this run needs, as an independent job - one
  // per unique JS chunk (shared chunks are one job total, not one per page
  // that reaches them), one per page's document, one per page's CSS. Handed
  // to runCompressionPool, which spreads them across a worker pool and fills
  // resultCache; everything below reads from that cache instead of
  // compressing directly.
  const jobs = [];
  for (const [file, size] of jsFileSizes) jobs.push({ id: file, kind: 'file', path: file, size });
  for (const p of pages) {
    jobs.push({ id: `${p.file}::doc`, kind: 'file', path: p.file, size: p.buffer.length });
    if (p.css) jobs.push({ id: `${p.file}::css`, kind: 'text', text: p.css, size: Buffer.byteLength(p.css, 'utf8') });
  }
  await measureSizes(jobs, cwd);

  // Phase 3: assemble rows exactly as before - the only difference is that
  // every brotli byte count below is now a cache read, not a fresh call.
  const rows = [];
  for (const p of pages) {
    let jsBytes = 0;
    for (const f of p.jsFiles) jsBytes += brotliOf(f);
    const docBytes = getBytes(`${p.file}::doc`, () => p.buffer);
    const cssBytes = p.css ? getBytes(`${p.file}::css`, () => Buffer.from(p.css, 'utf8')) : 0;
    let linkedCssBytes = 0;
    for (const f of p.cssFiles) linkedCssBytes += brotliOf(f);
    rows.push({
      label: `/${path.relative(distDir, p.file).replace(/(^|\/)index\.html$/, '/').replace(/^\/+/, '')}`,
      doc: docBytes,
      js: jsBytes,
      css: cssBytes,
      linkedCss: linkedCssBytes,
      img: p.imgBytes,
      imgCount: p.images.size,
      total: docBytes + linkedCssBytes + jsBytes,
      modules: p.jsFiles.size,
    });
  }

  rows.sort((a, b) => b.total + b.img - (a.total + a.img));
  const worst = rows.reduce((a, b) => (b.total > a.total ? b : a));
  const worstImage = rows.reduce((a, b) => (b.img > a.img ? b : a));

  log(
    `First-load weight, ${rows.length} pages. Document, JS and SVGs are brotli; ` +
      'other images are raw (already compressed, served as-is):',
  );
  for (const row of rows) {
    log(
      `  ${row.label.padEnd(16)} ${String(row.doc).padStart(6)} doc + ${String(row.linkedCss).padStart(5)} css + ${String(row.js).padStart(6)} js` +
        ` + ${String(row.img).padStart(5)} img` +
        `   (inline css ${row.css} of doc, ${row.modules} module${row.modules === 1 ? '' : 's'},` +
        ` ${row.imgCount} image${row.imgCount === 1 ? '' : 's'})`,
    );
  }

  let failed = false;

  if (worst.total > MAX_FIRST_LOAD_BROTLI) {
    err(
      `\nPage weight budget exceeded: ${worst.label} is ${worst.total} bytes brotli on first load ` +
        `(${worst.doc} document + ${worst.linkedCss} linked CSS + ${worst.js} eager JS), over the ${MAX_FIRST_LOAD_BROTLI} byte limit. ` +
        'If a chunk that used to load behind a user action is now referenced by the HTML, that is the regression; ' +
        'otherwise raise the limit deliberately and say what shipped.',
    );
    failed = true;
  }

  if (worstImage.img > MAX_EAGER_IMAGE_BYTES) {
    err(
      `\nEager image budget exceeded: ${worstImage.label} fetches ${worstImage.img} raw bytes of images ` +
        `before first paint, over the ${MAX_EAGER_IMAGE_BYTES} byte limit. ` +
        'The usual cause is a full-size asset referenced at display size instead of going through ' +
        'astro:assets, or an image that should carry loading="lazy" and does not; ' +
        'otherwise raise the limit deliberately and say what shipped.',
    );
    failed = true;
  }

  if (failed) return 1;

  log(
    `\nPage weight check passed. Worst document+CSS+JS ${worst.label}: ${worst.total} / ${MAX_FIRST_LOAD_BROTLI} brotli. ` +
      `Worst eager images ${worstImage.label}: ${worstImage.img} / ${MAX_EAGER_IMAGE_BYTES} raw.`,
  );
  return 0;
}

if (isMainThread && isEntry(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
