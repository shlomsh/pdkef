#!/usr/bin/env node
// ARCH-29: one local pre-push command that runs exactly what CI would run for
// the current diff, instead of the whole ci.yml chain (48s alone, 104s under
// worktree contention, before build and e2e - see ARCH-27's
// Result). The oracle is the same one CI uses: scripts/affected-scope.mjs
// (which itself reuses scripts/change-scope.mjs). This file adds exactly one
// question neither of those answers - "does this diff touch anything that
// reaches dist/?" - and turns the combined answer into an ordered list of
// steps, stopping at the first failure.
//
// Scope is computed ONCE, against the merge-base of origin/main and HEAD,
// over the working tree (uncommitted + untracked files included, since an
// agent may run this before committing) - see resolveBase()/changedFiles()
// in change-scope.mjs, which affected-scope.mjs's resolveScope() already
// calls this same way. Every step below either calls a function exported
// from affected-scope.mjs (Nx-decided e2e, font and export scope) or
// scripts/unit-scope.mjs (ARCH-28: unit tests, by Vitest's own module graph,
// against that one already-resolved base) against a once-computed scope
// object, or runs the exact npm script ci.yml's `checks`/`build` jobs run -
// never a second narrowing decision.
//
// Local runs never widen (QUAL-24): units are `vitest related` over the diff,
// typecheck is tsc (after `astro sync` when types are missing) plus `astro
// check` when the diff reaches an .astro file (QUAL-31), and an empty diff
// runs the guards only. CI carries the full suite.
//
// Usage: npm run check:push          guards + unit + typecheck + build + dist
//                                     guards, concurrently where independent;
//                                     no Playwright
//        npm run check:e2e [-- --perf]  the build and the Playwright projects
//                                     the diff selects, chromium only; perf
//                                     (wall-clock budgets) only with --perf

import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { delimiter, dirname, join, resolve as resolvePath } from 'node:path';
import { RATCHET_FILE_GUARDS, resolveGuardCommand } from './run-guards.mjs';
import { resolveBase, changedFiles, classify, isDocsOnly } from './change-scope.mjs';
import { resolveScope, runE2eProduct, runE2ePerf, runFonts, runExportGuards } from './affected-scope.mjs';
import { resolveUnitScope, runUnitByImpact } from './unit-scope.mjs';
import { typecheckSteps, runTypecheck } from './check-fast.mjs';
import { main as checkBrowserTestCount } from './check-browser-test-count.mjs';
import { recordGate, treeOf } from './pushGate.mjs';
import { scriptClosure } from './script-closure.mjs';

const ROOT = resolvePath(dirname(fileURLToPath(import.meta.url)), '..');

