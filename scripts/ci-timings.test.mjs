import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { main } from './ci-timings.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-timings-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const START = Date.parse('2026-12-01T03:00:00Z');
const at = (secs) => new Date(START + secs * 1000).toISOString();
const job = (name, secs, conclusion = 'success') => ({
  name,
  conclusion,
  started_at: at(0),
  completed_at: at(secs),
});

// A full regression: `checks` and one e2e shard. Every run starts at START.
const night = (id, { checks = 100, e2e = 100, extra = [], conclusion = 'success', branch = 'main', attempt = 1 } = {}) => ({
  run: { id, conclusion, run_started_at: at(0), head_branch: branch, run_attempt: attempt },
  jobs: [job('checks', checks), job('e2e (1)', e2e), ...extra],
});

// `past` is newest first, as the API lists it. `current` is the run in progress, when there is one.
async function report(past, current) {
  const all = current ? [current, ...past] : past;
  const getJson = async (url) => {
    if (url.includes('/workflows/ci.yml/runs?')) return { workflow_runs: past.map((n) => n.run) };
    const [, id, jobs] = url.match(/\/actions\/runs\/(\d+)(\/jobs)?/);
    const found = all.find((n) => String(n.run.id) === id);
    return jobs ? { jobs: found.jobs } : found.run;
  };
  const summary = path.join(tmp, `summary-${Math.random().toString(36).slice(2)}.md`);
  const env = { GITHUB_REPOSITORY: 'o/r', GITHUB_STEP_SUMMARY: summary };
  if (current) env.GITHUB_RUN_ID = String(current.run.id);
  const out = [];
  const code = await main([], { env, getJson, log: (line) => out.push(line) });
  const text = out.join('\n');
  const row = (name) => text.split('\n').find((l) => l.startsWith(`| ${name} |`));
  const warnings = text.split('\n').filter((l) => l.startsWith('::warning title=CI is slower::'));
  return { code, text, row, warnings, summary: fs.existsSync(summary) ? fs.readFileSync(summary, 'utf8') : '' };
}

// Three recent nights at `recent` seconds of `checks`, then `count` at 100 s.
const history = (recent, count = 3) =>
  [recent, recent, recent, ...Array(count).fill(100)].map((checks, i) => night(100 - i, { checks }));

