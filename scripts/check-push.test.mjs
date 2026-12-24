import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { runStageWith, touchesAstro, canChangeBrowserTestCount, fileCannotReachDist, reachesDist, planSteps, stageSteps, localScope, portOwnerVerdict, ALWAYS_GUARD_STEPS, DIST_GUARD_STEPS, DOCS_ONLY_STEPS, distGuardScripts, STEP_RUNNERS, guardCommand, guardLane, orderStage, spawnGroup, killGroup } from './check-push.mjs';
import { deriveScope, wide, finishScope } from './affected-scope.mjs';
import { narrowTestOnlyChange } from './test-only-scope.mjs';
import { classify } from './change-scope.mjs';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveGuardCommand } from './run-guards.mjs';
import { GUARD_STEPS } from './check-fast.mjs';

/* scripts/check-push.mjs (ARCH-29) computes the CI oracle's scope once (base:
   the merge-base of origin/main and HEAD; files: the working tree against
   that base, uncommitted and untracked included) and turns it into an
   ordered list of steps. The two pure pieces pinned here:

     - fileCannotReachDist()/reachesDist(): does this diff touch anything
       `npm run build` can see? An explicit allowlist of what CANNOT, checked
       against the real build chain (this file's own header comment carries
       the evidence per entry) - anything unrecognized defaults to "reaches
       dist" (build runs), the safe direction.

     - planSteps(): given the combined scope (affected-scope.mjs's own
       fields plus docsOnly and reachesDist), which steps run and in what
       order, stopping early for a docs-only diff.

   The scope objects below are built the same way affected-scope.test.mjs
   in this folder pins deriveScope() itself: synthetic `files`/`affected`/`roots`
   inputs, no real git or nx call - see that file for the ROOTS fixture this
   one borrows a subset of. */

const ROOTS = new Map([
  ['site', 'src'],
  ['shell', 'src/shell'],
  ['editor', 'src/editor'],
  ['editor-ui', 'src/editor-ui'],
  ['lib', 'src/lib'],
  ['tool-sign', 'src/tools/sign'],
  ['tool-merge', 'src/tools/merge'],
  ['site-e2e', 'e2e'],
  ['fonts', 'e2e/sign'],
  ['export-guards', 'e2e/export'],
  ['cross-tool-tests', 'src/test/cross-tool'],
  ['site-test', 'src/test'],
  ['tooling', 'scripts'],
]);

