---
paths:
  - "src/tools/**"
  - "src/shell/**"
  - "src/lib/**"
  - "e2e/tool-*.spec.js"
  - "e2e/tool-*/**"
  - "e2e/handoff/**"
  - "docs/ux-design-guidelines.md"
  - "scripts/check-module-boundaries.mjs"
  - "scripts/module-boundaries-allowlist.json"
  - "docs/module-boundaries.md"
---

Loaded when working on any of the eleven tool islands, the shared `src/shell/` chrome, or `src/lib/`.
Sign and Redact's shared headless editor core is `editor.md` instead; fonts and text export are
`fonts-and-text.md`; styling boundary is `styling.md`. This file holds draft persistence, the other
tools' own logic, the cross-tool hand-off pattern, and the UX guideline that every tool review starts
from.

The target folder layout for `src/`, the dependency rules between tools, shell, editor-ui, editor and
lib, and the evidence behind both are in
[docs/module-boundaries.md](../../docs/module-boundaries.md) (ARCH-15), enforced by
`npm run test:module-boundaries` (`scripts/check-module-boundaries.mjs`,
`scripts/module-boundaries-allowlist.json`); read it before moving a file between folders, including
into or out of `src/tools/merge/` or `src/editor/`.

## Draft persistence (flagship, on-device) - one memory space (MEM-01)

`src/lib/drafts/draftStore.ts` (its plumbing in `draftIdb.ts` and siblings, ARCH-107) is a dependency-free IndexedDB wrapper (DB `pdf-toolkit-workspace`,
store `workspace`, keyPath `tool`) holding **one memory space**, not a per-tool draft: the unit is an
**entry**, keyed by content hash (`sourceIdForBytes`/`sourceIdForFiles`), carrying its source bytes
once and a `work` map of what every tool has done to it (`{ sign: {...}, redact: {...} }`), so the
same PDF signed and then redacted keeps both. **The PDF is written once (`recent:<id>`); a save
touches only the small `work:<id>` (PDK-167, `draftWork.ts`), never the PDF.** Older entries keep it in `recent:<id>`. A tool's "current" file is a localStorage pointer
(`setCurrentEntry`/`readCurrentEntryId`/`hasDraftHint`/`readDraftMeta`), not a fixed slot - opening a
different file moves the pointer and touches nothing else. Eviction is recency only, six entries,
regardless of whether an entry carries work; age expiry stays 28 days per entry
(`draftPolicy.js`, one `savedAt`). No-op without IndexedDB. A pre-MEM-01 per-tool
record is folded into its entry on first access (`migrateLegacyDraft`).

`useDraftPersistence.js` debounce-saves while `status === 'editing'`, flushes on
`visibilitychange`/`pagehide`, restores silently on mount by following the pointer (the entry is the
source of truth; download does not clear it), and "Replace file" now clears only this tool's work on
the pointed entry - the file, its bytes, and every other tool's work on it stay in recents. Sign and
Redact share a `loadPdf()` for fresh picks and restore, and call `seedUniqueId()` after
restore so new ids don't collide. Marketed as crash recovery on the sign,
redact and home pages, one FAQ entry each, mirrored into `<SeoSchema>`.

**A save never deletes or overwrites a newer version's work (PDK-195)**: `saveDraft` answers `'newer'`.

**A person can remove a file (MEM-30).** `draftRemoval.ts` deletes the entry, row, pointers and every
hand-off; `draftRemovalWatch.ts` refuses further saves of it and reloads any tab that has it open, for every tool at
once, taking back its own late write. New per-file storage must be removed there, and
`e2e/home/recent-tile-remove.spec.js` fails if browser storage still names the file.

## Other tools and `src/lib/`

- **Merge flow**: after a merge the "Merge PDFs" button goes grey (`.is-done`) and focus moves to
  "Download PDF"; any file mutation (add, remove, reorder, sort) resets to `'idle'` and revokes
  `downloadUrl`. Reordering is SortableJS on the DOM list; on drop the DOM order is read back into
  Preact state, which stays the single source of truth.
- **FAQ disclosure** on tool pages is a details/summary whose summary holds the hero text; a click
  interceptor makes only the styled `.faq-toggle` link toggle it.