// ---------------------------------------------------------------------------
// Does this diff touch anything that can reach dist/?
//
// This is deliberately an allowlist of what CANNOT reach dist/, not the
// other way around: an unrecognized path defaults to "reaches dist" (build
// runs), which is the safe direction per ARCH-29's own instructions - narrow
// only what's been verified against the real build. Every entry here was
// checked against `npm run build`'s actual command chain
// (scripts/generate-font-manifest.mjs --check, scripts/generate-language-
// acceptance.mjs --check, `astro build`, scripts/generate-precache-
// manifest.mjs) and astro.config.mjs, not inferred:
//
//   - isDocsOnly() (change-scope.mjs) covers docs/**, the exact
//     top-level docs files (README.md, CLAUDE.md,
//     LICENSE), .claude/** and .impeccable/** - the same set CI's own
//     `build` job already skips on (`scope` job's docs_only output), so this
//     is reused evidence, not a new claim. THIRD_PARTY_LICENSES.md is
//     deliberately NOT docs-only (change-scope.mjs's own comment) because
//     `generate-font-manifest.mjs --check`, which `npm run build` runs as
//     its first step, reads and validates it - a change there must build.
//   - .github/** - workflow YAML; nothing in the build reads it.
//   - *.test.* files anywhere - Vitest specs; no production module imports a
//     `.test.` file (that would itself be a module-boundaries violation).
//   - src/test/** - the shared test-support/guard-test folder; never
//     imported by src/pages, src/content or any island.
//   - e2e/** and src/tools/*/e2e/** - Playwright specs; not under
//     src/pages, not a content collection, not imported by any bundled
//     module. Confirmed by grepping astro.config.mjs and every src/
//     import: nothing reaches into an e2e/ directory.
//   - scripts/** EXCEPT the handful `npm run build` actually invokes:
//     scripts/generate-font-manifest.mjs, scripts/generate-language-
//     acceptance.mjs and scripts/generate-precache-manifest.mjs (the three
//     named directly in package.json's "build" script) plus
//     scripts/buildId.mjs (imported by generate-precache-manifest.mjs and
//     read for every build to compute the service worker's cache id) - see
//     BUILD_INVOKED_SCRIPTS. Every other file under scripts/ (check-*.mjs,
//     generate:* scripts not on that list, spike/, fixtures/) runs only from
//     package.json's test:*/generate:*/check:* scripts or CI's own steps,
//     never from `npm run build` itself. QUAL-36: except the scripts a dist guard
//     runs (distGuardScripts, derived from package.json), which read dist/.
//
// Anything else - src/**, public/**, astro.config.mjs, package.json,
// vercel.json, tsconfig.json, middleware.ts, a brand-new root file this list
// has never seen - reaches dist by the default "unsure means build" rule.
const BUILD_INVOKED_SCRIPTS = new Set([
  'scripts/generate-font-manifest.mjs',
  'scripts/generate-language-acceptance.mjs',
  'scripts/generate-precache-manifest.mjs',
  'scripts/buildId.mjs',
  'scripts/cspHashOrder.mjs',
  'scripts/minifyServiceWorker.mjs',
  'scripts/noSignals.js', // astro.config.mjs builds it into ui.js (PDK-37)
  'scripts/precacheClosure.mjs',
  'scripts/stableNames.mjs', // astro.config.mjs imports it (MEM-25)
]);

// QUAL-36: the scripts the dist guards run (and what they import), derived from package.json's
// scripts for DIST_GUARD_STEPS, so a new guard needs no list edit. They read dist/, so editing
// one must build and run the guards. Pure: package.json text and a readFile are injected.
export function distGuardScripts(packageJsonText, readFile, steps = DIST_GUARD_STEPS) {
  let scripts;
  try {
    scripts = JSON.parse(packageJsonText)?.scripts ?? {};
  } catch {
    return new Set();
  }
  return scriptClosure(steps.map((step) => scripts[step] ?? '').join(' && '), readFile);
}

let realDistGuards = null;
function realDistGuardScripts() {
  realDistGuards ??= distGuardScripts(readFileSync(join(ROOT, 'package.json'), 'utf8'), (rel) => {
    try {
      return readFileSync(join(ROOT, rel), 'utf8');
    } catch {
      return null;
    }
  });
  return realDistGuards;
}