describe('fileCannotReachDist / reachesDist', () => {
  it.each([
    'docs/a.md',
    'docs/seo-competitive-findings.md',
    'README.md',
    'CLAUDE.md',
    'LICENSE',
    '.claude/rules/tests.md',
  ])('%s cannot reach dist (docs-only, reused from change-scope.mjs)', (file) => {
    expect(fileCannotReachDist(file)).toBe(true);
  });

  // change-scope.mjs deliberately excludes this one from docs-only: `npm run
  // build`'s first step (generate-font-manifest.mjs --check) reads and
  // validates it, so a change here must build.
  it('THIRD_PARTY_LICENSES.md DOES reach dist - the build itself reads it', () => {
    expect(fileCannotReachDist('THIRD_PARTY_LICENSES.md')).toBe(false);
  });

  it('.github/** cannot reach dist', () => {
    expect(fileCannotReachDist('.github/workflows/ci.yml')).toBe(true);
  });

  it.each(['src/tools/sign/PdfSignTool.test.tsx', 'src/lib/text/format.test.js', 'scripts/affected-scope.test.mjs'])(
    '%s (a *.test.* file) cannot reach dist',
    (file) => {
      expect(fileCannotReachDist(file)).toBe(true);
    },
  );

  it('src/test/** cannot reach dist', () => {
    expect(fileCannotReachDist('src/test/cross-tool/textCoverage.test.js')).toBe(true);
  });

  it('e2e/** and a tool\'s own e2e/ specs cannot reach dist', () => {
    expect(fileCannotReachDist('e2e/home/handoff.spec.js')).toBe(true);
    expect(fileCannotReachDist('src/tools/sign/e2e/sign-editor.spec.js')).toBe(true);
  });

  it('scripts/** cannot reach dist, except the handful npm run build actually invokes', () => {
    expect(fileCannotReachDist('scripts/check-push.mjs')).toBe(true);
    expect(fileCannotReachDist('scripts/affected-scope.mjs')).toBe(true);
    expect(fileCannotReachDist('scripts/generate-font-manifest.mjs')).toBe(false);
    expect(fileCannotReachDist('scripts/generate-language-acceptance.mjs')).toBe(false);
    expect(fileCannotReachDist('scripts/generate-precache-manifest.mjs')).toBe(false);
    expect(fileCannotReachDist('scripts/buildId.mjs')).toBe(false);
    expect(fileCannotReachDist('scripts/minifyServiceWorker.mjs')).toBe(false);
    expect(fileCannotReachDist('scripts/precacheClosure.mjs')).toBe(false);
    expect(fileCannotReachDist('scripts/noSignals.js')).toBe(false); // PDK-37: astro.config.mjs builds it into ui.js
    expect(reachesDist(['scripts/precacheClosure.mjs'])).toBe(true);
  });

  // QUAL-36: a script a dist guard runs is a dist input, derived from package.json.
  it.each([
    'scripts/verify-seo.js',
    'scripts/verify-csp.js',
    'scripts/check-page-weight.js',
    'scripts/check-precache-budget.mjs',
    'scripts/check-trailing-slash-redirects.js',
    'scripts/check-lazy-modules.js',
    'scripts/check-class-resolution.js',
    'scripts/check-color-literals.mjs',
    'scripts/check-editor-global-css.js',
    'scripts/check-dead-utilities.js',
    'scripts/check-css-duplication.js',
    'scripts/check-built-html-comments.js',
    'scripts/check-animation-shorthand.js',
  ])('%s is run by a dist guard, so it reaches dist', (file) => {
    expect(reachesDist([file])).toBe(true);
  });

  it('a new dist guard script and its relative import count with no list edited', () => {
    const pkg = JSON.stringify({ scripts: { 'test:new': 'node scripts/new-guard.mjs --flag', build: 'node scripts/a.mjs' } });
    const files = { 'scripts/new-guard.mjs': "import { x } from './helper.mjs';", 'scripts/helper.mjs': 'export const x = 1;' };
    const scripts = distGuardScripts(pkg, (rel) => files[rel] ?? null, ['test:new']);
    expect(reachesDist(['scripts/new-guard.mjs'], scripts)).toBe(true);
    expect(reachesDist(['scripts/helper.mjs'], scripts)).toBe(true);
    expect(reachesDist(['scripts/unrelated.mjs'], scripts)).toBe(false);
  });

  // QUAL-36: a JSON data file a dist guard reads is not a script, so it fails open.
  it.each(['scripts/ratchet-limits.json', 'scripts/css-module-class-allowlist.json', 'scripts/color-literal-allowlist.json'])(
    '%s is guard data, so it reaches dist',
    (file) => {
      expect(reachesDist([file])).toBe(true);
    },
  );

  it.each([...ALWAYS_GUARD_STEPS, ...DIST_GUARD_STEPS])('step %s has a runner (a listed step with none crashes check:push)', (step) => {
    expect(typeof STEP_RUNNERS[step]).toBe('function');
  });
  it.each(DIST_GUARD_STEPS)('dist guard step %s contributes a script to distGuardScripts (a bare `npm run x` would not be followed)', (step) => {
    const pkg = readFileSync(new URL('../package.json', import.meta.url), 'utf8');
    const read = (rel) => {
      try {
        return readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
      } catch {
        return null;
      }
    };
    expect(distGuardScripts(pkg, read, [step]).size).toBeGreaterThan(0);
  });

  it('a script no build step and no dist guard runs still cannot reach dist', () => {
    expect(reachesDist(['scripts/nx-affected-histogram.mjs'])).toBe(false);
  });

  it.each(['vercel.json', 'package.json', 'astro.config.mjs', 'middleware.ts', 'src/lib/text/format.js', 'public/fonts/Kalam-Regular.ttf'])(
    '%s reaches dist (not on the allowlist - the safe default)',
    (file) => {
      expect(fileCannotReachDist(file)).toBe(false);
    },
  );

  it('reachesDist is true when ANY file in the diff reaches dist, even mixed with docs', () => {
    expect(reachesDist(['docs/x.md', 'src/lib/text/format.js'])).toBe(true);
    expect(reachesDist(['docs/x.md', 'docs/x.md'])).toBe(false);
    expect(reachesDist([])).toBe(false); // empty diff: guards only (QUAL-24)
  });
});