- `src/tools/merge/lib/merge.js` (`@cantoo/pdf-lib`): `mergePdfs(files, onProgress) -> Blob`, and `inspectPdf(file)`, which
  reads `/CreationDate`. `src/lib/text/sort.js`: `sortByName` (locale-numeric) and `sortByDate`, a
  cascade of filename date → PDF creation date → `File.lastModified`. The File API cannot read OS
  birth time and `lastModified` changes on copy/download, so it is deliberately last.
- `src/lib/pdf/thumbnails.js`: page-1 and per-page thumbnails over pdf.js, nothing else. The PDF primitives
  every tool shares live beside it in `src/lib/` (ARCH-39), each with one owner and a guard
  (`pdfPrimitives.test.js`):
  `loadPdfjs.js` `getPdfjs()` is the only `import('pdfjs-dist')` (memoized; it installs the built-ins old
  browsers lack, `pdfjsPolyfills.js`, DEBT-42, and points pdf.js at `pdfjsWorker.js`, a Vite `?worker&url`
  wrapper that installs them in the worker first; bundled same-origin, never a CDN; `vi.mock('pdfjs-dist')`
  reaches it by module id). `renderPage.js` `renderPageToCanvas(page, { scale, rotation, background, signal })`
  is the one page-to-canvas render (white fill, the DEBT-63 canvas cap). `openPdfDoc.ts`
  `openPdfDoc(input, { encryption, password, repair, updateMetadata, fast })` is the one way to open a
  document with pdf-lib, `loadPdfWithPages` being its page-tree-repair preset. `toBytes.js` turns a
  File/Blob/ArrayBuffer/typed array into a Uint8Array without `instanceof`. `abort.js` `throwIfAborted(signal)`
  throws the signal's own AbortError; never build one by hand.

## Tool folder template (ARCH-45)

Every `src/tools/<tool>/` has the same shape. The root holds only the island(s) `Pdf*Tool*.tsx`, their
`Pdf*Tool*.test.ts(x)` and `Pdf*Tool*.module.css`, `messages.ts` / `messages.test.ts` and `project.json`.
Everything else lives in `components/`, `hooks/`, `lib/`, `state/`, `e2e/`, `verb/` or `__fixtures__/`,
and feature subfolders nest inside those. `node scripts/check-tool-shape.mjs` fails naming any other root
file or top-level folder; `--list` prints the violations per tool without failing.

## Catching errors

Ask what threw. If it is the environment or the person's file (blocked storage, a missing optional API, a cancelled picker, a stored value that will not parse, a password-protected PDF), fall back quietly and say why in a comment. **A limit of the device (not enough memory or disk, a stall) is never quiet: report it and tell the person** ([docs/error-context.md](../../docs/error-context.md)). **A PDF the parser rejects as damaged is reported, not filtered** (`InvalidPDFException`, `MissingPDFException`, `FormatError` travel; pdf-lib's cause travels from Merge's `MergeFileError` via `reportableCause`): a valid file the library cannot read looks the same as a broken one, and a PDF with an empty `/CreationDate ()` was shown as "damaged" for exactly that reason (2026-10-15). The one exception is a file with no `%PDF-` anywhere in it (`src/lib/pdf/pdfHeader.ts`): neither reader can open it, so it is the person's file and is turned away quietly (Compress COMP-05, Merge PDK-135). A protected PDF is the gate's job (`src/lib/pdf/pdfEncryption.ts`) before it reaches a catch; one that still reaches a catch is ours and is reported. If it is our code or a library we ship (a detector, a renderer, a parser, an export step, a draft write after the database opened), name it and call `reportError` before the fallback, even when the UI or console already shows it. The step label names the operation in code terms (`export`), never anything from a document. Keep the `try` narrow so one block never mixes both, and never report from best-effort cleanup or from telemetry itself. `docs/debt-17-catch-triage.md` is the worked classification. `npm run test:swallowed-errors` enforces this with zero tolerance: a catch (or `.catch` / `.then` handler) that neither reports, rethrows, nor carries a `// expected: <why>` comment inside it or on the line above is a finding; a `// oxlint-disable-next-line landmines/no-silent-catch -- <why losing it is fine>` line above counts as that comment (LAND-07). `-- --list` shows findings.

