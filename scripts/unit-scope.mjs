#!/usr/bin/env node
// ARCH-28: unit tests selected by file impact (Vitest's own module graph),
// not by Nx project. Before this, `scripts/affected-scope.mjs`'s CORE_PROJECTS
// rule (site/shell/editor/lib) ran all ~193 unit test files on any change
// under those four folders - measured 46 of 53 wide runs in the ARCH-22
// window - even though `npx vitest related <file> --run` alone already
// selects a handful of real dependents for most of those same files (2 for
// an editor file, 13 for a lib file, 1 for a shell file - see
// ARCH-28's own numbers). This file is the new, single
// source of truth for "which test files does a set of changed files
// select", used by CI's `checks` job and `check:fast` alike -
// see resolveUnitScope()/runUnitByImpact() at the bottom.
//
// `vitest related` cannot see a file that a test reads with `node:fs`
// (readFileSync/readdirSync) instead of `import`, or a test that walks the
// whole repo at run time, or a change to shared config that alters what
// "related" even means. WIDEN_RULES below is the explicit, unit-tested
// compensation table for exactly those blind spots - one rule per resource
// bucket, each backed by a measured or same-pattern-inferred row in the
// ARCH-28 blind-spot inventory (ask the ticket's owner for the working
// scratchpad if the exact provenance is needed; the shape of each rule is
// reproduced in scripts/unit-scope.test.mjs).
//
// One pleasant fact this file leans on throughout: passing a TEST file's own
// path as a `vitest related` seed selects exactly that file. Vitest's
// `filterTestsBySource()` seeds its "affected" set with the `related` list
// itself (`const affected = new Set(related)`) before walking import edges
// backwards from it, so a seed that is itself a discovered test spec matches
// directly - confirmed empirically on this tree: `npx vitest related
// src/lib/pdf/pdfRender.test.js --run` runs exactly that one file. That means a
// widen rule's `tests` entries can be handed to the very same `vitest
// related` call as the changed source files, no second Vitest invocation
// needed to add them.
//
// Usage:
//   node scripts/unit-scope.mjs [--base <ref>] [--head <ref>]
//     Prints the resolved scope (all/seeds/reasons) as KEY=value lines.
//   node scripts/unit-scope.mjs --run
//     Resolves the same way, then actually runs `npx vitest related
//     <seeds> --run --passWithNoTests`, or `npx vitest run` (unnarrowed) when
//     the scope widened. Exits with that command's status.

import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve as resolvePath } from 'node:path';
import { resolveBase, changedFilesWithStatus } from './change-scope.mjs';

const ROOT = resolvePath(dirname(fileURLToPath(import.meta.url)), '..');

// This file is the oracle deciding what narrows for units - never trust a
// narrowed run to validate the code that decided to narrow it, the same
// reasoning scripts/affected-scope.mjs's ORACLE_FILES gives for itself. The
// two scripts it computes the diff and the Nx scope with count too, and so
// does check-fast.mjs (ARCH-30), which decides the loop's base and typecheck.
export const ORACLE_FILES = new Set(['scripts/unit-scope.mjs', 'scripts/change-scope.mjs', 'scripts/affected-scope.mjs', 'scripts/check-fast.mjs']);