describe('planSteps', () => {
  it('docs-only runs only what CI runs for a docs-only push, regardless of every other field', () => {
    const steps = planSteps({ docsOnly: true, everything: true, e2e_paths: '', fonts: true, export_guards: true, reachesDist: true });
    expect(steps).toEqual(DOCS_ONLY_STEPS);
  });

  it('an empty diff runs no build and no dist guards (QUAL-24)', () => {
    const files = [];
    const steps = planSteps({ ...wide([], 'no usable base'), docsOnly: classify(files).docs_only, reachesDist: reachesDist(files) });
    expect(steps).not.toContain('build');
    for (const g of DIST_GUARD_STEPS) expect(steps).not.toContain(g);
    expect(steps).toEqual(expect.arrayContaining(ALWAYS_GUARD_STEPS));
  });

  it('a diff reaching an .astro file also plans astro check (QUAL-31); one without does not', () => {
    const astro = ['src/layouts/BaseLayout.astro'];
    const ts = ['src/lib/telemetry/errorReport.ts'];
    const plan = (files) => planSteps({ ...wide([], 'x'), docsOnly: false, reachesDist: reachesDist(files), touchesAstro: touchesAstro(files) });
    expect(plan(astro)).toContain('astro-check');
    expect(plan(ts)).not.toContain('astro-check');
  });

  it('a diff that can change how many browser tests exist also plans browser-test-count; another does not', () => {
    const plan = (files) => {
      const scope = localScope(wide([], 'x'), files, false);
      return { gate: planSteps(scope), e2e: planSteps(scope, { mode: 'e2e' }) };
    };
    // A product module counts too: an it.each may read its table from one.
    const counts = ['src/shell/ConfirmDialog.browser.test.tsx', 'src/test/support/scanTool.browser.tsx', 'src/data/tools.js', 'vitest.config.js', 'package-lock.json', 'scripts/ratchet-limits.json'];
    const doesNot = ['src/lib/text/format.test.js', 'src/tools/merge/e2e/merge.spec.js', 'scripts/check-fast.mjs', 'e2e/home/home.spec.js', 'vercel.json', 'public/sw.js'];
    for (const file of counts) {
      expect(canChangeBrowserTestCount([file]), file).toBe(true);
      expect(plan(['docs/x.md', file]).gate, file).toContain('browser-test-count');
      expect(plan([file]).e2e, file).not.toContain('browser-test-count');
    }
    for (const file of doesNot) {
      expect(canChangeBrowserTestCount([file]), file).toBe(false);
      expect(plan([file]).gate, file).not.toContain('browser-test-count');
    }
  });

  it('browser-test-count runs beside the unit step, not after it', () => {
    const files = ['src/shell/ConfirmDialog.browser.test.tsx'];
    expect(stageSteps(planSteps(localScope(wide([], 'x'), files, false)))[0]).toEqual(expect.arrayContaining(['browser-test-count', 'unit']));
  });

  it('the ratchet guards run on every diff (ARCH-76)', () => {
    expect(ALWAYS_GUARD_STEPS).toEqual(expect.arrayContaining(['test:ratchet-raises', 'test:size-ratchet']));
  });

  it('a scripts-only diff (tooling, no build script touched): unit + typecheck, no build, no e2e', () => {
    const files = ['scripts/check-fast.mjs'];
    const scope = deriveScope({ files, affected: ['tooling'], roots: ROOTS });
    const steps = planSteps({ ...scope, docsOnly: classify(files).docs_only, reachesDist: reachesDist(files) });
    expect(steps).toEqual([...ALWAYS_GUARD_STEPS, 'unit', 'typecheck']);
  });

  it('a src/tools/sign/ source change: reaches dist and its own e2e/export-guards are selected', () => {
    const files = ['src/tools/sign/PdfSignTool.tsx'];
    const scope = deriveScope({ files, affected: ['tool-sign', 'export-guards'], roots: ROOTS, toolE2eExists: () => true });
    expect(scope.export_guards).toBe(true);
    expect(scope.fonts).toBe(false);
    const steps = planSteps({ ...scope, docsOnly: classify(files).docs_only, reachesDist: reachesDist(files) });
    expect(steps).toEqual([
      ...ALWAYS_GUARD_STEPS,
      'unit',
      'typecheck',
      'build',
      ...DIST_GUARD_STEPS,
    ]);
  });

  it('a sign *.test.* -only change (ARCH-31): unit tests only, no build, no Playwright', () => {
    const files = ['src/tools/sign/PdfSignTool.test.tsx'];
    // Nx is directory-scoped: the test file still affects tool-sign and,
    // through its coarse edge, export-guards. narrowTestOnlyChange drops both.
    const nx = deriveScope({ files, affected: ['tool-sign', 'export-guards'], roots: ROOTS, toolE2eExists: () => true });
    const scope = narrowTestOnlyChange({ ...nx, docsOnly: classify(files).docs_only, reachesDist: reachesDist(files) }, files);
    expect(planSteps(scope)).toEqual([...ALWAYS_GUARD_STEPS, 'unit', 'typecheck']);
  });

  it('a docs + src/lib mix: docs_only is false (not every file is docs) and the core project widens to everything', () => {
    const files = ['docs/x.md', 'src/lib/text/format.js'];
    expect(classify(files).docs_only).toBe(false);
    const scope = deriveScope({ files, affected: ['lib'], roots: ROOTS });
    expect(scope.everything).toBe(true);
    expect(scope.fonts).toBe(false); // ARCH-23: core-widening no longer force-runs the font guards
    expect(scope.export_guards).toBe(true); // wide() always runs the two cheap export guards
    const steps = planSteps({ ...scope, docsOnly: false, reachesDist: reachesDist(files) });
    expect(steps).toEqual([
      ...ALWAYS_GUARD_STEPS,
      'unit',
      'typecheck',
      'build',
      ...DIST_GUARD_STEPS,
    ]);
  });

  it('a vercel.json change: no e2e (QUAL-34), but it reaches dist, so the build and dist guards run', () => {
    const files = ['vercel.json'];
    const scope = deriveScope({ files, affected: [], roots: ROOTS });
    expect(scope.everything).toBe(false);
    expect(reachesDist(files)).toBe(true);
    const steps = planSteps({ ...scope, docsOnly: false, reachesDist: true });
    expect(steps).toEqual([
      ...ALWAYS_GUARD_STEPS,
      'unit',
      'typecheck',
      'build',
      ...DIST_GUARD_STEPS,
    ]);
    expect(planSteps({ ...scope, docsOnly: false, reachesDist: true }, { mode: 'e2e' })).not.toContain('e2e:product');
  });

  it('an e2e-spec-only change: build runs for Playwright, which runs only that spec', () => {
    const files = ['e2e/home/handoff.spec.js'];
    const nx = deriveScope({ files, affected: ['site-e2e'], roots: ROOTS, siteE2ePaths: ['e2e/home/'] });
    expect(reachesDist(files)).toBe(false);
    const scope = narrowTestOnlyChange({ ...nx, docsOnly: false, reachesDist: false }, files);
    expect(scope.e2e_paths).toBe('e2e/home/handoff.spec.js');
    const steps = planSteps(scope);
    expect(steps).toEqual([...ALWAYS_GUARD_STEPS, 'unit', 'typecheck']);
    expect(planSteps(scope, { mode: 'e2e' })).toEqual(['build', 'e2e:product']);
  });

  it('an unknown root file: unowned, everything runs, and it reaches dist', () => {
    const files = ['some-new-root-file.config.mjs'];
    const scope = deriveScope({ files, affected: [], roots: ROOTS });
    expect(scope.everything).toBe(true);
    expect(reachesDist(files)).toBe(true);
    const steps = planSteps({ ...scope, docsOnly: false, reachesDist: true });
    expect(steps).toEqual([
      ...ALWAYS_GUARD_STEPS,
      'unit',
      'typecheck',
      'build',
      ...DIST_GUARD_STEPS,
    ]);
  });
});