**When you fix a crash that production reported, mark its issue resolved in the analytics host's error tracking in the same change's landing, set to reopen on a newer release (PDK-147).** Errors are read there. An issue left open keeps reading as new every morning, and a regression on a newer release then reopens it by itself.

**Every error is named** (`documentFailed` / `codeFailed` / `workFailed`, `src/lib/telemetry/failed.ts`) and carries its size, pages and stage, never a name or contents; a picked file is read only with `readPickedFile`. Before changing a failure path read [docs/error-context.md](../../docs/error-context.md); to trace an error, [docs/error-triage.md](../../docs/error-triage.md).

**Never save a file built with pdf-lib's `copyPages`; use `copyPagesInto` (`src/editor/adapters/pdf/keptPages.ts`).** pdf-lib follows every link, form field and shared resource list out of a kept page, so pages the person took out stayed readable inside the file (PDK-258, Redact's PDK-176). Import it dynamically: it carries pdf-lib. Guard: `src/test/cross-tool/removedPages.test.ts`.

**Files in the wild are malformed; optional facts never fail the job.** A creation date, a title, a thumbnail or a page label is decoration or a sort hint: read it inside its own `try` and carry on without it (Merge's `inspectPdf` and `/CreationDate ()`, MERGE-23). pdf-lib already survives leading or trailing junk, a wrong or missing `startxref`, a truncated tail and CR-only line endings (fuzzed 2026-10-15 on `num-5.pdf`); only a missing `%PDF-` header and metadata getters throw. A catalog whose `/Pages` is lost loads but throws at `getPageCount()`; pdf.js rejects it too, unless an earlier revision still holds a page list. When exactly one page-tree root survives, `loadPdfWithPages` (`src/lib/pdf/loadPdfPages.ts`) repoints the catalog at it and hands back repaired bytes for pdf.js too; it never orders loose pages itself, and every lost `/Pages`, repaired or not, sends a `pdf_page_tree` event (DEBT-54), naming the tool whose page it ran on (`toolIdForPath` in `openPdfDoc.ts`, kept out of the telemetry every page loads, DEBT-55). Edit PDF, Split, Sign, Merge, Redact, Compress, Unlock/Protect and Highlight repair through it (`openPdfDoc` with `repair`, one read per open reporting, DEBT-55; in Sign and Highlight that read is the comment read-back, `importAnnotations.ts`, which runs first and may hand on bytes already repaired). Production's shape is a later revision that wrote a catalog without `/Pages`: pdf.js opens it from the earlier revision, pdf-lib does not (`withLaterRevisionLostPages` in `src/test/support/pdfPageTreeFixtures.ts` makes one of any PDF, encrypted included).

## Async results that went stale

A handler that awaits and then writes state takes a `useLatestRun()` ticket (`src/lib/hooks/useLatestRun.ts`) before its first `await` and checks `isCurrent()` after each one, so a newer tap, file or reset drops the older result (DEBT-18, ARCH-132). A run that holds a resource keeps it in its own closure and closes only its own: an older Save to Drive run once closed the newer run's channel (DRIVE-08). Where a second tap must be ignored rather than replace the first, use an in-flight flag set before the first `await` (DRIVE-09). Inside an effect, its own `let cancelled` cleanup flag is the right tool.

## Cross-tool hand-offs, and the reverse

Merge's done state is the model: quiet secondary verbs next to the result, each with the target
tool's icon ("Compress", "Sign"), never in front of Download, never a sales row, always in the
app's voice (`e2e/handoff/merge-handoff.spec.js`). Look for the reverse too: an error or empty state
that points at the sibling tool that solves it (an encrypted file linking to Unlock, an oversized
draft to Compress). Every tool's done state should propose its own organic next-tool actions. See
heading 13 of [docs/ux-design-guidelines.md](../../docs/ux-design-guidelines.md).

**A flag that disables a control for the navigation it starts must be `useNavigatingAway()`
(`src/lib/hooks/useNavigatingAway.ts`), never a plain `useState(false)`.** Pressing Back does not re-run the
island: the browser restores the page it froze on the way out, island state and all (bfcache), so the
flag comes back set and the control it disabled is dead for good. The home launcher came back with
every recent tile, the picker and the drop target disabled, reading "Opening..." forever, so a second
document could never be opened (reported 2026-09-22 on iOS); Merge's "Compress" / "Sign" and
Split's and Redact's "Compress" came back greyed out the same way. The hook clears the flag on a
`pageshow` whose `persisted` is true, and only that one: an ordinary load fires `pageshow` after
`load`, long after a `client:load` island is interactive, and clearing there would drop the flag out
from under a hand-off still reading its file. `npm run test:navigating-away` enforces it (DEBT-21). **Two Playwright
defaults hide the whole class, and each one on its own makes a guard pass against the bug**: the
default headless `chromium` is chrome-headless-shell, which has no back/forward cache at all, and
Playwright launches Chromium with `--disable-back-forward-cache` among its default switches (an
`--enable-features=BackForwardCache` arg does not override it; `ignoreDefaultArgs` does). The first
attempt at a guard here "proved" the bug was untestable in a browser when it had only proved that
switch was on. `e2e/home/back-navigation.spec.js` sets `channel: 'chromium'`, drops the switch and
blocks service workers: red 5 runs out of 5 without the fix, green 5 out of 5 with it. It also
asserts that a value left on `window` survived the Back, so it fails loudly rather than passing
silently if a restore ever stops happening.

**A recent tile opens its file on every tool.** The tile only moves the tool's pointer and leaves a one-shot `noteRecentOpen` mark; a `restoresDraft` tool follows the pointer itself (`useDraftRestore` takes the mark), and for every other tool `useHandoffFilesIntake` opens the pointed entry when the mark is there and no hand-off is pending (2026-11-29: PDF to Image, Compress, Split, Edit PDF and Unlock opened an empty dropzone). Guards: `useHandoffIntake.test.tsx` per registry row, `src/tools/to-image/e2e/recent-tile-opens-file.spec.js` across the real seam.

**One hand-off key can open two pages.** `compress` is the key for Compress and Compress Image, which mount the same island, and a hand-off is taken by whichever loads first. `useHandoffIntake` therefore asks `takeHandoff(tool, accept)` for only what the page takes (`src/lib/handoff/handoffKinds.ts`: PDFs on `/compress/`, photos on `/compress-image/`) and the store leaves the rest in place, so a PDF parked for Compress never opened on Compress Image (reported 2026-10-15; there is no draft restore on either page).

## UX design guidelines

Before designing or reviewing any tool's loaded state, read
[docs/ux-design-guidelines.md](../../docs/ux-design-guidelines.md) in full; these are the choices
settled on the Merge rebuild and the questions to ask of the next tool. One line each, in order:

1. The output is the centre: the document on screen is what downloads, inputs are a rail beside it.
2. The simple case is the minimum: pick files, Download, no step that exists only to show a button.
3. Disclose by state, not by disclosure: options and next steps appear only once an output exists.
4. Every row is one kind of thing: inputs, status, commands, settings, primary control, next steps.
5. Name the output, and let people rename it in place: the heading is the file name, editable inline.
6. Undo over confirm: reversible actions get an Undo chip, never a dialog.
7. Labels, not hints: identify by a visible tag or word, not by an icon alone.
8. Touch is not hover with bigger targets: 44px targets, no hover-only affordance, no bottom sheet: a sticky top bar with a quiet Download, the call to action in the completion row.
9. Bidi is part of the design, not a fix: direction, isolation and start/end alignment from the start.
10. Speed is part of the experience: the first visible row before the heavy work starts.
11. Drafts are a quiet feature: a status line, never a banner or a modal.
12. The empty state is the hero: one full-height desktop first screen where the tool acts out its job, never an empty box ([record](../../docs/tool-hero-show-the-verb.md)). At 640px and under the page-grid tools do the same: the stage's rows make the card fill one screen and the verb's band takes the spare height (`phoneFirstScreen.css`), the subhead reordered below it; never shrink the verb to make room.
13. Cross-tool hand-offs, and the reverse: quiet next-tool verbs, and sibling tools linked from errors.
14. How we review: measure in a real browser, rank findings, verify touch on a real phone.

The doc's closing section, "Reviewing the next tool: questions to ask first", is the checklist to
open before starting a review.