export function fileCannotReachDist(file, guardScripts = realDistGuardScripts()) {
  if (isDocsOnly(file)) return true;
  if (file.startsWith('.github/')) return true;
  if (/\.test\.[^/]+$/.test(file)) return true;
  if (file.startsWith('src/test/')) return true;
  if (file.startsWith('e2e/')) return true;
  if (/^src\/tools\/[^/]+\/e2e\//.test(file)) return true;
  // QUAL-36: a dist guard's JSON data (ratchet limits, allowlists) is read, not run, so fail open.
  if (file.startsWith('scripts/') && file.endsWith('.json')) return false;
  if (file.startsWith('scripts/')) return !BUILD_INVOKED_SCRIPTS.has(file) && !guardScripts.has(file);
  return false;
}

// An empty diff (no changed files, or no resolvable base) touches nothing, so
// it runs the guards only: no build, no dist guards (QUAL-24).
export function reachesDist(files, guardScripts) {
  if (files.length === 0) return false;
  return files.some((file) => !fileCannotReachDist(file, guardScripts));
}

// QUAL-35: resolveScope already applied the test-only narrowing (finishScope),
// so check:push only adds its local facts and must not narrow a second time.
export function localScope(nxScope, files, docsOnly) {
  return { ...nxScope, docsOnly, reachesDist: reachesDist(files), touchesAstro: touchesAstro(files), browserTestCount: canChangeBrowserTestCount(files) };
}

// ARCH-31: Playwright reuses whatever listens on its port (4173, or
// PLAYWRIGHT_PORT) locally, and the port
// is machine-wide, so another worktree's preview means testing that
// worktree's build. `ownerCwd` is the listening process's working directory
// (null when the port is free, undefined when it could not be read).
export function portOwnerVerdict({ ownerCwd, root }) {
  if (ownerCwd === null) return 'free';
  if (ownerCwd === undefined) return 'unknown';
  return ownerCwd === root ? 'own' : 'foreign';
}

// ---------------------------------------------------------------------------
// The always-on cheap source guards: everything ci.yml's `checks` job runs
// besides the unit suite and typecheck (those two are scope-narrowed and
// docs_only-gated separately - see planSteps below), in the same order.
export const ALWAYS_GUARD_STEPS = [
  'check:guidance',
  'check:never-say',
  'check-orphaned-selectors',
  'test:editor-dependency-directions',
  'test:module-boundaries',
  'test:import-aliases',
  'test:function-imports',
  'test:ratchet-raises',
  'test:size-ratchet',
  'test:hook-ratchet',
  'test:any-ratchet',
  'test:ts-nocheck-ratchet',
  'test:raw-tap-ratchet',
  'lint:landmines',
  'test:floating-promises',
  'test:reveal-observers',
  'test:fetch-sites',
  'test:patch-pins',
  'test:tool-shape',
  'test:js-typed',
  'test:unused-exports',
  'test:untested-modules',
  'test:island-boundary',
  'test:gesture-golden-rule',
  'test:swallowed-errors',
  'test:navigating-away',
  'test:detection-purity',
  'check-class-resolution',
  'test:fonts',
  'test:licenses',
  'test:dependency-governance',
  'check:unit-shards',
  'test:spec-file-reads',
];

// QUAL-31: tsc does not read the scripts inside .astro files; CI's typecheck
// (`astro check`) does. A diff reaching an .astro file plans that step too.
export function touchesAstro(files) {
  return files.some((file) => file.endsWith('.astro'));
}

// CI refuses more browser tests than scripts/ratchet-limits.json records, and `unit` runs only the ones the
// diff reaches, so it cannot see the total. Any src/ file counts, not only a *.browser.test.* one: an
// it.each may read its table from a product module. Not another test or spec: nothing imports one.
// It runs beside `unit`; measured with a build in the plan, it added nothing to the total.
const BROWSER_TEST_COUNT_FILES = new Set(['vitest.config.js', 'package.json', 'package-lock.json', 'scripts/ratchet-limits.json', 'scripts/check-browser-test-count.mjs']);
export function canChangeBrowserTestCount(files) {
  const otherTest = (file) => /\.(test|spec)\.[^/]+$/.test(file) && !/\.browser\.test\.[^/]+$/.test(file);
  return files.some((file) => (file.startsWith('src/') && !otherTest(file)) || BROWSER_TEST_COUNT_FILES.has(file));
}

// The dist guards ci.yml's `build` job runs after `astro build`, in order.
export const DIST_GUARD_STEPS = ['test:csp', 'test:seo', 'test:redirects', 'test:css', 'test:weight', 'test:request-count', 'test:lazy-modules', 'test:precache-budget', 'test:stable-names'];

// ---------------------------------------------------------------------------
// The pure step-plan builder: given the one computed scope, decide the
// ordered list of steps to run, stopping early for a docs-only diff. `scope`
// carries both affected-scope.mjs's own fields (everything,
// e2e_paths, fonts, export_guards) and the two this file adds (docsOnly,
// reachesDist) - see scripts/check-push.test.mjs for the scenarios this
// covers.
// A docs-only diff runs what ci.yml's `scope` job runs for one, nothing more.
export const DOCS_ONLY_STEPS = ['check:guidance'];

// Two modes. 'gate' (the default, `check:push`) is everything but Playwright:
// guards, unit, typecheck, build and the dist guards. 'e2e' (`check:e2e`) is
// the build Playwright needs plus the scoped Playwright projects, nothing
// else. CI runs the full Playwright suite either way; locally it is opt-in so
// a pre-push gate stays short enough for any agent. `perf` is opt-in too: it
// runs alone on one worker and asserts wall-clock budgets.
export function planSteps({ docsOnly, everything, e2e_paths, fonts, export_guards, reachesDist: build, touchesAstro: astro, browserTestCount }, { mode = 'gate', perf = false, astroTypesExist = true } = {}) {
  if (docsOnly) return mode === 'gate' ? [...DOCS_ONLY_STEPS] : [];
  const e2eProductSelected = Boolean(everything) || Boolean(e2e_paths && e2e_paths.trim());
  const e2eSelected = e2eProductSelected || Boolean(fonts) || Boolean(export_guards);

  if (mode === 'e2e') {
    if (!e2eSelected) return [];
    const steps = ['build'];
    if (e2eProductSelected) steps.push('e2e:product');
    if (e2eProductSelected && perf) steps.push('e2e:perf');
    if (fonts) steps.push('e2e:fonts');
    if (export_guards) steps.push('e2e:export-guards');
    return steps;
  }

  const steps = [...ALWAYS_GUARD_STEPS, 'unit', 'typecheck'];
  if (!astroTypesExist) steps.unshift('astro-sync');
  if (browserTestCount) steps.push('browser-test-count');
  if (astro) steps.push('astro-check');
  if (build) steps.push('build', ...DIST_GUARD_STEPS);
  return steps;
}

// Which stages run together. Everything in a stage is independent of the rest
// of it: guards, unit, typecheck and build all read the tree and write nothing
// the others read; the dist guards need the build; Playwright steps share one
// preview port and one dist/, so they run one after another. `astro check` and
// `astro build` both sync and write .astro/, so when planned, astro-check runs
// alone after that stage and the build moves to its own stage after it.
// A fresh worktree has no .astro/ types, so `astro sync` is its own first stage
// (it writes .astro/ too), then everything else runs as usual.
export function stageSteps(steps) {
  const dist = new Set(DIST_GUARD_STEPS);
  const solo = steps.includes('astro-check');
  const stages = [
    steps.filter((id) => id === 'astro-sync'),
    steps.filter((id) => id !== 'astro-sync' && !dist.has(id) && !id.startsWith('e2e:') && id !== 'astro-check' && !(solo && id === 'build')),
    steps.filter((id) => id === 'astro-check'),
    steps.filter((id) => solo && id === 'build'),
    steps.filter((id) => dist.has(id)),
    ...steps.filter((id) => id.startsWith('e2e:')).map((id) => [id]),
  ];
  return stages.filter((stage) => stage.length > 0);
}

// ---------------------------------------------------------------------------
// Everything below this line is I/O: git/npm/npx subprocesses, console
// output. Not unit tested, by design - reachesDist() and planSteps() above
// are the pure logic scripts/check-push.test.mjs pins, as is runStageWith()'s
// close handling (fake children).

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
}