describe('portOwnerVerdict (ARCH-31)', () => {
  const root = '/w/arch-31';
  it('free, own, foreign, unknown', () => {
    expect(portOwnerVerdict({ ownerCwd: null, root })).toBe('free');
    expect(portOwnerVerdict({ ownerCwd: root, root })).toBe('own');
    expect(portOwnerVerdict({ ownerCwd: '/w/sng15-land', root })).toBe('foreign');
    expect(portOwnerVerdict({ ownerCwd: undefined, root })).toBe('unknown');
  });
});

describe('check:e2e mode and stages', () => {
  const wideScope = { docsOnly: false, everything: true, e2e_paths: '', fonts: true, export_guards: true, reachesDist: true };

  it('e2e mode is the build plus the selected Playwright projects, no guards, perf only on request', () => {
    expect(planSteps(wideScope, { mode: 'e2e' })).toEqual(['build', 'e2e:product', 'e2e:fonts', 'e2e:export-guards']);
    expect(planSteps(wideScope, { mode: 'e2e', perf: true })).toEqual(['build', 'e2e:product', 'e2e:perf', 'e2e:fonts', 'e2e:export-guards']);
  });

  it('e2e mode runs nothing when no Playwright project is selected, or for a docs-only diff', () => {
    expect(planSteps({ ...wideScope, everything: false, fonts: false, export_guards: false }, { mode: 'e2e' })).toEqual([]);
    expect(planSteps({ ...wideScope, docsOnly: true }, { mode: 'e2e' })).toEqual([]);
  });

  it('the gate never includes Playwright', () => {
    expect(planSteps(wideScope).some((id) => id.startsWith('e2e:'))).toBe(false);
  });

  it('astro-check runs alone, in a stage before the build (both write .astro/) (QUAL-31)', () => {
    const stages = stageSteps(planSteps({ ...wideScope, touchesAstro: true }));
    const checkAt = stages.findIndex((stage) => stage.includes('astro-check'));
    const buildAt = stages.findIndex((stage) => stage.includes('build'));
    expect(stages[checkAt]).toEqual(['astro-check']);
    expect(checkAt).toBeGreaterThan(stages.findIndex((stage) => stage.includes('typecheck')));
    expect(checkAt).toBeLessThan(buildAt);
  });

  it('missing .astro types: astro-sync runs alone before the build and typecheck (both write .astro/)', () => {
    const stages = stageSteps(planSteps(wideScope, { astroTypesExist: false }));
    expect(stages[0]).toEqual(['astro-sync']);
    expect(stages.findIndex((stage) => stage.includes('build'))).toBeGreaterThan(0);
    expect(stageSteps(planSteps(wideScope, { astroTypesExist: true }))[0]).not.toContain('astro-sync');
  });

  it('stages: independent steps together, dist guards after the build, each Playwright step alone', () => {
    const stages = stageSteps(planSteps(wideScope));
    expect(stages).toEqual([[...ALWAYS_GUARD_STEPS, 'unit', 'typecheck', 'build'], DIST_GUARD_STEPS]);
    expect(stageSteps(planSteps(wideScope, { mode: 'e2e' }))).toEqual([['build'], ['e2e:product'], ['e2e:fonts'], ['e2e:export-guards']]);
  });
});

