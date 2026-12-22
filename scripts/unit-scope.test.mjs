import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { selectUnitTests, runUnitByImpact, WIDEN_RULES, ORACLE_FILES, ciUnitOutputs } from './unit-scope.mjs';
const ORACLE_FILE = 'scripts/unit-scope.mjs';

/* scripts/unit-scope.mjs (ARCH-28) selects unit tests by file impact
   (Vitest's own `vitest related` module graph) instead of by Nx project.
   selectUnitTests() is the pure mapping this suite pins directly, the way
   scripts/affected-scope.test.mjs pins deriveScope() - synthetic
   files/exists inputs, no real git or vitest call. runUnitByImpact() is the
   one impure step (a spawnSync call), tested here with an injected fake
   spawn function instead of a real subprocess. */

function file(path, status = 'M') {
  return { path, status };
}

describe('WIDEN_RULES', () => {
  it('is a non-empty table of {id, reason, match, tests}', () => {
    expect(WIDEN_RULES.length).toBeGreaterThan(0);
    for (const rule of WIDEN_RULES) {
      expect(typeof rule.id).toBe('string');
      expect(typeof rule.reason).toBe('string');
      expect(typeof rule.match).toBe('function');
      expect(rule.tests === 'all' || Array.isArray(rule.tests)).toBe(true);
    }
  });

  it('names only test files that exist (the exists filter drops a moved path silently)', () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), '..');
    const missing = WIDEN_RULES.flatMap((rule) =>
      Array.isArray(rule.tests)
        ? rule.tests.filter((t) => !/[*?[]/.test(t) && !existsSync(join(root, t))).map((t) => `${rule.id}: ${t}`)
        : [],
    );
    expect(missing).toEqual([]);
  });

  it('has unique ids', () => {
    const ids = WIDEN_RULES.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('selectUnitTests: fail-open cases', () => {
  it('widens to the whole suite for an empty changed-file list', () => {
    const scope = selectUnitTests({ files: [] });
    expect(scope.all).toBe(true);
    expect(scope.seeds).toEqual([]);
    expect(scope.reasons[0]).toMatch(/empty changed-file list/);
  });

  it('widens to the whole suite when the oracle itself (scripts/unit-scope.mjs) changed', () => {
    const scope = selectUnitTests({ files: [file(ORACLE_FILE)] });
    expect(scope.all).toBe(true);
    expect(scope.reasons[0]).toMatch(/CI oracle changed/);
  });

  it('an oracle change wins even alongside an otherwise-narrow file', () => {
    const scope = selectUnitTests({ files: [file('src/tools/merge/PdfMergeTool.tsx'), file(ORACLE_FILE)] });
    expect(scope.all).toBe(true);
  });

  it.each([...ORACLE_FILES])('widens to the whole suite when %s changed (it computes the diff or the scope)', (oracle) => {
    expect(selectUnitTests({ files: [file(oracle)] }).all).toBe(true);
  });

  it.each([
    ['src/components/OtherGuides.astro', 'scripts/check-module-boundaries.import-scan.test.mjs'],
    ['src/lib/some-module.mjs', 'scripts/check-module-boundaries.import-scan.test.mjs'],
    ['THIRD_PARTY_LICENSES.md', 'src/editor/text/fontAttribution.test.js'],
    ['src/pages/licenses.astro', 'src/editor/text/fontAttribution.test.js'],
    ['public/fonts/Heebo-Regular.ttf', 'src/tools/sign/PdfSignTool.test.tsx'],
  ])('a change to %s seeds %s (review findings: read by path, not imported)', (changed, test) => {
    const scope = selectUnitTests({ files: [file(changed)] });
    expect(scope.all).toBe(false);
    expect(scope.seeds).toContain(test);
  });

  it('widens to the whole suite for a CI workflow change (run 34890208527: ci.yml broke gitLastModified.test.js)', () => {
    const scope = selectUnitTests({ files: [file('.github/workflows/ci.yml'), file('docs/troubleshooting.md')] });
    expect(scope.all).toBe(true);
    expect(scope.reasons[0]).toMatch(/ci-workflows/);
  });

  it('widens to the whole suite for an unpaired deletion, even mixed with a real narrow change', () => {
    const scope = selectUnitTests({
      files: [file('src/lib/text/format.js', 'D'), file('src/tools/merge/PdfMergeTool.tsx', 'M')],
      exists: (p) => p !== 'src/lib/text/format.js',
    });
    expect(scope.all).toBe(true);
    expect(scope.reasons[0]).toMatch(/unpaired deletion/);
    expect(scope.reasons[0]).toMatch(/src\/lib\/text\/format\.js/);
  });

  it('does not widen for a rename (destination reported as a plain "A", per changedFilesWithStatus) - only a real "D" widens', () => {
    // changedFilesWithStatus() never emits an 'A' entry with a status of 'D'
    // for the same path - this just confirms selectUnitTests only reacts to
    // an actual 'D' status, not to the mere fact that a path is new. Picked a
    // path no widen rule matches (a public/ image) so the seed list is
    // exactly the one file.
    const scope = selectUnitTests({ files: [file('public/images/moved.png', 'A')], exists: () => true });
    expect(scope.all).toBe(false);
    expect(scope.seeds).toEqual(['public/images/moved.png']);
  });

  it('widens when every changed path matches no rule and none survives on disk', () => {
    const scope = selectUnitTests({ files: [file('docs/some-removed-doc.md', 'M')], exists: () => false });
    expect(scope.all).toBe(true);
    expect(scope.reasons[0]).toMatch(/no seed file survives on disk/);
  });
});

describe('selectUnitTests: global config widens (Category 3 of the blind-spot inventory)', () => {
  it.each([
    'vitest.config.js',
    'astro.config.mjs',
    'tsconfig.json',
    'tsconfig.build.json',
    'package.json',
    'package-lock.json',
  ])('%s widens to the whole suite', (path) => {
    const scope = selectUnitTests({ files: [file(path)] });
    expect(scope.all).toBe(true);
  });

  it('does not widen for an unrelated dotfile that merely looks like config', () => {
    const scope = selectUnitTests({ files: [file('src/tools/merge/tsconfigLikeName.ts')], exists: () => true });
    expect(scope.all).toBe(false);
  });
});

describe('selectUnitTests: a core-folder change narrows, it does not force the whole suite (the central ARCH-28 fix)', () => {
  // DEBT-54: renaming a heading in errors-read.mjs broke errors-read.test.mjs,
  // which runs the script as a child process, and neither check:fast nor
  // check:push selected it.
  it('scripts/errors-read.mjs selects the test that runs it as a child process', () => {
    const scope = selectUnitTests({ files: [file('scripts/errors-read.mjs')], exists: () => true });
    expect(scope.all).toBe(false);
    expect(scope.seeds).toContain('scripts/errors-read.test.mjs');
  });

  // LOC-19: a new src/tools/sign/lib/*.ts holding Indonesian sentences reached main because
  // check:push never ran the guard that reads every tool .ts/.tsx as text.
  it('a tool source file selects the inline-English guard, which reads every tool module as text', () => {
    for (const path of ['src/tools/sign/lib/indonesian/messages.ts', 'src/tools/compress/components/LevelPicker.tsx']) {
      const scope = selectUnitTests({ files: [file(path, 'A')], exists: () => true });
      expect(scope.seeds).toContain('src/test/cross-tool/toolsHaveNoInlineEnglish.test.js');
    }
  });

  it('src/lib/drafts/draftIdb.ts selects the service-worker sync guard, which reads its DB constants as text', () => {
    const scope = selectUnitTests({ files: [file('src/lib/drafts/draftIdb.ts')], exists: () => true });
    expect(scope.seeds).toContain('src/lib/drafts/draftStoreServiceWorkerSync.test.js');
    expect(scope.seeds).toContain('scripts/sw.test.mjs');
  });

  it('src/lib/drafts/draftStore.js selects a handful of seeds, not the whole suite', () => {
    const scope = selectUnitTests({ files: [file('src/lib/drafts/draftStore.ts')], exists: () => true });
    expect(scope.all).toBe(false);
    expect(scope.seeds).toContain('src/lib/drafts/draftStore.ts');
    expect(scope.seeds).toContain('src/lib/drafts/draftStoreServiceWorkerSync.test.js');
    expect(scope.seeds).toContain('scripts/sw.test.mjs');
    // the src/ tree-guard rows also fire (any file under src/) - still nowhere
    // near the ~193-file suite.
    expect(scope.seeds).toContain('src/lib/pdf/pdfRender.test.js');
    expect(scope.seeds.length).toBeLessThan(20);
  });

  it('an editor core file (src/editor/model/editorModel.ts) is a plain seed with no matching widen rule', () => {
    const scope = selectUnitTests({ files: [file('src/editor/model/editorModel.ts')], exists: () => true });
    expect(scope.all).toBe(false);
    // still triggers the whole-src render-call-scan rule (any non-test
    // src/**/*.ts file does), but not a wider "editor is core" widen -
    // that Nx-level rule no longer applies to unit selection at all.
    expect(scope.seeds).toEqual(
      expect.arrayContaining(['src/editor/model/editorModel.ts', 'src/lib/pdf/pdfRender.test.js', 'src/lib/pdf/pdfjsWasm.test.js']),
    );
  });

  it('a shell file (src/shell/BasePdfTool.tsx) also just narrows now', () => {
    const scope = selectUnitTests({ files: [file('src/shell/BasePdfTool.tsx')], exists: () => true });
    expect(scope.all).toBe(false);
    expect(scope.seeds).toEqual(
      expect.arrayContaining(['src/shell/BasePdfTool.tsx', 'src/test/noCamelCaseSvgAttrs.test.js']),
    );
  });
});

describe('selectUnitTests: deduplicates and sorts seeds', () => {
  it('two files that both trigger the same widen rule only add its tests once', () => {
    const scope = selectUnitTests({
      files: [file('public/fonts/A.ttf'), file('public/fonts/B.ttf')],
      exists: () => true,
    });
    const fontsTest = 'src/editor/text/fonts.test.js';
    expect(scope.seeds.filter((s) => s === fontsTest)).toHaveLength(1);
  });

  it('seeds come back sorted', () => {
    const scope = selectUnitTests({
      files: [file('src/tools/split/PdfSplitTool.tsx'), file('src/tools/compress/PdfCompressTool.tsx')],
      exists: () => true,
    });
    expect(scope.seeds).toEqual([...scope.seeds].sort());
  });
});

// One representative changed file per widen rule, pulled from the table
// itself: proves every rule actually fires and adds exactly its own tests
// (plus whatever other rule the same path might also happen to match - the
// whole-src scan rules match almost anything under src/, so assertions use
// `toContain` rather than a full equality check for rows that could overlap).
describe('selectUnitTests: each blind-spot widen rule fires', () => {
  const NON_ALL_RULES = WIDEN_RULES.filter((r) => r.tests !== 'all');

  it.each(NON_ALL_RULES.map((r) => [r.id, r]))('rule "%s" adds its own tests for a matching file', (id, rule) => {
    // Find a representative path the rule's own predicate accepts by probing
    // a handful of real, already-known example inputs used elsewhere in this
    // file/blind-spot inventory - simplest reliable way to get a "some path
    // this rule matches" without re-deriving one from a regex/prefix check.
    const candidates = [
      'src/lib/__fixtures__/sample.pdf',
      'src/site-lib/PinnedNotes.module.css',
      'scripts/verify-csp.js',
      'scripts/vitest-worker-watchdog.mjs',
      'src/tools/sign/lib/fields/__fixtures__/sample.pdf',
      'src/tools/compress/__fixtures__/sample.pdf',
      'public/images/redaction-guide/sample.pdf',
      'public/images/redaction-guide/practice-letter.pdf',
      'src/tools/sign/lib/fields/corpus/scoring/baselines.json',
      'scripts/spike/mobi-10/ground-truth/x.json',
      'public/fonts/NewFont-Regular.ttf',
      'public/hero-demo-noscript.css',
      'src/components/HeroDemo/HeroDemo.module.css',
      'public/llms.txt',
      'public/.well-known/ard.json',
      'THIRD_PARTY_LICENSES.md',
      'src/styles/global.css',
      'src/layouts/HomePageLayout.astro',
      'src/content/content-pages/sign-pdf-in-your-language.yaml',
      'src/styles/editorFonts.css',
      'src/lib/drafts/draftStore.ts',
      'src/tools/highlight/lib/enhance/enhance.worker.ts',
      'src/tools/scan/lib/pageWork/page.worker.ts',
      'src/tools/scan/lib/camera/camera.worker.ts',
      'public/sw.js',
      'src/tools/sign/hooks/useFormFieldRegions.ts',
      'scripts/fixtures/editor-dependency-directions/positive/src/editor/a.ts',
      'src/lib/text/format.js',
      'src/components/HeroDemo/HeroDemo.tsx',
      'docs/x.md',
      'scripts/errors-read.mjs',
      'scripts/check-css-duplication.mjs',
      'e2e/home/project.json',
      '.git-blame-ignore-revs',
      'src/tools/sign/lib/fields/corpus/scoring/forms/income-tax-101-2024.pdf',
      'src/tools/sign/lib/fields/corpus/scoring/ground-truth/practice-form-page1.json',
      'middleware.ts',
      'vercel.json',
      'spikes/red-18/corpus/shared-header-image-full.pdf',
      'spikes/red-01/corpus/real-world-irs-1040-2024.pdf',
      'src/components/ToolHero.astro',
      'src/components/compareFigure.css',
      'src/components/CompareMatrix.astro',
      'src/editor-ui/SignToolbar.module.css',
      'src/shell/PdfTool.module.css',
      'src/site-lib/FileDropzone.module.css',
      'src/lib/telemetry/errorReportSchema.ts',
      'patches/some-package+1.0.0.patch',
      'src/i18n/messages.ts',
      'src/content/localized-tools/he/merge.yaml',
      'api/report.ts',
      'src/tools/scan/lib/edges/real/baseline.json',
      'src/tools/merge/PdfMergeTool.tsx',
    ];
    const example = candidates.find((c) => rule.match(c));
    expect(example, `no candidate path in this test matches rule "${id}" - add one`).toBeDefined();

    const scope = selectUnitTests({ files: [file(example)], exists: () => true });
    expect(scope.all).toBe(false);
    for (const t of rule.tests) {
      expect(scope.seeds).toContain(t);
    }
  });
});

// 2026-12-16: c5504503a put `instanceof ArrayBuffer` in src/lib/drafts/draftIdb.ts. The ARCH-39
// guard in pdfPrimitives.test.js walks every src file and forbids it, but nothing seeded the guard
// for a drafts change, so CI and check:push stayed green while `npm test` failed.
describe('selectUnitTests: a guard that walks src/ runs for a change anywhere under it', () => {
  it('a src/lib/drafts change selects pdfPrimitives.test.js', () => {
    const scope = selectUnitTests({ files: [file('src/lib/drafts/draftIdb.ts')] });
    expect(scope.all).toBe(false);
    expect(scope.seeds).toContain('src/lib/pdf/pdfPrimitives.test.js');
  });
});

describe('selectUnitTests: the home source-text tests follow the hero', () => {
  it('a HomeHero.astro edit seeds the two tests that read it as text (ARCH-56)', () => {
    const scope = selectUnitTests({ files: [file('src/components/home/HomeHero.astro')], exists: () => true });
    expect(scope.seeds).toContain('src/styles/colorContrast.test.js');
    expect(scope.seeds).toContain('src/pages/__tests__/index.test.js');
  });
});

describe('runUnitByImpact', () => {
  function fakeSpawn(results) {
    const calls = [];
    const spawn = (cmd, args, opts) => {
      calls.push({ cmd, args, opts });
      const next = results[calls.length - 1] ?? results[results.length - 1];
      return next;
    };
    return { spawn, calls };
  }

  it('runs "vitest related <seeds> --run --passWithNoTests" when scope narrows', () => {
    const { spawn, calls } = fakeSpawn([{ status: 0 }]);
    const status = runUnitByImpact({ all: false, seeds: ['src/lib/text/format.js', 'src/lib/text/format.test.js'] }, spawn);
    expect(status).toBe(0);
    expect(calls).toHaveLength(1);
    expect(calls[0].args).toEqual(['vitest', 'related', 'src/lib/text/format.js', 'src/lib/text/format.test.js', '--run', '--passWithNoTests']);
  });

  it('leaves the browser project out when the caller asks (check:fast)', () => {
    const { spawn, calls } = fakeSpawn([{ error: new Error('ENOENT') }, { status: 0 }]);
    runUnitByImpact({ all: false, seeds: ['src/lib/text/format.js'] }, spawn, { browser: false });
    expect(calls.map((call) => call.args)).toEqual([
      ['vitest', 'related', 'src/lib/text/format.js', '--run', '--passWithNoTests', '--project=!browser'],
      ['vitest', 'run', '--project=!browser'],
    ]);
  });

  it('runs the unnarrowed "vitest run" when scope.all is true', () => {
    const { spawn, calls } = fakeSpawn([{ status: 1 }]);
    const status = runUnitByImpact({ all: true, seeds: [] }, spawn);
    expect(status).toBe(1);
    expect(calls).toHaveLength(1);
    expect(calls[0].args).toEqual(['vitest', 'run']);
  });

  it('propagates a real test-failure exit code from the narrowed run without a second invocation', () => {
    const { spawn, calls } = fakeSpawn([{ status: 1 }]);
    const status = runUnitByImpact({ all: false, seeds: ['src/lib/text/format.js'] }, spawn);
    expect(status).toBe(1);
    expect(calls).toHaveLength(1);
  });

  it('falls back to the full suite when "vitest related" could not even be spawned (a real error, not a test failure)', () => {
    const { spawn, calls } = fakeSpawn([{ error: new Error('ENOENT') }, { status: 0 }]);
    const status = runUnitByImpact({ all: false, seeds: ['src/lib/text/format.js'] }, spawn);
    expect(status).toBe(0);
    expect(calls).toHaveLength(2);
    expect(calls[0].args[1]).toBe('related');
    expect(calls[1].args).toEqual(['vitest', 'run']);
  });

  it('runs nothing when scope narrows but ends up with zero seeds (QUAL-24)', () => {
    const { spawn, calls } = fakeSpawn([{ status: 0 }]);
    expect(runUnitByImpact({ all: false, seeds: [] }, spawn)).toBe(0);
    expect(calls).toHaveLength(0);
  });
});

describe('selectUnitTests: local mode (QUAL-24) never widens to the whole suite', () => {
  const local = (files, exists = () => true) => selectUnitTests({ files, exists, mode: 'local' });

  it('an empty diff selects no unit tests', () => {
    expect(local([])).toEqual({ all: false, seeds: [], reasons: ['empty diff: no unit tests'] });
  });

  it('an oracle file notes that CI runs everything and still seeds itself', () => {
    const scope = local([file(ORACLE_FILE)]);
    expect(scope.all).toBe(false);
    expect(scope.seeds).toEqual([ORACLE_FILE]);
    expect(scope.reasons[0]).toBe(`CI runs the full suite: CI oracle changed: ${ORACLE_FILE}`);
  });

  it('an e2e project.json change selects the e2e-projects guard that reads it with fs/git', () => {
    const scope = local([file('e2e/home/project.json')]);
    expect(scope.seeds).toContain('scripts/e2e-projects.test.mjs');
  });

  it('an unpaired deletion contributes nothing and does not widen', () => {
    const scope = local([file('tmp-area/gone.js', 'D'), file('tmp-area/kept.js')], (p) => p !== 'tmp-area/gone.js');
    expect(scope.all).toBe(false);
    expect(scope.seeds).toEqual(['tmp-area/kept.js']);
    expect(scope.reasons[0]).toMatch(/^CI runs the full suite: unpaired deletion/);
  });

  it('a deletion alone leaves no seeds', () => {
    const scope = local([file('tmp-area/gone.js', 'D')], () => false);
    expect(scope.all).toBe(false);
    expect(scope.seeds).toEqual([]);
    expect(scope.reasons.at(-1)).toBe('no unit test reaches this diff');
  });

  it('ci mode is unchanged for the same oracle input', () => {
    expect(selectUnitTests({ files: [file(ORACLE_FILE)], exists: () => true }).all).toBe(true);
    expect(selectUnitTests({ files: [], exists: () => true }).all).toBe(true);
  });
});

// ARCH-136: the outputs ci.yml's scope job sizes `units` and `units-browser` with. Anything short of a
// clean narrowed scope (no scope, all, garbled) is the whole suite.
describe('ciUnitOutputs', () => {
  const FULL = { unit_shards: '[1,2,3,4]', unit_browser_shards: '[1,2]', unit_seeds: '' };
  it('no scope (no base, a failed selection) runs the whole suite', () => {
    expect(ciUnitOutputs(null)).toEqual(FULL);
  });
  it('all runs the whole suite', () => {
    expect(ciUnitOutputs({ all: true, seeds: ['a.js'] })).toEqual(FULL);
  });
  it('a scope without a boolean all runs the whole suite', () => {
    expect(ciUnitOutputs({ seeds: [] })).toEqual(FULL);
  });
  it('seeds keep the shards and pass the seeds', () => {
    expect(ciUnitOutputs({ all: false, seeds: ['src/a.js', 'src/b.test.js'] })).toEqual({ unit_shards: '[1,2,3,4]', unit_browser_shards: '[1,2]', unit_seeds: 'src/a.js src/b.test.js' });
  });
  it('no seeds skips both unit jobs', () => {
    expect(ciUnitOutputs({ all: false, seeds: [] })).toEqual({ unit_shards: '[]', unit_browser_shards: '[]', unit_seeds: '' });
  });
  it('a seed with whitespace (the outputs are space-separated) runs the whole suite instead', () => {
    expect(ciUnitOutputs({ all: false, seeds: ['src/a b.js'] })).toEqual(FULL);
  });
  it('bracketed route folders pass through (ci.yml turns globbing off with set -f)', () => {
    expect(ciUnitOutputs({ all: false, seeds: ['src/pages/[locale]/index.astro'] }).unit_seeds).toBe('src/pages/[locale]/index.astro');
  });
});