function isTreeDirty() {
  try {
    return git(['status', '--porcelain']).length > 0;
  } catch {
    return false;
  }
}

function runNpm(script) {
  return spawnSync('npm', ['run', script], { stdio: 'inherit', cwd: ROOT }).status ?? 1;
}

export const STEP_RUNNERS = {
  'check-orphaned-selectors': () => spawnSync('node', ['scripts/check-orphaned-selectors.mjs'], { stdio: 'inherit', cwd: ROOT }).status ?? 1,
  'check-class-resolution': () => spawnSync('node', ['scripts/check-class-resolution.js'], { stdio: 'inherit', cwd: ROOT }).status ?? 1,
  'astro-sync': () => runTypecheck('astro-sync'),
  'astro-check': () => runNpm('typecheck'),
  build: () => runNpm('build'),
};
// Every listed guard is an npm script of the same name, so a new one in either list needs no row here.
for (const script of [...ALWAYS_GUARD_STEPS, ...DIST_GUARD_STEPS]) {
  if (!(script in STEP_RUNNERS)) STEP_RUNNERS[script] = () => runNpm(script);
}

function printScope({ base, dirty, scope, unitScope }) {
  const lines = [
    `check:push scope (base ${base ? base.slice(0, 7) : '(none)'})${dirty ? ' - working tree has uncommitted/untracked changes; scope includes them' : ''}:`,
    `  docs_only:      ${scope.docsOnly}`,
    `  everything:     ${scope.everything}  (${scope.reason})  [e2e, font and export scope, Nx-decided]`,
    // ARCH-28: unit selection is a separate mechanism (scripts/unit-scope.mjs,
    // Vitest's own module graph) from the Nx-decided everything/e2e_paths
    // above - a core-project (`everything: true`) verdict no longer implies
    // the unit step runs everything too.
    `  unit:           ${unitScope.seeds.length === 0 ? '(none)' : `${unitScope.seeds.length} seed(s): ${unitScope.seeds.join(' ')}`}`,
    `  unit_reason:    ${unitScope.reasons.join('; ')}`,
    `  e2e_paths:      ${scope.e2e_paths || (scope.everything ? '(full suite)' : '(none)')}`,
    `  fonts:          ${scope.fonts}`,
    `  export_guards:  ${scope.export_guards}`,
    `  build:          ${scope.reachesDist}  (reaches dist/? - see fileCannotReachDist's allowlist in this script)`,
  ];
  if (!scope.docsOnly) {
    lines.push(
      "  note: CI's own build job is ungated (it runs on any non-docs push); check:push narrows it",
      '        further with the reaches-dist rule above, so it is intentionally narrower than CI there.',
    );
  }
  console.error(lines.join('\n'));
}