/* runStageWith(): a failed step kills its still-running siblings, and each
   killed child still fires `close` (with a signal). The stage must resolve
   once the last child has closed, killed or not; before, a killed last child
   returned early, the promise never settled, and `check:push` exited 0 on a
   failed build. */
describe('runStageWith', () => {
  const fakeSpawn = () => {
    const children = new Map();
    const spawnStep = (id) => {
      const child = new EventEmitter();
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();
      child.kill = () => queueMicrotask(() => child.emit('close', null, 'SIGTERM'));
      children.set(id, child);
      return child;
    };
    return { children, spawnStep };
  };
  const quiet = () => {};
  const settled = (promise) => Promise.race([promise, new Promise((r) => setTimeout(() => r('unsettled'), 200))]);

  it('resolves failed when a step fails while a sibling is still running, and the killed sibling closes last', async () => {
    const { children, spawnStep } = fakeSpawn();
    const stage = runStageWith(['build', 'unit'], { spawnStep, limit: 4, log: quiet });
    children.get('build').emit('close', 1, null);
    const r = await settled(stage);
    expect(r).not.toBe('unsettled');
    expect(r.failed).toBe(true);
    expect(r.results.map((t) => [t.id, t.status])).toEqual([['build', 1]]);
  });

  it('resolves clean once every step passes', async () => {
    const { children, spawnStep } = fakeSpawn();
    const stage = runStageWith(['a', 'b'], { spawnStep, limit: 4, log: quiet });
    children.get('a').emit('close', 0, null);
    children.get('b').emit('close', 0, null);
    const r = await settled(stage);
    expect(r.failed).toBe(false);
    expect(r.results).toHaveLength(2);
  });

  it('starts queued steps as slots free up, and starts none after a failure', async () => {
    const { children, spawnStep } = fakeSpawn();
    const stage = runStageWith(['a', 'b', 'c'], { spawnStep, limit: 1, log: quiet });
    expect([...children.keys()]).toEqual(['a']);
    children.get('a').emit('close', 1, null);
    const r = await settled(stage);
    expect(r.failed).toBe(true);
    expect([...children.keys()]).toEqual(['a']);
  });
});