describe('ci-timings', () => {
  it('warns for a slower row, in the table, the summary and a warning line, and still exits 0', async () => {
    const r = await report(history(150));
    expect(r.code).toBe(0);
    expect(r.row('checks')).toBe('| checks | 100 s | 150 s | +50 s (+50%), slower |');
    expect(r.summary).toContain(r.row('checks'));
    expect(r.warnings).toEqual([
      '::warning title=CI is slower::checks took 150 s, up from 100 s',
      '::warning title=CI is slower::run wall time took 150 s, up from 100 s',
    ]);
  });

  it.each([
    ['more than 20 s but exactly 15%', 200, 230],
    ['more than 15% but exactly 20 s', 100, 120],
    ['more than 15% but under 20 s', 40, 55],
    ['more than 20 s but under 15%', 1000, 1100],
  ])('is not slower when %s', async (_, base, recent) => {
    const nights = [recent, recent, recent, base, base, base].map((checks, i) => night(100 - i, { checks, e2e: 10 }));
    const r = await report(nights);
    expect(r.row('checks')).toBeDefined();
    expect(r.warnings).toEqual([]);
  });

  it('needs 3 baseline values for each row', async () => {
    const r = await report(history(150, 2));
    expect(r.row('checks')).toBe('| checks | - | 150 s | not enough history yet |');
    expect(r.warnings).toEqual([]);
  });

  it('compares the median of the newest 3 with the median of at most 10 before them, over 13 runs', async () => {
    const seconds = [900, 130, 130, 10, 100, 100, 100, 100, 200, 200, 200, 200, 200, 999, 999];
    const r = await report(seconds.map((checks, i) => night(100 - i, { checks })));
    expect(r.row('checks')).toBe('| checks | 150 s | 130 s | -20 s (-13%) |');
    expect(r.text).toContain('13 full regression runs');
  });

  it('counts the run in progress first, up to the latest measured job, without the report jobs', async () => {
    const reportJobs = ['flake-report', 'narrowing-share', 'timing-report'].map((n) => job(n, 900));
    const current = night(200, { checks: 150, extra: reportJobs });
    current.run.conclusion = null;
    const past = [night(199, { checks: 150, extra: reportJobs }), ...history(100, 2)];
    const r = await report(past, current);
    // Counting the run in progress makes 150 s the recent median; a leaked report job would make it 900 s.
    expect(r.row('run wall time')).toBe('| run wall time | 100 s | 150 s | +50 s (+50%), slower |');
    expect(r.text).not.toMatch(/flake-report|narrowing-share|timing-report/);
  });

  it('leaves out a night skipped as unchanged without using up a slot', async () => {
    const skipped = (id) => ({ run: night(id).run, jobs: [job('scope', 5000), job('e2e', 0, 'skipped')] });
    const r = await report([skipped(202), skipped(201), ...history(150, 12)]);
    expect(r.text).toContain('13 full regression runs');
    expect(r.row('scope')).toBeUndefined();
    expect(r.row('checks')).toContain('slower');
  });

  // One of the newest three is slow and passed, one is slow and failed: its wall time would flip the median.
  const nightsAt = (seconds) => seconds.map((checks, i) => night(100 - i, { checks }));
  const failing = (checks) => night(200, { checks, conclusion: 'failure', extra: [job('build', 150, 'failure')] });
  const unchangedWall = '| run wall time | 100 s | 100 s | 0 s (0%) |';

  it('takes the successful jobs of a failed run but not its wall time', async () => {
    const r = await report([failing(150), ...nightsAt([150, 100, 100, 100, 100, 100])]);
    expect(r.row('checks')).toBe('| checks | 100 s | 150 s | +50 s (+50%), slower |');
    expect(r.row('run wall time')).toBe(unchangedWall);
    expect(r.row('build')).toBeUndefined();
  });

  it('a run in progress with a failed job has no wall time', async () => {
    const current = failing(150);
    current.run.conclusion = null;
    const r = await report(nightsAt([150, 100, 100, 100, 100, 100]), current);
    expect(r.row('run wall time')).toBe(unchangedWall);
  });

  it('takes no wall time from a re-run, whose start moved past the jobs it kept', async () => {
    const [first, ...rest] = [150, 150, 100, 100, 100, 100, 100].map((checks, i) => night(100 - i, { checks }));
    first.run.run_attempt = 2;
    const r = await report([first, ...rest]);
    expect(r.row('checks')).toContain('slower');
    expect(r.row('run wall time')).toBe('| run wall time | 100 s | 100 s | 0 s (0%) |');
  });

  it.each([
    ['not full', night(200, { extra: [] })],
    ['on a trial branch', night(200, { checks: 150, branch: 'trial' })],
  ])('compares nothing when the run in progress is %s', async (kind, current) => {
    if (kind === 'not full') current.jobs = [job('plan', 10, 'failure'), job('e2e', 0, 'skipped')];
    const r = await report(history(150), current);
    expect(r.code).toBe(0);
    expect(r.text).toContain('nothing compared');
    expect(r.warnings).toEqual([]);
  });

  it('lists no job the newest run no longer has', async () => {
    const nights = history(100, 6);
    nights.slice(1).forEach((n) => n.jobs.push(job('gone', 80)));
    const r = await report(nights);
    expect(r.row('checks')).toBeDefined();
    expect(r.row('gone')).toBeUndefined();
  });

  it('skips a job absent from a run rather than counting zero', async () => {
    const nights = history(100, 6);
    nights.filter((_, i) => i !== 1 && i !== 2).forEach((n) => n.jobs.push(job('build', 80)));
    const r = await report(nights);
    expect(r.row('build')).toBe('| build | 80 s | 80 s | 0 s (0%) |');
  });
});

describe('ci-timings, run as a command', () => {
  let result;
  beforeAll(() => {
    const env = { ...process.env, GITHUB_TOKEN: '', GH_TOKEN: '' };
    try {
      execFileSync(process.execPath, [fileURLToPath(new URL('./ci-timings.mjs', import.meta.url))], { env, encoding: 'utf8', stdio: 'pipe' });
      result = { status: 0, stderr: '' };
    } catch (err) {
      result = { status: err.status, stderr: err.stderr };
    }
  });

  it('runs main, and says what it needs without a token', () => {
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('GITHUB_TOKEN and GITHUB_REPOSITORY');
  });
});
