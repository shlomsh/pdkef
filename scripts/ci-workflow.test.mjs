import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { ALWAYS_GUARD_STEPS } from './check-push.mjs';
import { BROWSER_SHARDS, UNIT_SHARDS } from './check-unit-shards.mjs';

// ci.yml is read and parsed once; each describe below pins one structure of it.
const ci = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
const lines = ci.split('\n');
const jobs = parse(ci).jobs;
const stepsOf = (job) => jobs[job].steps ?? [];
const runs = (job) => stepsOf(job).map((s) => s.run ?? '');

describe('ci.yml checks job', () => {
  // PDK-222 went red on main over a guard only CI ran, so a guard added there must be in check:push too.
  it('runs no guard that check:push leaves out', () => {
    const guards = runs('checks')
      .map((run) => /^(?:npm run |node scripts\/)([\w:-]+)/.exec(run)?.[1])
      .filter((name) => name && name !== 'sync-pdfjs-wasm');
    expect(guards.length).toBeGreaterThan(20);
    expect(guards.filter((name) => !ALWAYS_GUARD_STEPS.includes(name))).toEqual([]);
  });
});

describe('ci.yml full-regression dispatch', () => {
  // The one schedule-only gate on purpose: the step with `id: regression` must never
  // skip a manual full regression as "unchanged".
  function regressionStepIfLine() {
    const idAt = lines.findIndex((l) => /^\s*id: regression\s*$/.test(l));
    expect(idAt).toBeGreaterThan(-1);
    for (let i = idAt + 1; i < lines.length; i++) {
      if (/^\s*if:/.test(lines[i])) return i;
      if (/^\s*- name:/.test(lines[i])) break;
    }
    throw new Error('no if: in the regression step');
  }

  it('workflow_dispatch has a boolean full_regression input defaulting to false', () => {
    const at = lines.findIndex((l) => /^\s*full_regression:\s*$/.test(l));
    expect(at).toBeGreaterThan(-1);
    const block = lines.slice(at, at + 4).join('\n');
    expect(block).toMatch(/type: boolean/);
    expect(block).toMatch(/default: false/);
  });

  it("every schedule gate also accepts a full-regression dispatch, except the 'regression' step", () => {
    const skip = regressionStepIfLine();
    const gates = lines
      .map((l, i) => ({ l, i }))
      .filter(({ l, i }) => l.includes("github.event_name == 'schedule'") && i !== skip);
    expect(gates.length).toBeGreaterThan(0);
    for (const { l } of gates) expect(l).toContain('inputs.full_regression');
    expect(lines[skip]).not.toContain('inputs.full_regression');
  });

  it('scope accepts a full-regression dispatch; the baseline step is unchanged', () => {
    const scopeAt = lines.findIndex((l) => /^  scope:\s*$/.test(l));
    const scopeIf = lines.slice(scopeAt, scopeAt + 5).find((l) => /^\s*if:/.test(l));
    expect(scopeIf).toContain('inputs.full_regression');
    expect(ci).toMatch(/if: \$\{\{ !cancelled\(\) && inputs\.update-export-render-baseline \}\}/);
  });
});

// QUAL-57: the full regression says when CI got slower; it can neither fail nor delay a run.
describe('ci.yml timing-report (QUAL-57)', () => {
  it('is full-regression-only and report-only, after every job it measures', () => {
    const report = jobs['timing-report'];
    // A night skipped as unchanged measures nothing, so it would only repeat last night's warnings.
    expect(report.if).toBe(jobs['narrowing-share'].if.replace('!cancelled() && ', "!cancelled() && needs.scope.outputs.regression_unchanged != 'true' && "));
    expect(report.needs).toContain('scope');
    expect(report['continue-on-error']).toBe(true);
    expect(report['timeout-minutes']).toBe(10);
    expect(report.permissions).toEqual({ actions: 'read', contents: 'read' });
    expect(Object.values(jobs).filter((j) => [].concat(j.needs ?? []).includes('timing-report'))).toEqual([]);
    expect(runs('timing-report')).not.toContain('npm ci');
    expect(runs('timing-report')).toContain('node scripts/ci-timings.mjs');
    const unmeasured = ['playwright-version','flake-report', 'narrowing-share', 'timing-report', 'ci-green'];
    expect([...report.needs].sort()).toEqual(Object.keys(jobs).filter((j) => !unmeasured.includes(j)).sort());
  });
});