// The port Playwright will use: playwright.config.js reads PLAYWRIGHT_PORT
// the same way, so the guard checks the port the run will actually reuse.
const PREVIEW_PORT = Number(process.env.PLAYWRIGHT_PORT || 4173);

function previewOwnerCwd() {
  const r = spawnSync('lsof', ['-ti', `tcp:${PREVIEW_PORT}`, '-sTCP:LISTEN'], { encoding: 'utf8' });
  const pid = r.status === 0 ? r.stdout.trim().split('\n')[0] : '';
  if (!pid) return null;
  const cwd = spawnSync('lsof', ['-a', '-p', pid, '-d', 'cwd', '-Fn'], { encoding: 'utf8' });
  const line = (cwd.stdout || '').split('\n').find((l) => l.startsWith('n'));
  if (!line) return undefined;
  try {
    return realpathSync(line.slice(1));
  } catch {
    return undefined;
  }
}

// One step, run synchronously with inherited stdio. The parent spawns this
// script once per step (`--step <id>`) so a stage can run steps concurrently
// without any runner needing an async twin.
function runStep(id, { files, scope, unitScope, typecheck }) {
  if (id === 'unit') return runUnitByImpact(unitScope);
  if (id === 'browser-test-count') return checkBrowserTestCount(['--collect', ...files]);
  if (id === 'typecheck') return typecheck.filter((tool) => tool !== 'astro-sync').reduce((status, tool) => status || runTypecheck(tool), 0);
  // Locally Playwright runs chromium only; webkit is CI's.
  if (id === 'e2e:product') return runE2eProduct(scope, ['chromium']);
  if (id === 'e2e:perf') return runE2ePerf(scope);
  if (id === 'e2e:fonts') return runFonts(scope);
  if (id === 'e2e:export-guards') return runExportGuards(scope);
  return STEP_RUNNERS[id]();
}

function computeScope() {
  const base = resolveBase(undefined);
  const dirty = isTreeDirty();
  const files = base ? changedFiles(base) : [];
  const docsOnly = classify(files).docs_only;
  const nxScope = resolveScope({ explicitBase: base ?? undefined });
  const unitScope = resolveUnitScope({ explicitBase: base ?? undefined, mode: 'local' });
  const scope = localScope(nxScope, files, docsOnly);
  const typecheck = typecheckSteps({ astroTypesExist: existsSync(join(ROOT, '.astro', 'types.d.ts')) });
  return { base, dirty, files, scope, unitScope, typecheck };
}

// Stage children run in their own process group (`detached`), so a guard's compound command
// (`a && b`) dies whole: killing only the sh left its node child alive, still writing files.
const liveChildren = new Set();

export function spawnGroup(...args) {
  const options = args.pop();
  const child = spawn(...args, { ...options, detached: true });
  liveChildren.add(child);
  child.on('close', () => liveChildren.delete(child));
  return child;
}

