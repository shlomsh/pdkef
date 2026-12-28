# Show HN fact sheet (SEO-03, 2026-11-17, rechecked 2026-12-08)

Raw material for Shlomi's Show HN post and for answering its comments. Hacker News does not allow
generated or AI-edited posts or comments, so nothing here is meant to be pasted: Shlomi writes the post
and the replies himself, and this sheet only holds the facts. Each one was checked against the code on
2026-11-17, rechecked against `main` at `9ba19ace9` on 2026-12-08, and carries its evidence. If the code
changes before the post goes up, check the line again.

## Links

- Site: https://pdkef.com/
- Source: https://github.com/shlomsh/pdkef (MIT)
- Redaction guide: https://pdkef.com/blur-vs-blackout-vs-delete-pdf/

## The post

- Title (Shlomi's words win): build it on one of the leads in the next section, not on "free PDF tools
  in your browser" alone. HN titles take a plain hyphen. Don't use "first", "best" or a superlative.
- Show HN asks for something people can try right away with no sign-up. PDkef has no accounts at all.
- Never ask anyone for an upvote, and don't link the post in places where people would come just to vote.
- The story is Shlomi's: a software engineer who thinks that now that code is quick to write, the PDF
  tools the web is full of should be free, light and private for everyone. CLAUDE.md asks that PDkef is
  never framed around how little time it took to build, so tell the "why", not the hours.
- Be around for the first few hours to answer comments.

## Lead with what only PDkef does

A post that says "free PDF tools in your browser" walks into a known reaction. On
[Show HN: Pdfwithlove](https://news.ycombinator.com/item?id=46675231) (2026-01, 177 points, PDF tools that
run locally) the top skepticism was that client-side PDF tools are "the new hello world", with a list of
five similar Show HNs from the two months before. The tool list is the supporting detail, not the hook.
Pick one of these for the title and the first paragraph:

- **Redaction that removes the text, not covers it.** Marked pages become a single image, so nothing
  survives under the box; unmarked pages keep their text; every export drops page thumbnails that can show
  the page before redaction (see Per tool, Redact). The guide shows all four tools side by side:
  https://pdkef.com/blur-vs-blackout-vs-delete-pdf/
- **Signing in 20 languages and scripts, right to left included.** Hebrew and Arabic boxes grow leftward
  from a fixed right edge, shaping is right in the download and not only on screen, and every font is
  embedded (`src/data/tools.js:114-215`; 26 font screening guards in CI, `npm run test:e2e:fonts`).
- **Works on scans, with no OCR and no models.** Scan to PDF finds and straightens the page in the browser
  and lets the person drag any corner; Highlight finds text lines from the page pixels, so a phone photo
  of a book can be marked like a real PDF (`src/lib/pageLayout/textRows.ts`, built on `rasterInk.ts`).

## What HN will ask, and the true answer

From the same thread. Answer with what PDkef does, never by running another project down.

- **"How does it compare to Stirling PDF / PDF24?"** Say what PDkef is rather than grading them: a web
  page that does the work in the tab, with nothing to install or host, which also works on a phone. If
  someone wants to host it, the site builds to static files (`npm run build`), MIT licensed.
- **"How do I know it runs locally?"** Open the network tab while using a tool, or load a tool, switch
  the connection off and keep working. The production `connect-src` is `'self'` plus the site's own
  usage-count subdomain (see Where your files go). The thread's complaint was that actions hung offline:
  in PDkef, opening a tool caches that page's whole closure, every script, worker and wasm file it
  reaches, including the ones a tool loads lazily (`public/sw.js:6-11`), and
  `e2e/offline/offline-workflows.spec.js` tests working with the connection cut.
- **"Where's the source?"** https://github.com/shlomsh/pdkef, MIT, the whole site, not a shell around a
  closed core.
- **"Can I install it?"** Yes, as a PWA, with a share target (`public/manifest.webmanifest`).
- **"Was this built with an LLM?"** Expect it: GitHub shows Claude as co-author on 4,714 of 5,348
  commits (`git log`, 2026-12-08). The true answer is yes, with a coding agent, and Shlomi decides the
  design, reviews and owns it. What backs the quality is the testing: 1,115 unit test files, 183 Playwright
  specs, and CI checks for the invariants (CSP, page weight, gesture behaviour, licenses, fonts). Per
  CLAUDE.md, tell the "why" and how it is checked, never how fast it was built.
- **"Why build another one?"** Shlomi's own answer (see The post): with code quick to write, the everyday
  PDF tools should be free, light and private for everyone. Then the one thing above that is new.

## What it is

- 12 tools: Sign, Highlight, Redact, Merge, PDF to Image, Image to PDF, Scan to PDF, Split, Compress,
  Compress Image, Unlock/Protect, Organize (`src/data/tools.js`, the `listedTools` filter on entries
  without `variantOf`). Rotate, Remove pages, Add page numbers and Extract pages are their own pages
  over the Organize and Split tools.
- A static Astro site with Preact islands. Every page is plain HTML built ahead of time.
- 17 runtime dependencies, all on a permissive-license allowlist (MIT, Apache-2.0, ISC, BSD-2/3, Zlib,
  0BSD) that CI enforces (`scripts/runtime-license-inventory.mjs`, `npm run test:licenses`).
- PDF work is done by `@cantoo/pdf-lib` 2.11.1 (MIT, a pdf-lib fork) for building, editing and
  encryption, and `pdfjs-dist` 6.5.438 (Apache-2.0) for rendering and reading text. Everything else
  (Scan's corner finding and perspective fix, Highlight's line finding) is PDkef's own classical image
  code. No OCR, no ML models, no LLM calls anywhere in the product. Pages do list the tools for AI agents
  through WebMCP (`document.modelContext` in `BaseLayout.astro`), which is a description, not a call.
- First commit 2026-06-30; 5,348 commits on main; 1,115 unit test files and 183 Playwright specs
  (`git ls-files`, 2026-12-08). 9 GitHub stars on 2026-12-08.
- Installable as a PWA (`public/manifest.webmanifest`, with a share target).
- Besides English, two site editions: Hebrew (Sign, Merge, Split, Compress, PDF to Image, Image to PDF
  and guides) and Indonesian (Compress, Sign, Redact), from `src/content/localized-tools/` and
  `src/content/localized-pages/`.

## Where your files go

- **Nowhere.** No code path sends file content off the device, except `/drive/` (below). Every `fetch`
  in `src` is a same-origin GET (fonts, a sample PDF) or a Drive call; every `sendBeacon` sends a small
  JSON event: star ratings to `api/report.ts` (which ignores anything over 4 KB), everything else to the
  usage-count endpoint below.
- The CSP backs it up. The live production `connect-src` on pdkef.com is `'self' https://e.pdkef.com`
  (the site and its own usage-count subdomain; read with curl, 2026-12-08; `astro.config.mjs:319` adds
  that host only when the build sets it, and `/drive/` adds Google's hosts). The pdf.js worker is served from the same
  origin, and there are no third-party scripts except Google's sign-in script on `/drive/`.
- Anyone can check it: open the network tab, or load a tool, go offline, and use it.
- **Offline:** a hand-written service worker caches a tool the first time it is opened, then that tool
  works with no connection (`public/sw.js`). It is per tool, not the whole app at once.
- **On the device:** opened PDFs and the work on them are kept in IndexedDB so a closed tab loses
  nothing: at most 6 recent files, each dropped after 28 days unused, and removable by hand
  (`draftRecentIndex.ts:55`, `draftPolicy.js:7`). Saved signatures, small preferences, and for the usage
  counts (below) two visit dates and the list of tools this browser has opened (`pdkef:tools-opened`,
  `src/lib/telemetry/toolHistory.ts:12`) live in localStorage; only coarse buckets of them are sent.
  PDkef sets no cookies (no `document.cookie` anywhere in `src`); Google's sign-in on `/drive/` and the
  pressed video frame are Google's own code.
- **Server code** is two pieces and neither sees a PDF: `middleware.ts` (serves Markdown to clients that
  ask for it) and `api/report.ts` (star ratings only, kept in a hosted
  key-value store; bodies over 4 KB are ignored, `REPORT_BYTE_LIMIT` in `ratingSchema.ts`). A rating can carry a
  comment the person types, up to 500 characters (`ratingSchema.ts:50`), shown on the site only if they
  send it with "Send and show them"; the server adds the country and region Vercel reports, never the IP.
- **Google Drive** is opt-in on `/drive/` only: `drive.file` scope, the token stays on the device, and
  files go straight between the browser and Google (`www.googleapis.com`, and Google's file picker; the
  page's CSP, `src/pages/drive.astro:27-28`). Other tools reach Drive only by opening `/drive/`
  (`src/shell/pageWorkspace/useSaveToDrive.ts`). No other page calls Google, except the press-only
  video frame on the English home page and `/redact/` (below).

## Usage counting (expect this question)

- Anonymous, cookie-less, production only. Events carry a tool name and closed-list properties, a random
  id made per page load and kept only in memory, the page URL without query or fragment, and four coarse
  buckets (device, browser, OS, referrer kind). Tool page views also carry how recently this browser last
  visited (new, today, week, month, older) and how long ago it first visited, how many tools it has
  opened (1, 2, 3, 4+) and which one was first, from the localStorage entries above
  (`src/lib/telemetry/visitRecency.ts`, `toolHistory.ts`, `usageEventSchema.ts:105-133`), plus coarse
  timing buckets (page load, time to open a file, time an operation took; `usageEventSchema.ts:134-165`).
  Each is a bucket or a name from a closed list, never a raw value. No file names or contents; the only
  size-like values are coarse buckets such as a camera photo's long edge
  (`maintenanceEventSchema.ts:98-103`).
  The sender is `src/lib/telemetry/analyticsSink.ts`.
- Vercel's page-view analytics also runs, same-origin, with queries and fragments stripped
  (`BaseLayout.astro:108-125`).
- Error reports carry the error name, a message scrubbed on the device, and PDkef's own stack frames.
- There is no opt-out, and Do Not Track / Global Privacy Control are not read. If someone asks, that is
  the true answer today.
- The English home page and `/redact/` have a short video in a `youtube-nocookie.com` frame that loads
  only when pressed (`ToolPageLayout.astro:132`, `HomePageLayout.astro:92`; the Hebrew and Indonesian
  pages have none).

## Per tool, as the code does it

- **Redact.** Blackout, Whiteout and Blur turn each marked page into a single image, so the covered text
  is gone from the file, not hidden under a box (`src/tools/redact/lib/applyPageEdits.js:5-16`,
  `redact.js:175-194`). Unmarked pages are copied as they are and keep selectable text. Delete removes the
  object itself and keeps the page as vector. Redact also opens a PNG or JPG and saves the same kind of
  picture with the boxes painted into its pixels (`PdfRedactTool.tsx:91`, `lib/redactImage.ts:13`). Every export drops page thumbnails (`/Thumb`), `/PieceInfo`
  and XMP thumbnails (`documentTraces.js`). Other metadata (Title, Author, XMP) is shown and each item can
  be edited or removed, but it is kept unless the person changes it. Don't say "strips all metadata".
  A blur is made from invented marks, never from the words, so it can't be read back at any strength
  (`src/tools/redact/lib/madeUpBlur.ts`, `docs/blur-made-up.md`).
- **Sign.** Type, draw or upload a signature; typed text in 20 language and script entries, including
  Hebrew and Arabic written right to left, with every font embedded so the export matches the screen
  (`tools.js:114-215`, `src/tools/sign/lib/sign.js:82`). It is a visual signature, not a certificate-based
  digital signature (no PKCS/PAdES code). Say so if asked.
- **Compress.** By default it re-encodes the images inside the PDF and leaves text, fonts and links as
  they are, so text stays selectable (`compressImages.js:1-3`). An optional "Turn pages into pictures"
  toggle renders pages to images for bigger savings and says that text stops being selectable. A target
  size ("to 100 KB") is real and tries to hit it, reporting when it can't (`metTarget`). When nothing can
  shrink, the file comes back unchanged and the tool says so ("This PDF is already as small as it gets,
  so it is unchanged.", `src/tools/compress/messages.ts:207`). The same page also shrinks a JPG or PNG
  (`PdfCompressTool.tsx:39`).
- **Protect / Unlock.** Protect encrypts with AES-256 (the pdf-lib fork's default,
  `node_modules/@cantoo/pdf-lib/cjs/core/security/PDFSecurity.js:42`; PDkef passes no algorithm,
  `src/tools/security/lib/security.js:65`), one password for opening and permissions.
  Unlock needs the password; there is no cracking. Owner-password-only files open without one.
- **Scan to PDF.** Finds the page corners in the browser, straightens the perspective, and the person
  can drag any corner. Document, Original and Grayscale looks. A photo of a two-page book spread can be
  split at the spine, and when it may be a spread the page asks "One page or two?"
  (`src/tools/scan/messages.ts:216-222`).
- **Highlight.** Marker-style highlights and underlines saved as standard `/Highlight` and `/Underline`
  annotations with QuadPoints, so other viewers list them; a comment goes in `/Contents` with a
  `/Popup`, and a pinned note is a `/Text` annotation (`src/editor/registry/highlightPdf.ts:164-179`,
  `commentPdf.ts:41`). It reads line positions from the page image (`src/lib/pageLayout/textRows.ts`),
  so scanned pages work too.

## Size

- First load is small because the PDF libraries load only when a tool is used (pdf-lib and pdf.js are
  kept out of first load by `scripts/check-lazy-modules.js`). From the 2026-12-08 build (brotli,
  document + CSS + eager JS): home about 109 KB, `/compress/` about 172 KB, `/merge/` about 165 KB,
  `/sign/` about 259 KB (208 KB of it eager JS); the heaviest page, `/id/redact/`, about 262 KB. CI caps
  every page's first load at 400 KB brotli (`scripts/check-page-weight.js:182`).

## Languages

- The site is English, plus a Hebrew edition (16 pages: home, six tools, nine guides) and an Indonesian
  one (5 pages: home, Compress, Sign, Redact, one guide), counted in the 2026-12-08 `dist/`.
  `src/i18n/documentationLocales.ts` lists 13 locales, but only those two are built, so say "English,
  Hebrew and Indonesian", never "13 languages".
- Sign itself types in 20 languages and scripts, the claim above.