// The one pure, exported, unit-tested table every blind spot in the ARCH-28
// inventory turned into a rule. `tests: 'all'` widens the whole push to the
// full suite (global config: changing it can alter what "related" even
// means, or what every test's behavior is, with no import edge to see);
// `tests: [...]` is a literal list of test file paths, added to the seed
// list alongside the changed files themselves (see the file header for why
// that's enough - no second merge step is needed here).
export const WIDEN_RULES = [
  {
    id: 'pinned-notes-hebrew-font',
    reason: 'pinnedNotesFont.test.js reads the notes and rating note stylesheets and the two handwriting files they name',
    match: (f) => f === 'src/site-lib/PinnedNotes.module.css' || f === 'src/shell/RatingWords.module.css' || f === 'public/fonts/GveretLevinDemo-Regular.ttf' || f === 'public/fonts/Caveat-Regular.ttf',
    tests: ['src/site-lib/pinnedNotesFont.test.js'],
  },
  {
    id: 'ci-workflows',
    reason: 'a workflow change alters the environment every CI test runs in (checkout depth, Node, env); run 34890208527 broke gitLastModified.test.js this way',
    match: (f) => f.startsWith('.github/workflows/'),
    tests: 'all',
  },
  {
    id: 'vitest-config',
    reason: 'vitest.config.js defines what "related" means; a change here can silently narrow, widen or misconfigure everything',
    match: (f) => f === 'vitest.config.js',
    tests: 'all',
  },
  {
    id: 'astro-config',
    reason: 'astro.config.mjs can change module resolution/aliasing every test relies on',
    match: (f) => f === 'astro.config.mjs',
    tests: 'all',
  },
  {
    id: 'tsconfig',
    reason: 'a tsconfig change can alter type resolution with no import edge to trace',
    match: (f) => /^tsconfig(\..+)?\.json$/.test(f),
    tests: 'all',
  },
  {
    id: 'package-manifest',
    reason: 'a dependency version bump can change the behavior of every test that transitively depends on it',
    match: (f) => f === 'package.json' || f === 'package-lock.json',
    tests: 'all',
  },
  {
    id: 'lib-pdf-fixtures',
    reason: 'read by fs.readFileSync/path.resolve, not imported (the tool round-trip tests)',
    match: (f) => f.startsWith('src/lib/__fixtures__/'),
    tests: [
      'src/tools/redact/lib/redact.test.js',
      'src/editor-ui/hooks/useEditorFileSession.test.tsx',
      'src/tools/sign/lib/runSignExport.test.ts',
      'src/tools/sign/lib/sign.test.js',
      'src/tools/compress/hooks/useFileIntake.test.tsx',
      'src/tools/compress/lib/compress.test.js',
      'src/tools/compress/lib/compressCallbacks.test.ts',
      'src/tools/edit-pages/PdfEditPagesTool.finish.test.tsx',
      'src/tools/edit-pages/PdfEditPagesTool.open.test.tsx',
      'src/tools/edit-pages/PdfEditPagesTool.test.tsx',
      'src/tools/edit-pages/lib/editPages.test.js',
      'src/tools/merge/PdfMergeTool.browser.test.tsx',
      'src/tools/merge/lib/merge.test.js',
      'src/tools/redact/PdfRedactTool.flows.browser.test.tsx',
      'src/tools/redact/hooks/useDeletableObjects.test.jsx',
      'src/tools/redact/hooks/useRedactEditor.sets.test.tsx',
      'src/tools/redact/hooks/useRedactEditor.test.tsx',
      'src/tools/redact/lib/deleteObjects.test.js',
      'src/tools/security/PdfSecurityTool.test.tsx',
      'src/tools/security/PdfSecurityTool.finish.test.tsx',
      'src/tools/security/PdfSecurityTool.preview.test.tsx',
      'src/tools/security/components/PagePreview.test.tsx',
      'src/tools/security/lib/security.test.js',
      'src/test/cross-tool/pageGridTools.browser.test.tsx',
      'src/tools/sign/PdfSignTool.test.tsx',
      'src/tools/split/PdfSplitTool.finish.test.tsx',
      'src/tools/split/PdfSplitTool.hebrew.test.tsx',
      'src/tools/split/PdfSplitTool.load.test.tsx',
      'src/tools/split/PdfSplitTool.test.tsx',
      'src/tools/to-image/PdfToImageTool.build.test.tsx',
      'src/tools/to-image/PdfToImageTool.files.test.tsx',
      'src/tools/to-image/PdfToImageTool.test.tsx',
      'src/tools/to-image/lib/toImage.test.js',
      'src/tools/merge/PdfMergeTool.test.tsx',
      'src/tools/merge/components/MergeChipBar.test.tsx',
      'src/tools/merge/components/MergeWorkspace.test.tsx',
      'src/tools/merge/hooks/useMergeTool.files.test.tsx',
      'src/tools/merge/hooks/useMergeTool.lifecycle.test.tsx',
      'src/tools/image-to-pdf/PdfImageToPdfTool.test.tsx',
      'src/lib/pdf/pdfjsPolyfills.pdfjs.test.js',
    ],
  },
  {
    id: 'compress-fixtures',
    reason: 'the COMP-01 corpus under src/tools/compress/__fixtures__/ is read by path, not imported',
    match: (f) => f.startsWith('src/tools/compress/__fixtures__/'),
    tests: ['src/tools/compress/lib/analyzePdf.test.js', 'src/tools/compress/lib/compressImages.test.js'],
  },
  {
    id: 'sign-field-fixtures',
    reason: 'PDF fixtures read by path under src/tools/sign/lib/fields/__fixtures__/',
    match: (f) => f.startsWith('src/tools/sign/lib/fields/__fixtures__/'),
    tests: [
      'src/tools/sign/lib/fieldOrder.fixtures.test.js',
      'src/tools/sign/lib/fields/formGrid.fixtures.test.js',
      'src/tools/sign/lib/fields/corpus/corpus.test.js',
      'src/tools/sign/lib/fields/formWidgets.test.js',
    ],
  },
  {
    id: 'redaction-guide-sample-pdf',
    reason: 'the committed practice-form PDF is read by path, not imported',
    match: (f) => f === 'public/images/redaction-guide/sample.pdf',
    tests: [
      'src/tools/sign/lib/fields/formWidgets.test.js',
      'src/tools/sign/lib/fields/formGrid.fixtures.test.js',
      'src/tools/sign/lib/fields/corpus/corpus.test.js',
      'src/tools/sign/lib/fields/corpus/scoring/scoring.test.js',
      'scripts/generate-practice-form.test.mjs',
      'src/tools/sign/hooks/carriedFontSize.practiceForm.test.tsx',
      'src/tools/sign/hooks/fullNameFieldSizing.practiceForm.test.tsx',
      'src/tools/sign/hooks/useFormFieldRegions.practiceForm.test.tsx',
      'src/site-lib/FileDropzone.test.tsx',
    ],
  },
  {
    id: 'practice-letter-pdf',
    reason: 'the committed practice letter is read by path, not imported',
    match: (f) => f === 'public/images/redaction-guide/practice-letter.pdf',
    tests: [
      'scripts/generate-practice-letter.test.mjs',
      'src/tools/redact/lib/find/practiceLetter.test.js',
      'src/site-lib/FileDropzone.test.tsx',
    ],
  },
  {
    id: 'practice-paper-pdf',
    reason: 'the committed practice paper is read by path, not imported',
    match: (f) => f === 'public/images/paper-reader-guide/practice-paper.pdf',
    tests: ['scripts/generate-practice-paper.test.mjs'],
  },
  {
    id: 'practice-booklet-files',
    reason: 'the committed practice booklet and pictures are read by path, not imported',
    match: (f) => f.startsWith('public/images/practice/'),
    tests: ['scripts/generate-practice-booklet.test.mjs', 'src/site-lib/practiceOffers.test.ts'],
  },
  {
    id: 'scoring-corpus',
    reason: 'baselines.json, its forms and ground-truth files are all read by path from scoring.test.js',
    match: (f) => f.startsWith('src/tools/sign/lib/fields/corpus/scoring/') || f.startsWith('scripts/spike/mobi-10/ground-truth/'),
    tests: ['src/tools/sign/lib/fields/corpus/scoring/scoring.test.js'],
  },
  {
    id: 'scan-real-corpus',
    reason: 'the labelled photos, labels.json and baseline.json under scan/lib/edges/real/ are read by path from realCorpus.test.ts',
    match: (f) => f.startsWith('src/tools/scan/lib/edges/real/'),
    tests: ['src/tools/scan/lib/edges/realCorpus.test.ts'],
  },
  {
    id: 'font-binaries',
    reason: 'real font binaries under public/fonts/ are read by name/readdirSync, not imported',
    match: (f) => f.startsWith('public/fonts/'),
    tests: [
      'src/editor/text/fontAttribution.test.js',
      'src/editor/text/fontCoverage.test.js',
      'src/editor/text/fontCoverageTable.test.js',
      'src/editor/text/fonts.test.js',
      'src/editor/registry/hebrewMarkPlacement.test.js',
      'src/editor/registry/textShaping.test.js',
      'src/test/cross-tool/textCoverage.test.js',
      'src/tools/sign/lib/sign.test.js',
      'src/tools/sign/PdfSignTool.test.tsx',
      'src/tools/scan/hooks/useScanPdfPages.browser.test.tsx',
    ],
  },
  {
    id: 'blame-ignore-revs',
    reason: 'gitLastModified.js reads .git-blame-ignore-revs by path to skip structure-only commits (SEO-49)',
    match: (f) => f === '.git-blame-ignore-revs',
    tests: ['src/site-lib/gitLastModified.test.js'],
  },
  {
    id: 'hero-demo-css-text-read',
    reason: 'the hero demo tests read these with fs.readFileSync, which the import graph does not follow',
    match: (f) => ['public/hero-demo-noscript.css', 'src/components/HeroDemo/HeroDemo.module.css', 'src/components/home/HomeHero.astro'].includes(f),
    tests: ['src/components/HeroDemo/heroDemoStageDefaults.test.js', 'src/components/HeroDemo/signatures.test.ts'],
  },
  {
    id: 'e2e-projects-guard',
    reason: 'scripts/e2e-projects.test.mjs lists every project.json with git, reads spec text, the tool routes under src/pages/ and nx.json/playwright.config.js; no import edge reaches it',
    match: (f) =>
      /(^|\/)project\.json$/.test(f) ||
      /^e2e\/.+\.spec\.js$/.test(f) ||
      /^src\/tools\/[^/]+\/e2e\/.+\.spec\.js$/.test(f) ||
      f.startsWith('src/pages/') ||
      f === 'nx.json' ||
      f === 'playwright.config.js',
    tests: ['scripts/e2e-projects.test.mjs'],
  },
  // QUAL-41: files a spec reads by name that nothing else seeds. The scanner in
  // scripts/check-spec-file-reads.mjs found each pair; each row names the readers.
  {
    id: 'scoring-forms-read-elsewhere',
    reason: 'the scoring corpus PDFs are also read by path from the comb, Zapf checkbox and security tests',
    match: (f) => f.startsWith('src/tools/sign/lib/fields/corpus/scoring/forms/'),
    tests: [
      'src/tools/sign/lib/fields/corpus/combRowHeight.test.js',
      'src/tools/sign/lib/fields/corpus/zapfCheckboxSquare.test.js',
      'src/tools/security/lib/security.test.js',
    ],
  },
  {
    id: 'practice-document-generator-inputs',
    reason: 'the generators read the ground truth, global.css, their drawings, the fonts and the committed pictures by path',
    match: (f) => ['src/tools/sign/lib/fields/corpus/scoring/ground-truth/practice-form-page1.json', 'src/styles/global.css'].includes(f)
      || /^scripts\/practice-(form|letter)-[a-z]+\.(svg|png)$/.test(f)
      || /^public\/fonts\/(Arimo-(Regular|Bold)|Sacramento-Regular)\.ttf$/.test(f)
      || /^public\/images\/redaction-guide\/(sample|practice-letter)-preview\.svg$/.test(f),
    tests: [
      'scripts/generate-practice-form.test.mjs',
      'scripts/generate-practice-letter.test.mjs',
      'scripts/generate-practice-paper.test.mjs',
      'scripts/practice-document-kit.test.mjs',
    ],
  },
  {
    id: 'guard-clis-run-by-path',
    reason: 'QUAL-48: these guards are run as a child process on a planted tree, so no import edge reaches their tests',
    match: (f) => ['scripts/verify-csp.js', 'scripts/check-trailing-slash-redirects.js', 'scripts/generate-precache-manifest.mjs', 'scripts/check-page-weight.js', 'scripts/pageCss.mjs', 'scripts/precacheClosure.mjs', 'scripts/vitest-worker-watchdog.mjs', 'scripts/vitest-worker-watchdog-core.mjs'].includes(f),
    tests: [
      'scripts/verify-csp.test.mjs',
      'scripts/check-trailing-slash-redirects.test.mjs',
      'scripts/generate-precache-manifest.test.mjs',
      'scripts/check-page-weight.test.mjs',
      'scripts/vitest-worker-watchdog.test.mjs',
    ],
  },
  {
    id: 'middleware-text-read',
    reason: 'acceptNegotiation.test.js reads middleware.ts as text',
    match: (f) => f === 'middleware.ts',
    tests: ['src/site-lib/acceptNegotiation.test.js'],
  },
  {
    id: 'redact-spike-corpus',
    reason: 'deleteSharedImage.test.js reads the RED-18 corpus PDFs by path',
    match: (f) => f.startsWith('spikes/red-18/corpus/'),
    tests: ['src/tools/redact/lib/deleteSharedImage.test.js'],
  },
  {
    id: 'redact-red01-corpus',
    reason: 'hiddenPages.test.js reads a RED-01 corpus form by path (PDK-176)',
    match: (f) => f.startsWith('spikes/red-01/corpus/'),
    tests: ['src/tools/redact/lib/hiddenPages.test.js'],
  },
  {
    id: 'hero-condense-sources',
    reason: 'heroCondense.test.js reads the tool hero and stage components as text',
    match: (f) => f === 'src/components/ToolHero.astro' || f === 'src/components/tool-page/ToolStage.astro',
    tests: ['src/site-lib/heroCondense.test.js'],
  },
  {
    id: 'compare-figure-css',
    reason: 'compareFigure.test.js reads compareFigure.css as text',
    match: (f) => f === 'src/components/compareFigure.css',
    tests: ['src/components/compareFigure.test.js'],
  },
  {
    id: 'compare-matrix',
    reason: 'contentTables.test.js reads CompareMatrix.astro as text',
    match: (f) => f === 'src/components/CompareMatrix.astro',
    tests: ['src/components/contentTables.test.js'],
  },
  {
    id: 'sign-toolbar-css',
    reason: 'SignToolbar.test.tsx reads SignToolbar.module.css as text',
    match: (f) => f === 'src/editor-ui/SignToolbar.module.css',
    tests: ['src/tools/sign/components/SignToolbar.test.tsx'],
  },
  {
    id: 'shell-tool-css',
    reason: 'shellPageRangeField.test.tsx reads PdfTool.module.css as text',
    match: (f) => f === 'src/shell/PdfTool.module.css',
    tests: ['src/test/cross-tool/shellPageRangeField.test.tsx'],
  },
  {
    id: 'file-dropzone-css',
    reason: 'FileDropzone.test.tsx reads FileDropzone.module.css as text',
    match: (f) => f === 'src/site-lib/FileDropzone.module.css',
    tests: ['src/site-lib/FileDropzone.test.tsx'],
  },
  {
    id: 'vercel-json',
    reason: 'vercel-flags-cache.test.mjs (MEM-42) and live-commit.test.mjs (PDK-184) read vercel.json, and agentDiscovery.test.js its Link header',
    match: (f) => f === 'vercel.json',
    tests: ['src/data/agentDiscovery.test.js', 'scripts/vercel-flags-cache.test.mjs', 'scripts/live-commit.test.mjs'],
  },
  // QUAL-41: specs that read a whole folder. The guard asks about every tracked file inside it, so each rule
  // matches the whole folder even where the spec only lists names (a conservative extra seed, not a miss).
  {
    id: 'patches-folder',
    reason: 'patch-browser-safety.test.mjs reads every file in patches/',
    match: (f) => f.startsWith('patches/'),
    tests: ['scripts/patch-browser-safety.test.mjs'],
  },
  {
    id: 'i18n-folder',
    reason: 'i18nImportsNothingAbove.test.js lists src/i18n/ and reads each file',
    match: (f) => f.startsWith('src/i18n/'),
    tests: ['src/i18n/i18nImportsNothingAbove.test.js'],
  },
  {
    id: 'localized-tools-content',
    reason: 'toolsH1Name.test.js, localizedToolPage.test.js and practiceOffers.test.ts walk src/content/localized-tools/',
    match: (f) => f.startsWith('src/content/localized-tools/'),
    tests: ['src/i18n/toolsH1Name.test.js', 'src/site-lib/localizedToolPage.test.js', 'src/site-lib/practiceOffers.test.ts'],
  },
  {
    id: 'api-folder',
    reason: 'functionImports.test.js lists api/ and follows each entry\'s runtime imports',
    match: (f) => f.startsWith('api/'),
    tests: ['src/site-lib/functionImports.test.js'],
  },
  {
    id: 'tools-folder-listing',
    reason: 'toolFolders.test.js lists src/tools/ and checks each tool has a project.json and a page under src/pages/',
    match: (f) => f.startsWith('src/tools/') || f.startsWith('src/pages/'),
    tests: ['src/test/cross-tool/toolFolders.test.js'],
  },
  {
    id: 'tools-inline-english',
    reason: 'toolsHaveNoInlineEnglish.test.js reads every non-test .ts/.tsx under src/tools/ as text (LOC-19: a new catalogue outside messages.ts reached main)',
    match: (f) => f.startsWith('src/tools/') && /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f),
    tests: ['src/test/cross-tool/toolsHaveNoInlineEnglish.test.js'],
  },
  {
    id: 'llms-txt',
    reason: 'public/llms.txt is read with fs.readFileSync(path.join(process.cwd(), ...))',
    match: (f) => f === 'public/llms.txt',
    tests: ['src/data/llmsTxt.test.js', 'src/data/agentDiscovery.test.js'],
  },
  {
    id: 'agent-discovery-files',
    reason: 'the ARD manifest, agent-skills index, SKILL.md and agents.md are read with fs.readFileSync; the index carries a digest of SKILL.md',
    match: (f) => f.startsWith('public/.well-known/') || f === 'public/agents.md',
    tests: ['src/data/agentDiscovery.test.js'],
  },
  {
    id: 'home-page-shell-text-read',
    reason: 'global.css and the home hero (ARCH-56 moved it out of the layout) are read as text for a contrast/markup check',
    match: (f) => f === 'src/styles/global.css' || f === 'src/components/home/HomeHero.astro',
    tests: ['src/styles/colorContrast.test.js', 'src/pages/__tests__/index.test.js'],
  },
  {
    id: 'sign-language-content-page',
    reason: 'the SEO content page is checked against editor coverage data, not imported',
    match: (f) => f === 'src/content/content-pages/sign-pdf-in-your-language.yaml',
    tests: ['src/test/seo/signLanguagePage.test.js'],
  },
  {
    id: 'editor-fonts-css',
    reason: 'generated font CSS read as text (also covered by font-binaries for the fonts it lists)',
    match: (f) => f === 'src/styles/editorFonts.css',
    tests: ['src/editor/text/fonts.test.js'],
  },
  {
    id: 'draft-store-sw-text-read',
    reason: 'draftStore.ts, draftIdb.ts (its DB constants) and public/sw.js are read as text by the sync guards, not imported',
    match: (f) => f === 'src/lib/drafts/draftStore.ts' || f === 'src/lib/drafts/draftIdb.ts' || f === 'public/sw.js',
    tests: ['src/lib/drafts/draftStoreServiceWorkerSync.test.js', 'scripts/sw.test.mjs'],
  },
  {
    id: 'enhance-worker-url',
    reason: 'the enhance worker is started from its own URL in Chromium, not imported',
    match: (f) => f === 'src/tools/highlight/lib/enhance/enhance.worker.ts',
    tests: ['src/tools/highlight/lib/enhance/enhance.worker.browser.test.ts'],
  },
  {
    id: 'redact-jpeg-worker-url',
    reason: 'Redact\'s JPEG worker is started from its own URL in Chromium, not imported',
    match: (f) => f === 'src/tools/redact/lib/jpeg.worker.ts',
    tests: ['src/tools/redact/lib/paintBoxes.browser.test.ts'],
  },
  {
    id: 'scan-page-worker-url',
    reason: 'Scan\'s page worker is started from its own URL in Chromium, not imported',
    match: (f) => /^src\/tools\/scan\/lib\/pageWork\/(page\.worker|exifProbe|protocol)\.ts$/.test(f),
    tests: ['src/tools/scan/lib/pageWork/page.worker.browser.test.ts'],
  },
  {
    id: 'scan-camera-worker-url',
    reason: 'Scan\'s camera worker is started from its own URL in Chromium, not imported, and it reads frames with capture/',
    match: (f) => f === 'src/tools/scan/lib/camera/camera.worker.ts' || /^src\/tools\/scan\/lib\/capture\/(?!.*\.test\.)/.test(f),
    tests: ['src/tools/scan/lib/camera/camera.worker.browser.test.ts'],
  },
  {
    id: 'form-field-regions-text-parse',
    reason: 'read as text and statically parsed (deliberately not imported - a .js test can\'t import a .ts file here)',
    match: (f) => f === 'src/tools/sign/hooks/useFormFieldRegions.ts',
    tests: ['src/tools/sign/hooks/useFormFieldRegions.wiring.test.js'],
  },
  {
    id: 'editor-dependency-directions-fixtures',
    reason: 'the checker reads its fixture trees from disk, not through an import (LAND-09: the checker itself is imported)',
    match: (f) => f.startsWith('scripts/fixtures/editor-dependency-directions/'),
    tests: ['scripts/check-editor-dependency-directions.fixtures.test.mjs'],
  },
  // Tests that enumerate files at run time and read them as data (a walk helper, git ls-files, a glob,
  // the import graph). Each row matches every file under what the test enumerates, tests and non-source
  // files included: mirroring each test's own extension filter drifted before (the .mjs/.astro and
  // .spec gaps), and these guards are cheap (the whole set runs in about 2s). scripts/check-spec-file-reads.mjs
  // fails a walking test no row names. 2026-12-16: pdfPrimitives.test.js had none, so a src/lib/drafts
  // change broke it while CI and check:push stayed green.
  {
    id: 'src-tree-guards',
    reason: 'these guards walk every file under src/ (or follow api/ imports into it) at run time, so no import edge reaches them',
    match: (f) => f.startsWith('src/'),
    tests: [
      'src/lib/pdf/pdfPrimitives.test.js',
      'src/lib/pdf/pdfRender.test.js',
      'src/lib/pdf/pdfjsWasm.test.js',
      'src/test/noCamelCaseSvgAttrs.test.js',
      'scripts/check-module-boundaries.import-scan.test.mjs',
      'scripts/dev-scan-entries.test.mjs',
      'src/site-lib/functionImports.test.js',
      'src/test/cross-tool/backdropFilterOrder.test.js',
      'scripts/pdfLibTrim.test.mjs',
    ],
  },
  {
    id: 'handoff-single-door',
    reason: 'handoffSingleDoor.test.js lists src/ and api/ with git ls-files and reads each source file',
    match: (f) => f.startsWith('src/') || f.startsWith('api/'),
    tests: ['src/test/cross-tool/handoffSingleDoor.test.js'],
  },
  {
    id: 'real-reach-graph',
    reason: 'affected-scope.test.mjs builds the import graph over src/, api/, e2e/ and middleware.ts and asserts on files it names',
    match: (f) => f.startsWith('src/') || f.startsWith('api/') || f.startsWith('e2e/') || f === 'middleware.ts',
    tests: ['scripts/affected-scope.test.mjs'],
  },
  {
    id: 'tools-tree-guards',
    reason: 'pdfIntake.test.js walks src/tools/ and draftRestoreFlag.test.ts and slowOpenCard.test.ts read it through import.meta.glob ?raw',
    match: (f) => f.startsWith('src/tools/'),
    tests: ['src/lib/handoff/pdfIntake.test.js', 'src/test/cross-tool/draftRestoreFlag.test.ts', 'src/test/cross-tool/slowOpenCard.test.ts'],
  },
  {
    id: 'compat-inputs-scan',
    reason: 'compatInputs.test.tsx walks src/tools/redact, src/tools/sign and src/editor-ui for range/color inputs',
    match: (f) => ['src/tools/redact/', 'src/tools/sign/', 'src/editor-ui/'].some((dir) => f.startsWith(dir)),
    tests: ['src/tools/redact/components/compatInputs.test.tsx'],
  },
  {
    id: 'check-guards-ls-files',
    reason: 'repo-files.test.mjs lists scripts/check-*.{js,mjs} and reads each for a tracked-only ls-files call',
    match: (f) => /^scripts\/check-[^/]*\.m?js$/.test(f),
    tests: ['scripts/repo-files.test.mjs'],
  },
  {
    id: 'licenses-text-read',
    reason: 'fontAttribution.test.js reads THIRD_PARTY_LICENSES.md and src/pages/licenses.astro with readFileSync',
    match: (f) => f === 'THIRD_PARTY_LICENSES.md' || f === 'src/pages/licenses.astro',
    tests: ['src/editor/text/fontAttribution.test.js'],
  },
];