// SIGTERM to the child's whole group; child.kill() when there is no pid (a fake child) or no group.
export function killGroup(child) {
  if (child.pid) {
    try {
      process.kill(-child.pid, 'SIGTERM');
      return;
    } catch (error) {
      if (error.code === 'ESRCH') return;
    }
  }
  child.kill();
}

// A detached child no longer gets the terminal's Ctrl-C, so the parent passes the stop on.
export function installStopHandlers(proc = process) {
  for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143]]) {
    proc.on(signal, () => {
      for (const child of liveChildren) killGroup(child);
      proc.exit(code);
    });
  }
}

// Run one stage's steps concurrently (bounded by the CPU count), buffering each
// step's output and printing it only for a failure. The first failure kills
// the rest of the stage. `spawnStep(id)` returns a child-process-like object
// (stdout/stderr emitters, kill(), a `close` event) so the close handling is
// testable without real subprocesses.
// `laneOf(id)` names a lane and `laneLimits[lane]` caps how many of that lane run at once, beside
// the overall `limit`: cheap guards get a small lane so the unit step and the build keep the cores.
// A queued step whose lane is full is skipped past, not waited for.
export function runStageWith(ids, { spawnStep, limit = Math.max(2, availableParallelism()), log = console.error, laneOf = () => 'step', laneLimits = {} } = {}) {
  return new Promise((resolve) => {
    const queue = [...ids];
    const results = [];
    const running = new Set();
    const laneCount = {};
    let failed = false;
    const pump = () => {
      while (!failed && running.size < limit) {
        const at = queue.findIndex((id) => (laneCount[laneOf(id)] ?? 0) < (laneLimits[laneOf(id)] ?? Infinity));
        if (at === -1) break;
        const [id] = queue.splice(at, 1);
        const lane = laneOf(id);
        laneCount[lane] = (laneCount[lane] ?? 0) + 1;
        const t0 = Date.now();
        const child = spawnStep(id);
        let out = '';
        child.stdout.on('data', (d) => (out += d));
        child.stderr.on('data', (d) => (out += d));
        running.add(child);
        child.on('close', (code, signal) => {
          running.delete(child);
          laneCount[lane] -= 1;
          // A sibling killed after a failure leaves no result, but it must still
          // fall through to the resolve check below: it may be the last to close.
          if (!(signal && failed)) {
            const seconds = (Date.now() - t0) / 1000;
            results.push({ id, seconds, status: code ?? 1 });
            log(`[check:push] ${id}: ${seconds.toFixed(1)}s${code === 0 ? '' : ` (exit ${code})`}`);
            if (code !== 0 && !failed) {
              failed = true;
              log(`\n--- ${id} output ---\n${out}`);
              for (const other of running) killGroup(other);
            }
          }
          if (running.size === 0 && (queue.length === 0 || failed)) resolve({ results, failed });
          else pump();
        });
      }
    };
    pump();
  });
}

// Guards run from their package.json command, not `npm run -s` and not a `--step` child that
// recomputes the scope: a 0.05s guard then costs about that. null when the command needs npm.
const GUARD_LANE_LIMIT = 3;
const LONGEST_GUARD = 'test:spec-file-reads';

export function guardCommand(id, scripts) {
  if (id === 'check-orphaned-selectors') return 'node scripts/check-orphaned-selectors.mjs';
  if (id === 'check-class-resolution') return 'node scripts/check-class-resolution.js';
  try {
    return resolveGuardCommand(id, scripts);
  } catch {
    return null;
  }
}

// Long steps first so they start at once, then the longest guard, then the rest in plan order.
export function orderStage(ids, isGuard) {
  const rank = (id) => (!isGuard(id) ? 0 : id === LONGEST_GUARD ? 1 : 2);
  return ids.map((id, i) => ({ id, i })).sort((a, b) => rank(a.id) - rank(b.id) || a.i - b.i).map((x) => x.id);
}

// The guards that share scripts/ratchet-limits.json take a lane of their own, one at a time.
export function guardLane(id, isGuard) {
  if (!isGuard(id)) return 'step';
  return RATCHET_FILE_GUARDS.includes(id) ? 'ratchet' : 'guard';
}