// QUAL-39: the unit suite runs as parallel shards; QUAL-41: the spec-read guard runs in `checks`.
describe('ci.yml units (QUAL-39)', () => {
  // ARCH-136: scope sizes the matrix (all shards, one when narrowed, none when nothing is selected).
  it('is a matrix scope sizes, falling back to every shard the guard checks, and none cancels another', () => {
    const shards = Array.from({ length: UNIT_SHARDS }, (_, i) => i + 1);
    expect(jobs.units.strategy.matrix.shard).toBe(`\${{ fromJSON(needs.scope.outputs.unit_shards || '${JSON.stringify(shards)}') }}`);
    expect(jobs.units.strategy['fail-fast']).toBe(false);
    expect(jobs.units.if).toContain("needs.scope.outputs.unit_shards != '[]'");
  });

  it('a narrowed run is vitest related on the seeds scope passed through env', () => {
    const step = stepsOf('units').find((s) => /vitest related/.test(s.run ?? ''));
    expect(step.env.UNIT_SEEDS).toBe('${{ needs.scope.outputs.unit_seeds }}');
    expect(step.run).toContain("npx vitest related $UNIT_SEEDS --run --passWithNoTests --project='!browser' --shard=${{ matrix.shard }}/${{ strategy.job-total }}");
    expect(step.run).not.toContain('needs.');
  });

  it('each shard runs vitest with its own --shard of the job total, once', () => {
    const vitest = runs('units').filter((r) => /vitest run/.test(r));
    expect(vitest).toHaveLength(1);
    expect(vitest[0]).toContain('npx vitest run --shard=${{ matrix.shard }}/${{ strategy.job-total }}');
  });

  it('still installs poppler-utils and checks out full history in every shard', () => {
    expect(runs('units').some((r) => r.includes('poppler-utils'))).toBe(true);
    expect(jobs.units.steps.find((s) => String(s.uses ?? '').startsWith('actions/checkout')).with['fetch-depth']).toBe(0);
  });

  it('checks proves the shards cover the suite exactly once', () => {
    expect(runs('checks')).toContain('npm run check:unit-shards');
  });
});

describe('ci.yml browser tests', () => {
  const shards = Array.from({ length: BROWSER_SHARDS }, (_, i) => i + 1);

  it('each shard reports its own run', () => {
    expect(jobs['units-browser'].strategy).toEqual({
      'fail-fast': false,
      matrix: { shard: `\${{ fromJSON(needs.scope.outputs.unit_browser_shards || '${JSON.stringify(shards)}') }}` },
    });
    expect(jobs['units-browser'].if).toContain("needs.scope.outputs.unit_browser_shards != '[]'");
    const vitest = runs('units-browser').filter((r) => /vitest run/.test(r));
    expect(vitest).toHaveLength(1);
    expect(vitest[0]).toContain('--project=browser --shard=${{ matrix.shard }}/${{ strategy.job-total }}');
    expect(vitest[0]).toContain('--outputFile.json=test-results/browser-${{ matrix.shard }}.json');
    // ARCH-136, run 47119593948: `vitest related` over the browser project took 74 s for 25 of 45 files,
    // against 49 s for all 45, so whenever a unit test is reached the browser shards run in full.
    expect(runs('units-browser').some((r) => /vitest related/.test(r))).toBe(false);
    const upload = stepsOf('units-browser').find((s) => String(s.uses ?? '').startsWith('actions/upload-artifact'));
    expect(upload.if).toBeUndefined();
    expect(upload.with).toMatchObject({
      name: 'browser-tests-${{ matrix.shard }}',
      path: 'test-results/browser-${{ matrix.shard }}.json',
      overwrite: true,
      'if-no-files-found': 'error',
    });
  });

  it('the count reads every shard, and only after all of them passed', () => {
    const job = jobs['browser-test-count'];
    expect(job.needs).toEqual(['scope', 'units-browser']);
    // No implicit success(): it is false whenever an ancestor was skipped, and scope is on a manual run.
    // A skipped units-browser (no unit test reached) is not 'success', so the count does not run then.
    expect(job.if).toBe("${{ !cancelled() && needs.units-browser.result == 'success' }}");
    const download = stepsOf('browser-test-count').find((s) => String(s.uses ?? '').startsWith('actions/download-artifact'));
    expect(download.with).toEqual({ pattern: 'browser-tests-*', 'merge-multiple': true, path: 'test-results' });
    expect(runs('browser-test-count').at(-1)).toBe(
      `node scripts/check-browser-test-count.mjs ${shards.map((i) => `test-results/browser-${i}.json`).join(' ')}`,
    );
  });
});