// ---------------------------------------------------------------------------
// Pure: given the changed files (each `{ path, status }`, status one of
// 'A'/'M'/'D' - changedFilesWithStatus() already turns a detected rename
// into just its destination path with status 'A', so there is no separate
// 'R' to handle here; see that function's own comment for why) and an
// `exists` probe, decide whole-suite vs. a seed list for `vitest related`.
// No git/vitest call in here - scripts/unit-scope.test.mjs exercises this
// directly with synthetic inputs, the way affected-scope.test.mjs pins
// deriveScope().
// `mode: 'ci'` (default) fails open to the whole suite. `mode: 'local'`
// (QUAL-24) never does: what CI would widen on is noted as a reason and
// selection carries on with the seeds the diff does reach.
export function selectUnitTests({ files, exists = () => true, mode = 'ci' }) {
  const local = mode === 'local';
  if (files.length === 0) {
    return local
      ? { all: false, seeds: [], reasons: ['empty diff: no unit tests'] }
      : { all: true, seeds: [], reasons: ['empty changed-file list'] };
  }

  const paths = files.map((f) => f.path);
  const reasons = [];
  // Returns the CI-widening result, or in local mode records the reason and
  // lets selection continue.
  const widen = (reason) => {
    if (!local) return { all: true, seeds: [], reasons: [reason] };
    reasons.push(`CI runs the full suite: ${reason}`);
    return null;
  };

  const oracleHits = paths.filter((p) => ORACLE_FILES.has(p));
  if (oracleHits.length > 0) {
    const early = widen(`CI oracle changed: ${oracleHits.join(', ')}`);
    if (early) return early;
  }

  for (const rule of WIDEN_RULES) {
    if (rule.tests !== 'all') continue;
    const hits = paths.filter(rule.match);
    if (hits.length > 0) {
      const early = widen(`widen rule "${rule.id}" (${rule.reason}): ${hits.join(', ')}`);
      if (early) return early;
    }
  }

  // A deletion `vitest related` can never see: the path is gone, so it
  // silently contributes zero tests (measured: exit 0, "No test files
  // found"). A basename/path git-grep at the base commit was considered and
  // rejected as the primary mechanism for this - a generic basename both
  // false-positives (an unrelated file of the same name) and false-negatives
  // (a re-export hides the real reference) too easily to trust for
  // something CI treats as authoritative - so in CI an unpaired deletion
  // widens to the whole suite instead, the same fail-open direction every
  // other ambiguous case here takes. Locally it just contributes nothing.
  const deletions = files.filter((f) => f.status === 'D');
  if (deletions.length > 0) {
    const early = widen(`unpaired deletion (no reliable way to find its tests): ${deletions.map((f) => f.path).join(', ')}`);
    if (early) return early;
  }

  const extraTests = new Set();
  for (const rule of WIDEN_RULES) {
    if (rule.tests === 'all') continue;
    const hits = paths.filter(rule.match);
    if (hits.length === 0) continue;
    reasons.push(`widen rule "${rule.id}" (${rule.reason}): ${hits.join(', ')}`);
    for (const t of rule.tests) extraTests.add(t);
  }

  const existingChanged = paths.filter((p) => exists(p));
  const seeds = [...new Set([...existingChanged, ...extraTests])].sort();

  if (seeds.length === 0) {
    return local
      ? { all: false, seeds: [], reasons: [...reasons, 'no unit test reaches this diff'] }
      : { all: true, seeds: [], reasons: ['no seed file survives on disk'] };
  }

  return { all: false, seeds, reasons: reasons.length ? reasons : ['narrowed to vitest related'] };
}