function runStage(ids, passthroughArgs) {
  const { scripts } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  const commands = new Map(ids.filter((id) => ALWAYS_GUARD_STEPS.includes(id)).map((id) => [id, guardCommand(id, scripts)]).filter(([, command]) => command));
  const env = { ...process.env, PATH: [join(ROOT, 'node_modules', '.bin'), process.env.PATH].filter(Boolean).join(delimiter) };
  const spawnStep = (id) => (commands.has(id)
    ? spawnGroup(commands.get(id), { shell: true, cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] })
    : spawnGroup('node', [fileURLToPath(import.meta.url), '--step', id, ...passthroughArgs], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] }));
  const isGuard = (id) => commands.has(id);
  return runStageWith(orderStage(ids, isGuard), { spawnStep, laneOf: (id) => guardLane(id, isGuard), laneLimits: { guard: GUARD_LANE_LIMIT, ratchet: 1 } });
}

async function main() {
  const argv = process.argv.slice(2);
  installStopHandlers();
  const mode = argv.includes('--e2e') ? 'e2e' : 'gate';
  const perf = argv.includes('--perf');
  const passthrough = argv.filter((a) => a === '--e2e' || a === '--perf');
  const ctx = computeScope();

  const stepIndex = argv.indexOf('--step');
  if (stepIndex !== -1) process.exit(runStep(argv[stepIndex + 1], ctx));

  const startAll = Date.now();
  const testedTree = mode === 'gate' && ctx.base && !ctx.dirty ? treeOf(ROOT) : null;
  const { base, dirty, scope, unitScope, typecheck } = ctx;
  printScope({ base, dirty, scope, unitScope });

  const steps = planSteps(scope, { mode, perf, astroTypesExist: !typecheck.includes('astro-sync') });
  const note = steps.includes('astro-check') ? ' + astro check' : ' (CI runs astro check)';
  console.error(`  typecheck:      ${typecheck.join(' + ')}${note}`);
  if (steps.length === 0) {
    console.error(mode === 'e2e' ? 'check:e2e: this diff selects no Playwright project; nothing to run.' : 'check:push: nothing to run.');
    process.exit(0);
  }

  if (steps.some((id) => id.startsWith('e2e:'))) {
    const ownerCwd = previewOwnerCwd();
    const verdict = portOwnerVerdict({ ownerCwd, root: realpathSync(ROOT) });
    if (verdict === 'foreign' || verdict === 'unknown') {
      console.error(`check:e2e: port ${PREVIEW_PORT} is held by ${verdict === 'foreign' ? ownerCwd : 'a process whose directory could not be read'}. Playwright would reuse it and test that build, not this worktree's. Run again once it is free.`);
      process.exit(1);
    }
    if (verdict === 'own') {
      console.error(`check:e2e: this worktree's own preview is already on ${PREVIEW_PORT}; Playwright reuses it and it serves the dist/ the build step writes.`);
    }
  }

  const timings = [];
  let failed = null;
  for (const stage of stageSteps(steps)) {
    const r = await runStage(stage, passthrough);
    timings.push(...r.results);
    if (r.failed) {
      failed = r.results.find((t) => t.status !== 0)?.id ?? stage[0];
      break;
    }
  }

  const totalSeconds = (Date.now() - startAll) / 1000;
  console.error(`[check:push] total: ${totalSeconds.toFixed(1)}s across ${timings.length} step(s)${failed ? `, stopped at "${failed}"` : ''}`);
  if (!failed && mode === 'gate') console.error('[check:push] Playwright is not part of this gate; run `npm run check:e2e` when the diff touches rendering (CI runs it all).');
  // Recorded only when nothing changed while the steps ran: the pass is for the committed tree.
  if (testedTree && !isTreeDirty() && treeOf(ROOT) === testedTree) recordGate(ROOT, { verdict: failed ? 'FAIL' : 'PASS', tree: testedTree });
  else if (mode === 'gate') console.error('[check:push] verdict not recorded (uncommitted or untracked files, or no origin/main to compare with), so a push to main will be refused.');
  process.exit(failed ? 1 : 0);
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  // An unsettled or rejected run must never read as success. main() always ends
  // in process.exit, so the event loop emptying first means it never finished.
  process.on('beforeExit', () => {
    console.error('[check:push] stopped before finishing; treating as a failure.');
    process.exit(1);
  });
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