describe('guard lane', () => {
  const fake = () => {
    const children = new Map();
    const spawnStep = (id) => {
      const child = new EventEmitter();
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();
      child.kill = () => queueMicrotask(() => child.emit('close', null, 'SIGTERM'));
      children.set(id, child);
      return child;
    };
    return { children, spawnStep };
  };
  const laneOf = (id) => (id.startsWith('g') ? 'guard' : 'step');

  it('caps guards at the lane limit while a long step still starts beside them', async () => {
    const { children, spawnStep } = fake();
    const stage = runStageWith(['g1', 'g2', 'g3', 'unit', 'build'], { spawnStep, limit: 8, log: () => {}, laneOf, laneLimits: { guard: 2 } });
    expect([...children.keys()]).toEqual(['g1', 'g2', 'unit', 'build']);
    children.get('g1').emit('close', 0, null);
    expect([...children.keys()]).toEqual(['g1', 'g2', 'unit', 'build', 'g3']);
    for (const id of ['g2', 'g3', 'unit', 'build']) children.get(id).emit('close', 0, null);
    const r = await stage;
    expect(r.failed).toBe(false);
    expect(r.results).toHaveLength(5);
  });

  it('a failed guard is named, reports its exit code and stops the rest', async () => {
    const { children, spawnStep } = fake();
    const logs = [];
    const stage = runStageWith(['g1', 'g2', 'g3'], { spawnStep, limit: 8, log: (m) => logs.push(m), laneOf, laneLimits: { guard: 2 } });
    children.get('g1').stdout.emit('data', 'boom');
    children.get('g1').emit('close', 3, null);
    const r = await stage;
    expect(r.failed).toBe(true);
    expect([...children.keys()]).toEqual(['g1', 'g2']);
    expect(logs.join('\n')).toMatch(/g1: .*\(exit 3\)[\s\S]*--- g1 output ---\nboom/);
  });

  it('a guard that shares the limits file takes the one-at-a-time lane', () => {
    const isGuard = (id) => id !== 'unit';
    expect(['unit', 'test:any-ratchet', 'test:licenses'].map((id) => guardLane(id, isGuard))).toEqual(['step', 'ratchet', 'guard']);
  });

  it('orderStage starts long steps first, then the longest guard, then guards in plan order', () => {
    const isGuard = (id) => id.startsWith('t') || id === 'test:spec-file-reads';
    expect(orderStage(['t1', 't2', 'test:spec-file-reads', 'unit', 'build'], isGuard)).toEqual(['unit', 'build', 'test:spec-file-reads', 't1', 't2']);
  });

  it('guardCommand resolves the package.json command without npm, and null when npm is needed', () => {
    const scripts = { a: 'node a.mjs', b: 'node b.mjs', prea: 'x', c: 'echo $npm_package_name' };
    expect(guardCommand('b', scripts)).toBe('node b.mjs');
    expect(guardCommand('a', scripts)).toBeNull();
    expect(guardCommand('c', scripts)).toBeNull();
    expect(guardCommand('missing', scripts)).toBeNull();
    expect(guardCommand('check-class-resolution', scripts)).toBe('node scripts/check-class-resolution.js');
  });
});