// ---------------------------------------------------------------------------
// Impure: resolves the same base scripts/affected-scope.mjs's resolveScope()
// does (reused from change-scope.mjs, so the two cannot resolve two
// different diffs for the same push), reads real file statuses and real
// disk state, and calls selectUnitTests() above. This is the one function
// CI and check:fast both call - see the header comment.
export function resolveUnitScope({ explicitBase, explicitHead, mode = 'ci' } = {}) {
  const base = resolveBase(explicitBase);
  if (!base) {
    if (mode === 'local') return { all: false, seeds: [], reasons: ['no usable base: unit tests skipped, CI runs them'] };
    return { all: true, seeds: [], reasons: [`no usable base (${explicitBase ?? 'origin/main'})`] };
  }

  const files = changedFilesWithStatus(base, explicitHead);
  return selectUnitTests({ files, exists: (p) => existsSync(join(ROOT, p)), mode });
}

// Exported for scripts/check-fast.mjs and scripts/affected-scope.mjs's
// callers: given the scope resolveUnitScope() (or a synthetic one in a test)
// returned, actually run the selected unit tests. A spawn-level failure (the
// process could not even be started - not a real test failure, which still
// exits through spawnSync normally) is the "vitest related errors" fail-open
// case: fall back to the full, unnarrowed `vitest run`.
// `browser: false` leaves Vitest's browser project out: check:fast never starts Chromium.
export function runUnitByImpact(scope, spawn = spawnSync, { browser = true } = {}) {
  const projects = browser ? [] : ['--project=!browser'];
  if (!scope.all && scope.seeds.length === 0) {
    console.error('unit-scope: no unit tests selected');
    return 0;
  }
  if (!scope.all && scope.seeds.length > 0) {
    const result = spawn('npx', ['vitest', 'related', ...scope.seeds, '--run', '--passWithNoTests', ...projects], { stdio: 'inherit', cwd: ROOT });
    if (!result.error) return result.status ?? 1;
    console.error(`unit-scope: "vitest related" could not be started (${result.error.message}); falling back to the full suite.`);
  }
  const result = spawn('npx', ['vitest', 'run', ...projects], { stdio: 'inherit', cwd: ROOT });
  return result.status ?? 1;
}