// plan runs beside scope, so it classifies the change itself and a finished plan says nothing about docs-only.
describe('ci.yml plan and scope', () => {
  // ARCH-136: plan is on the e2e critical path, so it resolves the same last-green base itself instead of waiting.
  it('plan waits for nothing and resolves the last green base itself', () => {
    expect(jobs.plan.needs).toBeUndefined();
    expect(JSON.stringify(jobs.plan)).not.toMatch(/needs\./);
    const step = stepsOf('plan').find((s) => (s.run ?? '').includes('scripts/ci-base.mjs'));
    expect(step.run).toContain('node scripts/ci-base.mjs --head "$GITHUB_SHA"');
    expect(step.run).toContain('>> "$GITHUB_ENV"');
    expect(jobs.plan.permissions.actions).toBe('read');
  });

  it('a push takes its base from the last green run (ci-base.mjs), once, in scope', () => {
    const step = stepsOf('scope').find((s) => (s.run ?? '').includes('scripts/ci-base.mjs'));
    expect(step.run).toContain('node scripts/ci-base.mjs --head "$GITHUB_SHA"');
    expect(step.if).toBe("github.event_name == 'push'");
    expect(step.env.GH_TOKEN).toBe('${{ github.token }}');
    expect(jobs.scope.permissions.actions).toBe('read');
    expect(stepsOf('scope').find((s) => String(s.uses ?? '').startsWith('actions/checkout')).with['fetch-depth']).toBe(0);
    expect(jobs.scope.outputs.base).toBe('${{ steps.classify.outputs.base }}');
    const classify = stepsOf('scope').find((s) => s.id === 'classify');
    expect(classify.env.BASE).toContain('github.event.pull_request.base.sha');
    expect(classify.env.BASE).toContain('steps.base.outputs.base');
    expect(classify.env.BASE).not.toContain('event.before');
  });

  it('no job uses github.event.before', () => {
    expect(ci).not.toContain('event.before');
  });

  it('classifies before it installs, and every later step is skipped on a docs-only change', () => {
    const steps = stepsOf('plan');
    const at = steps.findIndex((s) => s.id === 'change');
    expect(steps[at].run).toContain('node scripts/change-scope.mjs --base "$BASE" --head HEAD >> "$GITHUB_OUTPUT"');
    expect(steps.slice(0, at).map((s) => s.run ?? '').join()).not.toContain('npm ci');
    const later = steps.slice(at + 1);
    expect(later.some((s) => s.run === 'npm ci')).toBe(true);
    for (const s of later) expect(s.if, s.name).toContain("steps.change.outputs.docs_only != 'true'");
  });

  // plan also succeeds with nothing built, so its own verdict gates whoever downloads dist: scope can fail on a docs-only change.
  it('every consumer skips a docs-only change by the verdict that skipped the build', () => {
    expect(jobs.plan.outputs.docs_only).toBe('${{ steps.change.outputs.docs_only }}');
    for (const j of ['build', 'e2e', 'e2e-webkit', 'e2e-perf', 'font-guards', 'export-guards']) {
      expect([].concat(jobs[j].needs), j).toContain('scope');
      expect(jobs[j].if, j).toContain(
        "!cancelled() && needs.scope.outputs.regression_unchanged != 'true' && needs.plan.result == 'success' && needs.plan.outputs.docs_only != 'true'",
      );
    }
  });
});

// ARCH-136: a red night at the same sha runs again; only a success vouches for the commit.
describe('ci.yml regression_unchanged (ARCH-136)', () => {
  it('compares with the last successful scheduled run', () => {
    expect(ci).toContain('workflows/ci.yml/runs?event=schedule&status=success&per_page=1');
    expect(ci).not.toContain('status=completed&per_page=1');
  });
});

describe('ci.yml checks (QUAL-41)', () => {
  it('runs the spec-read guard', () => {
    expect(runs('checks')).toContain('npm run test:spec-file-reads');
  });
});