describe('check:push and CI share the test-only scope (QUAL-35)', () => {
  const files = ['src/tools/merge/merge.test.js', 'src/tools/merge/e2e/merge-grid.spec.js'];
  const nx = () => deriveScope({ files: ['src/lib/x.js'], affected: ['lib'], roots: ROOTS });

  it('CI narrows to the changed spec and check:push keeps exactly that verdict', () => {
    const ci = finishScope(nx(), files);
    expect(ci).toMatchObject({ everything: false, e2e_paths: 'src/tools/merge/e2e/merge-grid.spec.js', fonts: false, export_guards: false });
    const local = localScope(ci, files, false);
    for (const key of ['everything', 'e2e_paths', 'fonts', 'export_guards']) expect(local[key]).toBe(ci[key]);
  });

  it('check:push never applies the narrowing itself', () => {
    expect(readFileSync(new URL('./check-push.mjs', import.meta.url), 'utf8')).not.toMatch(/narrowTestOnlyChange/);
  });

  it('resolveScope, which CI and check:push both call, ends with finishScope', () => {
    expect(readFileSync(new URL('./affected-scope.mjs', import.meta.url), 'utf8')).toMatch(/return finishScope\(deriveScope\(/);
  });
});

/* Process groups: a guard is `sh -c "a && b"`, so killing only the sh left b running.
   A child's stdio pipes stay open while any grandchild lives, so `close` firing
   is itself the proof that the whole group is gone. */
describe('stage children run in their own process group', () => {
  const here = (f) => fileURLToPath(new URL(f, import.meta.url));
  const withDir = async (body) => {
    const dir = mkdtempSync(join(tmpdir(), 'check-push-'));
    try {
      await body(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  // The second process of the compound command writes `marker` after 2s unless it is killed.
  const lateWriter = (marker) => `node -e "console.log('ready');setTimeout(()=>require('fs').writeFileSync(process.argv[1],'x'),2000)" ${marker} && true`;
  const closed = (child) => new Promise((resolve) => child.on('close', (code, signal) => resolve({ code, signal })));

  it('a failed stage kills the second process of a compound guard command', async () => {
    await withDir(async (dir) => {
      const marker = join(dir, 'marker');
      const spawnStep = (id) => (id === 'slow'
        ? spawnGroup(lateWriter(marker), { shell: true, stdio: ['ignore', 'pipe', 'pipe'] })
        : spawnGroup('node', ['-e', "setTimeout(()=>process.exit(1),300)"], { stdio: ['ignore', 'pipe', 'pipe'] }));
      const r = await runStageWith(['slow', 'bad'], { spawnStep, limit: 4, log: () => {} });
      expect(r.failed).toBe(true);
      expect(existsSync(marker)).toBe(false);
    });
  });

  it('SIGTERM to check:push kills the running groups and exits 143', async () => {
    await withDir(async (dir) => {
      const marker = join(dir, 'marker');
      const script = join(dir, 'parent.mjs');
      writeFileSync(script, `import { spawnGroup, installStopHandlers } from ${JSON.stringify(here('./check-push.mjs'))};
installStopHandlers();
spawnGroup(${JSON.stringify(lateWriter(marker))}, { shell: true, stdio: ['ignore', 'inherit', 'inherit'] });
`);
      // oxlint-disable-next-line landmines/no-cold-start-in-test -- SIGTERM to a process group and exit 143 are the behaviour
      const parent = spawn('node', [script], { stdio: ['ignore', 'pipe', 'inherit'] });
      const done = closed(parent);
      await new Promise((ready) => parent.stdout.on('data', (d) => String(d).includes('ready') && ready()));
      parent.kill('SIGTERM');
      const { code } = await done;
      expect(code).toBe(143);
      expect(existsSync(marker)).toBe(false);
    });
  });

  it('killGroup falls back to child.kill() for a child without a pid', () => {
    let killed = false;
    killGroup({ kill: () => (killed = true) });
    expect(killed).toBe(true);
  });
});

describe('every guard check:fast and check:push run resolves against package.json', () => {
  const { scripts } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const scriptless = GUARD_STEPS.filter((name) => scripts[name] === undefined);
  it('the only listed guards with no package.json script are the two that run as files', () => {
    expect(scriptless).toEqual(['check-orphaned-selectors', 'check-class-resolution']);
  });
  it.each(scriptless)('check:fast guard %s', (name) => {
    expect(['check-orphaned-selectors', 'check-class-resolution']).toContain(name);
  });
  it.each(GUARD_STEPS.filter((name) => scripts[name] !== undefined))('check:fast guard %s', (name) => {
    expect(() => resolveGuardCommand(name, scripts)).not.toThrow();
  });
  it.each(ALWAYS_GUARD_STEPS)('check:push guard %s', (name) => {
    expect(guardCommand(name, scripts)).not.toBeNull();
  });
});