// ARCH-136: what ci.yml's scope job sizes `units` and `units-browser` with. Only a clean narrowed scope
// narrows: no scope, `all`, anything malformed or a seed with whitespace (the seeds travel
// space-separated) is the whole suite. A narrowed run keeps the shards, because a seed set can still
// reach most of the suite.
export function ciUnitOutputs(scope) {
  const full = { unit_shards: '[1,2,3,4]', unit_browser_shards: '[1,2]', unit_seeds: '' };
  if (!scope || scope.all !== false || !Array.isArray(scope.seeds)) return full;
  if (scope.seeds.some((s) => typeof s !== 'string' || /\s/.test(s) || s === '')) return full;
  if (scope.seeds.length === 0) return { unit_shards: '[]', unit_browser_shards: '[]', unit_seeds: '' };
  return { ...full, unit_seeds: scope.seeds.join(' ') };
}

function printScope(scope) {
  console.log(`all=${scope.all}`);
  console.log(`seeds=${scope.seeds.join(' ')}`);
  console.log(`reason=${scope.reasons.join(' | ')}`);
}

function main(argv) {
  const baseIndex = argv.indexOf('--base');
  const headIndex = argv.indexOf('--head');
  const explicitBase = baseIndex >= 0 ? argv[baseIndex + 1] : undefined;
  const explicitHead = headIndex >= 0 ? argv[headIndex + 1] : undefined;

  const scope = resolveUnitScope({ explicitBase, explicitHead });
  console.error(`unit-scope: ${scope.reasons.join(' | ')}`);

  if (argv.includes('--run')) return runUnitByImpact(scope);
  if (argv.includes('--github-output')) {
    for (const [k, v] of Object.entries(ciUnitOutputs(scope))) console.log(`${k}=${v}`);
    return 0;
  }

  printScope(scope);
  return 0;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  process.exit(main(process.argv.slice(2)));
}