describe('update-cost.yml (MEM-21, ARCH-136)', () => {
  const updateCost = readFileSync(new URL('../.github/workflows/update-cost.yml', import.meta.url), 'utf8');
  const updateCostJob = () => updateCost;

  // A page-weight overrun is not a test failure, so it lives outside the full regression.
  it('lives in its own workflow, not in ci.yml', () => {
    expect(jobs['update-cost']).toBeUndefined();
    expect(ci).not.toContain('update-cost');
    expect(ci).not.toContain('measure:update-cost');
    const wf = parse(updateCost);
    expect(wf.jobs['update-cost']).toBeDefined();
    expect(wf.on.schedule).toEqual([{ cron: '17 3 * * *' }]);
    expect(wf.on).toHaveProperty('workflow_dispatch');
  });

  it('skips itself when the last successful update-cost run was on this commit', () => {
    expect(updateCost).toContain('workflows/update-cost.yml/runs?event=schedule&status=success&per_page=1');
  });

  // Astro hashes each island's absolute source path into its `uid`, so two builds at two paths
  // differ on every island page; measured 2026-10-28, that was about 880 KB of a 907 KB reading.
  it('builds both deploys at one path', () => {
    const job = updateCostJob();
    const adds = [...job.matchAll(/git worktree add\s+(?:-\S+\s+)*("[^"]*"|\S+)/g)].map((m) => m[1]);
    expect(adds).toHaveLength(1);
    expect(adds[0]).not.toMatch(/\$side|\$\{\{/);
  });

  // MEM-26, MEM-27: report-only from 2026-10-28 until a style edit stopped renaming chunks (MEM-26) and
  // re-downloading every tool page (MEM-27); a reading over target is a real regression now.
  it('fails its run when the update cost is over target', () => {
    expect(updateCostJob()).not.toMatch(/continue-on-error/);
  });
});

// QUAL-42: CI builds dist/ once; every other job downloads it. ARCH-138: the build is its own `site-build` job, which starts at time zero.
describe('ci.yml builds once (QUAL-42, ARCH-138)', () => {
  const needsOf = (job) => [].concat(jobs[job].needs ?? []);
  const PLAN_CONSUMERS = ['build', 'e2e', 'e2e-webkit', 'e2e-perf', 'font-guards', 'export-guards'];
  const E2E_JOBS = ['e2e', 'e2e-webkit', 'e2e-perf'];
  const usesDist = (job) =>
    stepsOf(job).some((s) => String(s.uses ?? '').startsWith('actions/download-artifact') && s.with?.name === 'dist');

  it('has a plan job', () => {
    expect(jobs.plan).toBeDefined();
  });

  it('npm run build runs only in site-build (update-cost has its own workflow)', () => {
    const builders = Object.keys(jobs).filter((j) => runs(j).some((r) => /npm run build\b/.test(r)));
    expect(builders.sort()).toEqual(['site-build']);
  });

  it('plan neither builds nor uploads dist', () => {
    expect(stepsOf('plan').some((s) => s.name === 'Build' || s.name === 'Upload dist')).toBe(false);
    expect(stepsOf('plan').some((s) => String(s.uses ?? '').startsWith('actions/upload-artifact'))).toBe(false);
  });

  it('site-build waits for nothing, checks out full history and builds', () => {
    expect(jobs['site-build']).toBeDefined();
    expect(jobs['site-build'].needs).toBeUndefined();
    expect(jobs['site-build'].if).toBeUndefined();
    expect(jobs['site-build']['runs-on']).toBe(jobs.plan['runs-on']);
    expect(jobs['site-build']['timeout-minutes']).toBe(jobs.plan['timeout-minutes']);
    const co = stepsOf('site-build').find((s) => String(s.uses ?? '').startsWith('actions/checkout'));
    expect(co?.with?.['fetch-depth']).toBe(0);
    const order = stepsOf('site-build').map((s) => s.run ?? s.uses);
    expect(order.indexOf('npm ci')).toBeGreaterThan(-1);
    expect(order.indexOf('npm run build')).toBeGreaterThan(order.indexOf('npm ci'));
  });

  it('non-e2e dist downloaders need site-build and require it to have succeeded', () => {
    const downloaders = Object.keys(jobs).filter(usesDist);
    for (const j of downloaders.filter((d) => !E2E_JOBS.includes(d))) {
      expect(needsOf(j), j).toContain('site-build');
      expect(jobs[j].if, j).toContain("needs.site-build.result == 'success'");
    }
  });

  // The e2e jobs start their setup beside the build and wait inside a step, after checkout and npm ci.
  it('e2e jobs do not need site-build; they wait for the artifact before downloading it', () => {
    for (const j of E2E_JOBS) {
      expect(needsOf(j), j).not.toContain('site-build');
      expect(jobs[j].permissions, j).toEqual({ actions: 'read', contents: 'read' });
      const steps = stepsOf(j);
      const wait = steps.findIndex((s) => s.name === "Wait for the site build's dist");
      const download = steps.findIndex((s) => s.name === 'Download dist');
      const install = steps.findIndex((s) => s.run === 'npm ci');
      expect(steps[wait]?.run, j).toBe('node scripts/ci-wait-for-artifact.mjs --name dist --producer site-build --timeout 600');
      expect(steps[wait]?.env?.GITHUB_TOKEN, j).toBe('${{ github.token }}');
      expect(wait, j).toBeGreaterThan(install);
      expect(download, j).toBe(wait + 1);
    }
  });

  it('affected-scope.mjs runs only in plan', () => {
    const users = Object.keys(jobs).filter((j) => runs(j).some((r) => r.includes('scripts/affected-scope.mjs')));
    expect(users).toEqual(['plan']);
  });

  it('every job that runs playwright or a dist guard needs plan, downloads dist and does not build', () => {
    const distGuard = /playwright test|test:(csp|seo|redirects|css|weight|request-count|lazy-modules|precache-budget|stable-names)\b/;
    const consumers = Object.keys(jobs).filter((j) => runs(j).some((r) => distGuard.test(r)));
    expect(consumers.sort()).toEqual([...PLAN_CONSUMERS].sort());
    for (const j of consumers) {
      expect(needsOf(j), j).toContain('plan');
      expect(usesDist(j), j).toBe(true);
      expect(stepsOf(j).some((s) => s.name === 'Build'), j).toBe(false);
    }
  });

  it('site-build uploads dist with hidden files', () => {
    const up = stepsOf('site-build').find((s) => String(s.uses ?? '').startsWith('actions/upload-artifact'));
    expect(up?.with?.name).toBe('dist');
    expect(up?.with?.path).toBe('dist/');
    expect(up?.with?.['include-hidden-files']).toBe(true);
    // A "Re-run all jobs" repeats the upload in the same run; without overwrite it fails on the existing name.
    expect(up?.with?.overwrite).toBe(true);
    // A failed consumer is often re-run the next day.
    expect(up?.with?.['retention-days']).toBeGreaterThanOrEqual(3);
  });

  it('plan keeps the full history it checked out: no depth-limited fetch before the build', () => {
    // A `git fetch --depth=1` turns a full clone shallow, and the site build then dates every older page to the boundary commit.
    const shallow = stepsOf('plan').filter((s) => /git fetch[^\n]*--depth/.test(s.run ?? ''));
    expect(shallow.map((s) => s.name)).toEqual([]);
  });

  it('plan checks out full history (its change classification needs it)', () => {
    const co = stepsOf('plan').find((s) => String(s.uses ?? '').startsWith('actions/checkout'));
    expect(co?.with?.['fetch-depth']).toBe(0);
  });

  it('the e2e matrix is sized by plan and split by recorded time', () => {
    expect(jobs.e2e.strategy.matrix.shard).toContain('fromJSON(needs.plan.outputs.e2e_shards');
    const run = runs('e2e').find((r) => r.includes('playwright test'));
    expect(run).toContain('FILES=$(node scripts/e2e-shard-plan.mjs --shard "${{ matrix.shard }}/${{ strategy.job-total }}" --paths "$E2E_PATHS")');
    // An empty filter would run every spec; a shard that names files must find them.
    expect(run).toContain('if [ -z "$FILES" ]; then');
    expect(run).not.toContain('--pass-with-no-tests');
    // PDK-133: a third worker took the slowest shard's tests from 125 s to 112 s, with no flake (run 47141322611).
    expect(run).toContain('npx playwright test --project=chromium --workers=3 $FILES');
    expect(ci).not.toContain('repeat-each');
    expect(ci).not.toContain('REPEAT');
  });

  // ARCH-137: the perf step alone was 19-37 s at the end of a webkit job that finished 15-49 s behind the last chromium shard.
  it('perf budgets run in their own job, alone and on one worker; e2e-webkit keeps only webkit', () => {
    const perf = runs('e2e-perf').filter((r) => r.includes('playwright test'));
    expect(perf).toHaveLength(1);
    expect(perf[0]).toContain('--project=perf --workers=1');
    const webkit = runs('e2e-webkit').filter((r) => r.includes('playwright test'));
    expect(webkit).toHaveLength(1);
    expect(webkit[0]).toContain('--project=webkit --workers=3');
    expect(runs('e2e-webkit').some((r) => r.includes('--project=perf'))).toBe(false);
    expect(jobs['e2e-perf'].if).toBe(jobs['e2e-webkit'].if);
    expect(jobs['e2e-perf'].needs).toEqual(jobs['e2e-webkit'].needs);
    expect(jobs['e2e-perf'].container).toEqual(jobs['e2e-webkit'].container);
    expect(jobs['e2e-perf']['runs-on']).toBe(jobs['e2e-webkit']['runs-on']);
  });

  it('every e2e job uploads its own uniquely named JSON report', () => {
    const names = ['e2e-webkit', 'e2e-perf'].map((j) => stepsOf(j).find((s) => /playwright-json/.test(s.with?.name ?? '')).with.name);
    expect(new Set(names).size).toBe(2);
  });

  it('dependency-gate is gone, with every reference', () => {
    expect(jobs['dependency-gate']).toBeUndefined();
    expect(ci).not.toContain('dependency-gate');
  });

  it('every job that reads a plan output lists plan in needs', () => {
    const readers = Object.entries(jobs).filter(([, job]) => JSON.stringify(job).includes('needs.plan.'));
    expect(readers.length).toBeGreaterThan(0);
    for (const [name] of readers) expect(needsOf(name), name).toContain('plan');
  });

  it('every consumer requires plan to have succeeded', () => {
    for (const j of PLAN_CONSUMERS) expect(jobs[j].if, j).toContain("needs.plan.result == 'success'");
  });
});

describe('ci.yml job timeouts', () => {
  it('every job has an integer timeout-minutes between 1 and 60', () => {
    for (const [name, job] of Object.entries(jobs)) {
      const t = job['timeout-minutes'];
      expect(Number.isInteger(t), `${name} timeout-minutes`).toBe(true);
      expect(t, `${name} timeout-minutes`).toBeGreaterThanOrEqual(1);
      expect(t, `${name} timeout-minutes`).toBeLessThanOrEqual(60);
    }
  });
});

// 2026-12-03, run 47110965809: restored .debs went through one `dpkg -i`, which takes them in name
// order, so libasound2-data 1.3 was refused while the installed libasound2t64 was still 1.2 (Breaks),
// leaving dpkg half done; the apt fallback then stopped on "unmet dependencies". A second pass
// finishes the set, and the fallback repairs dpkg's state before it asks apt for anything.
describe('ci.yml restores cached .deb files in two dpkg passes and repairs before falling back', () => {
  const restoring = Object.entries(jobs).flatMap(([name, job]) =>
    (job.steps ?? []).filter((s) => /dpkg -i "\$debs"\/\*\.deb/.test(s.run ?? '')).map((s) => [name, s]),
  );
  it('finds the three restore steps (units, font-guards, export-guards)', () => {
    expect(restoring.map(([n]) => n).sort()).toEqual(['export-guards', 'font-guards', 'units']);
  });
  for (const [name, step] of restoring) {
    it(`${name}: a failed first pass gets a second one`, () => {
      expect(step.run).toMatch(/\{ sudo dpkg -i "\$debs"\/\*\.deb \|\| sudo dpkg -i "\$debs"\/\*\.deb; \}/);
    });
    // units has no apt fallback after its restore (it only warns), so only the guard jobs repair.
    it.runIf(name !== 'units')(`${name}: the apt fallback first repairs a half-installed set`, () => {
      const repair = step.run.indexOf('bash scripts/ci-bounded-apt.sh 120 300 apt-get -f install -y');
      const fallback = step.run.search(/bash scripts\/ci-bounded-apt\.sh 120 300 (?!apt-get -f)/);
      expect(repair).toBeGreaterThan(-1);
      expect(repair).toBeLessThan(fallback);
    });
  }
});

// PDK-133: every job restores node_modules and runs npm ci only on a miss; `plan` alone saves, right
// after its own npm ci, so no job's build or test output (tool caches written into node_modules)
// travels to the next commit. Trial runs 47152182642/47153308511: setup 12-31 s -> 5-12 s per job.
describe('ci.yml node_modules cache (PDK-133)', () => {
  const NM_KEY = "node-modules-v1-${{ runner.os }}-node22-${{ hashFiles('package-lock.json', 'patches/**') }}";
  const installers = Object.keys(jobs).filter((j) => stepsOf(j).some((s) => s.run === 'npm ci'));
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const allSteps = Object.entries(jobs).flatMap(([job, j]) => (j.steps ?? []).map((s, i) => ({ job, i, s })));
  const touchesNodeModules = (s) => typeof s.uses === 'string' && s.uses.startsWith('actions/cache') && s.with?.path === 'node_modules';

  it('every job that installs restores node_modules first and runs npm ci only on a miss', () => {
    expect(installers.length).toBeGreaterThan(10);
    for (const job of installers) {
      const steps = stepsOf(job);
      const at = steps.findIndex((s) => s.run === 'npm ci');
      const restore = steps[at - 1];
      expect(restore.uses, job).toBe('actions/cache/restore@v4');
      expect(restore.id, job).toBe('nm');
      expect(restore.with, job).toEqual({ path: 'node_modules', key: NM_KEY });
      expect(steps[at].if, job).toContain("steps.nm.outputs.cache-hit != 'true'");
      // A job whose install is skipped on a docs-only change skips the restore too.
      expect(String(restore.if).includes('docs_only'), job).toBe(steps[at].if.includes('docs_only'));
    }
  });

  it('a cache hit still runs the part of postinstall that writes outside node_modules', () => {
    // A third part added to postinstall would be skipped on every hit until the lockfile changes.
    const parts = pkg.scripts.postinstall.split(' && ');
    expect(parts).toHaveLength(2);
    const [patch, sync] = parts;
    expect(patch).toBe('patch-package');
    for (const job of installers) {
      const steps = stepsOf(job);
      const at = steps.findIndex((s) => s.run === 'npm ci');
      const hit = steps.slice(at + 1).find((s) => s.run === sync);
      expect(hit, job).toBeDefined();
      expect(hit.if, job).toContain("steps.nm.outputs.cache-hit == 'true'");
    }
  });

  it('only plan saves node_modules, in the step right after its npm ci, on a miss', () => {
    const saves = allSteps.filter(({ s }) => touchesNodeModules(s) && !s.uses.startsWith('actions/cache/restore'));
    expect(saves.map(({ job }) => job)).toEqual(['plan']);
    const [{ i, s }] = saves;
    expect(s.uses).toBe('actions/cache/save@v4');
    expect(s.with).toEqual({ path: 'node_modules', key: NM_KEY });
    expect(stepsOf('plan')[i - 1].run).toBe('npm ci');
    expect(s.if).toContain("steps.nm.outputs.cache-hit != 'true'");
    expect(s.if).toContain('docs_only');
  });

  it('`npm ci` is the only install form, so no job installs around the cache', () => {
    const installs = allSteps.filter(({ s }) => /\bnpm (ci|install|i)\b/.test(s.run ?? ''));
    expect(installs.map(({ s }) => s.run).filter((r) => r !== 'npm ci')).toEqual([]);
  });

  it("no job restores npm's download cache: node_modules replaces it", () => {
    const setups = allSteps.filter(({ s }) => String(s.uses).startsWith('actions/setup-node'));
    expect(setups.length).toBeGreaterThan(10);
    for (const { job, s } of setups) expect(s.with?.cache, job).toBeUndefined();
  });

  it('the key names the Node major every job installs, since native addons are built for it', () => {
    for (const { job, s } of allSteps.filter(({ s }) => String(s.uses).startsWith('actions/setup-node'))) {
      expect(String(s.with['node-version']).split('.')[0], job).toBe('22');
    }
    expect(NM_KEY).toContain('-node22-');
  });
});

describe('ci.yml concurrency (QUAL-26, PDK-133)', () => {
  // Evaluates the group expression for a given github context, so the test pins who shares a
  // group (and is cancelled by a newer run), not the spelling of the expression.
  const { concurrency } = parse(ci);
  const groupFor = (github) => {
    const js = concurrency.group.replace(/\$\{\{(.*?)\}\}/g, (_, e) => `\${${e.replaceAll('==', '===')}}`);
    return new Function('github', `return \`${js}\`;`)(github);
  };
  const push = (run_id) => ({ event_name: 'push', ref: 'refs/heads/main', run_id, event: {} });

  it('cancel-in-progress is the literal true (an expression left the older PR run going, PR #41)', () => {
    expect(concurrency['cancel-in-progress']).toBe(true);
  });

  // A job or step whose `if` holds always() keeps running through a cancel, so the older run held
  // the group to its end and the newer push waited for it (runs 47210884159 and 47211106868).
  // !cancelled() still runs after an upstream failure or skip, and stops on a cancel.
  // PDK-184: ci-green's job `if` is the one exception, so a cancelled run still reports a failed check.
  it('no job or step runs through a cancel with always(), except the ci-green job', () => {
    const ifs = Object.entries(jobs).flatMap(([name, job]) => [
      [name, name === 'ci-green' ? undefined : job.if],
      ...stepsOf(name).map((step) => [`${name} > ${step.name}`, step.if]),
    ]);
    expect(ifs.filter(([, cond]) => String(cond).includes('always()')).map(([where]) => where)).toEqual([]);
  });

  it('a newer push to main joins the running push run, so it cancels it', () => {
    expect(groupFor(push(1))).toBe(groupFor(push(2)));
  });

  it('a newer push to a pull request joins its older run, and two pull requests stay apart', () => {
    const pr = (number, run_id) => ({ event_name: 'pull_request', ref: `refs/pull/${number}/merge`, run_id, event: { pull_request: { number } } });
    expect(groupFor(pr(41, 1))).toBe(groupFor(pr(41, 2)));
    expect(groupFor(pr(41, 1))).not.toBe(groupFor(pr(42, 3)));
  });

  it('the full regression and a manual dispatch never join or cancel anything', () => {
    const others = [
      { event_name: 'schedule', ref: 'refs/heads/main', run_id: 3, event: {} },
      { event_name: 'workflow_dispatch', ref: 'refs/heads/main', run_id: 4, event: {} },
      { event_name: 'workflow_dispatch', ref: 'refs/heads/main', run_id: 5, event: {} },
    ];
    const groups = [push(1), ...others].map(groupFor);
    expect(new Set(groups).size).toBe(groups.length);
  });
});

// PDK-184: a Vercel Deployment Check holds the production domains until the check named `ci-green` passes.
describe('ci.yml ci-green (PDK-184)', () => {
  const green = jobs['ci-green'];

  it('needs every job but itself and the report-only ones, so a new gating job must be listed', () => {
    const gating = Object.keys(jobs).filter((j) => j !== 'ci-green' && jobs[j]['continue-on-error'] !== true);
    expect([...(green?.needs ?? [])].sort()).toEqual(gating.sort());
  });

  it('runs whatever happened above it and cannot be waved through', () => {
    expect(green?.if).toContain('always()');
    expect(green).not.toHaveProperty('continue-on-error');
    for (const step of green.steps) expect(step).not.toHaveProperty('continue-on-error');
  });

  it('reports as `ci-green` only for a push', () => {
    const js = String(green?.name).replace(/^\$\{\{(.*)\}\}$/, (_, e) => e.replaceAll('==', '==='));
    const nameFor = new Function('github', `return ${js};`);
    expect(nameFor({ event_name: 'push' })).toBe('ci-green');
    for (const event_name of ['pull_request', 'schedule', 'workflow_dispatch']) {
      expect(nameFor({ event_name }), event_name).toBe('ci-green (not a push)');
    }
  });

  // The step's own jq filter, taken out of the parsed workflow and run for real on `toJSON(needs)`-shaped input.
  describe('its verdict', () => {
    const CASES = {
      'all success': ['success', 'success'],
      'success plus skipped': ['success', 'skipped'],
      'one failure': ['success', 'failure', 'skipped'],
      'one cancelled': ['success', 'cancelled'],
    };
    const status = {};
    beforeAll(() => {
      const [, filter] = green?.steps[0].run.match(/jq -e '([^']+)'/) ?? [];
      expect(filter).toBeDefined();
      for (const [name, results] of Object.entries(CASES)) {
        const input = JSON.stringify(Object.fromEntries(results.map((result, i) => [`job${i}`, { result }])));
        status[name] = spawnSync('jq', ['-e', filter], { input }).status;
      }
    });

    it.each(['all success', 'success plus skipped'])('passes: %s', (name) => {
      expect(status[name]).toBe(0);
    });

    it.each(['one failure', 'one cancelled'])('fails: %s', (name) => {
      expect(status[name]).toBe(1);
    });
  });
});
