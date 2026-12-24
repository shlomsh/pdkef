#!/usr/bin/env node
// Lists the tests CI failed without a reason in the code, from every failed or re-run ci.yml run of the last
// N days: unit, browser and Playwright. The full-regression flake-report.mjs reads only Playwright's JSON, so it never
// sees a unit test. Reads GitHub through `gh api` and changes nothing.
//
//   node scripts/flake-sweep.mjs [--days 8] [--repo shlomsh/pdkef] [--logs <dir to keep the raw logs in>]
//
// flake:   the same commit passed: another attempt of the job got as far as its tests and did not fail this one,
//          or a retry passed it.
// suspect: the next main run that got as far as its tests did not fail it, and the commits between touch neither
//          the test nor its tool. CI runs only what a push reaches, so that run may have skipped the test: read it.
// change:  the rest. A guard or a regression doing its work, most of the time.
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { parseReport } from './flake-report.mjs';
import { isEntry } from './is-entry.mjs';

const PARALLEL = 10;
const PERF_REPORT = 'playwright-json-product-perf';
const OUTSIDE = '(outside a test)';
const FAILED = new Set(['failure', 'timed_out']);
const RANK = ['flake', 'suspect', 'change'];

// eslint-disable-next-line no-control-regex -- ANSI colours are control characters
const clean = (line) => line.replace(/^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z /, '').replace(/\x1b\[[0-9;]*m/g, '').trimEnd();

/** The tests one job's log says failed: [{ file, title, error }]. Empty when the job failed outside a test. */
export function parseJobLog(text) {
  const lines = text.split('\n').map(clean);
  const found = new Map();
  lines.forEach((line, i) => {
    const pw = line.match(/^\s+\d+\) \[[\w-]+\] › (\S+?):\d+:\d+ › (.*?)\s*─*$/);
    const unit = line.match(/^\s*FAIL\s+(?:\|?\s*[\w() ]+?\s*\|?\s+)?(\S+\.test\.\w+)(?: > (.*))?$/);
    // A rejection nobody caught fails the run with every test green, so it has no FAIL line.
    const stray = line.match(/^This error originated in "([^"]+)" test file/);
    let entry;
    if (pw) entry = { file: pw[1], title: pw[2] };
    else if (unit) entry = { file: unit[1], title: unit[2] ?? '(whole file)' };
    else if (stray) entry = { file: stray[1], title: '(unhandled error)' };
    else return;
    const key = `${entry.file} > ${entry.title}`;
    if (found.has(key)) return;
    const around = stray ? lines.slice(Math.max(0, i - 8), i) : lines.slice(i + 1, i + 30);
    const error = around.map((l) => l.trim()).find((l) => /(Error|Exception)\b.*:|exceeded|timed out/.test(l)) ?? '';
    found.set(key, { ...entry, error: error.slice(0, 200) });
  });
  return [...found.values()];
}

// The tool a test belongs to, or the test's own folder.
const areaOf = (file) => file.match(/^src\/tools\/[\w-]+\//)?.[0] ?? `${path.posix.dirname(file)}/`;

// A test can move to another shard between commits, so runs are compared by the job without its shard number.
const familyOf = (job) => job.replace(/ \(\d+\)$/, '');

/**
 * failures: [{ runId, attempt, job, file, title }]; jobs: every attempt's [{ run_id, run_attempt, name, conclusion }];
 * mainRuns: completed main runs, oldest first; changedFiles(shaA, shaB): paths, or null when git cannot say.
 */
export function classify(failures, { jobs, mainRuns, changedFiles }) {
  const keyOf = (f) => `${f.file} > ${f.title}`;
  const failedIn = new Set(failures.map((f) => `${f.runId}#${f.attempt}#${keyOf(f)}`));
  const failedRun = new Set(failures.map((f) => `${f.runId}#${keyOf(f)}`));
  // An attempt that died at install or left no readable log says nothing about a test.
  const reachedTests = new Set(failures.filter((f) => f.file !== OUTSIDE).flatMap((f) => [`${f.runId}#${familyOf(f.job)}`, `${f.runId}#${f.attempt}#${f.job}`]));
  const verdict = (f) => {
    if (f.retried) return 'flake';
    const other = jobs.some((j) => j.run_id === f.runId && j.name === f.job && j.run_attempt !== f.attempt
      && (j.conclusion === 'success' || reachedTests.has(`${j.run_id}#${j.run_attempt}#${j.name}`)) && !failedIn.has(`${f.runId}#${j.run_attempt}#${keyOf(f)}`));
    if (other) return 'flake';
    const at = mainRuns.findIndex((r) => r.id === f.runId);
    const next = at === -1 ? undefined : mainRuns.slice(at + 1).find((r) => r.conclusion === 'success' || reachedTests.has(`${r.id}#${familyOf(f.job)}`));
    if (!next || failedRun.has(`${next.id}#${keyOf(f)}`)) return 'change';
    const changed = changedFiles(mainRuns[at].head_sha, next.head_sha);
    return changed?.some((p) => p.startsWith(areaOf(f.file))) ? 'change' : 'suspect';
  };
  const rows = new Map();
  for (const f of failures) {
    const row = rows.get(keyOf(f)) ?? { file: f.file, title: f.title, verdict: 'change', failures: [] };
    const v = verdict(f);
    if (RANK.indexOf(v) < RANK.indexOf(row.verdict)) row.verdict = v;
    row.failures.push({ ...f, verdict: v });
    rows.set(keyOf(f), row);
  }
  return [...rows.values()].sort((a, b) =>
    RANK.indexOf(a.verdict) - RANK.indexOf(b.verdict) || b.failures.length - a.failures.length || a.file.localeCompare(b.file));
}

export function renderSweep(rows, { days, runs, repo, unread = 0 }) {
  const out = [`## Flakes in the last ${days} days`, '', `${runs} ci.yml runs read.`, ''];
  if (unread) out.push(`**${unread} job logs could not be read, so this list may be short.**`, '');
  for (const verdict of RANK) {
    const list = rows.filter((r) => r.verdict === verdict);
    out.push(`### ${verdict} (${list.length})`, '');
    for (const row of list) {
      out.push(`- \`${row.file}\` > ${row.title} (${row.failures.length})`);
      for (const f of row.failures) {
        out.push(`  - ${f.at.slice(0, 16)} ${f.job}, attempt ${f.attempt}, ${f.verdict}: ${f.error || 'no error line found'} (https://github.com/${repo}/actions/runs/${f.runId})`);
      }
    }
    if (list.length) out.push('');
  }
  return out.join('\n');
}

const run = promisify(execFile);
const api = async (route, encoding = 'utf8') => (await run('gh', ['api', route], { encoding, maxBuffer: 256 * 1024 * 1024 })).stdout;

async function pool(items, work) {
  const queue = [...items];
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    while (queue.length) await work(queue.shift());
  }));
}

async function pages(route, field) {
  const all = [];
  for (let page = 1; ; page += 1) {
    const list = JSON.parse(await api(`${route}${route.includes('?') ? '&' : '?'}per_page=100&page=${page}`))[field];
    all.push(...list);
    if (list.length < 100) return all;
  }
}

// The perf project is the only one with a retry, so a pass on retry leaves its job green: read its report.
async function retriedIn(repo, runs) {
  const found = [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flake-sweep-'));
  await pool(runs, async (r) => {
    const artifacts = await pages(`repos/${repo}/actions/runs/${r.id}/artifacts?name=${PERF_REPORT}`, 'artifacts');
    for (const a of artifacts.filter((x) => !x.expired)) {
      const zip = path.join(dir, `${a.id}.zip`);
      fs.writeFileSync(zip, await api(`repos/${repo}/actions/artifacts/${a.id}/zip`, 'buffer'));
      const report = JSON.parse(execFileSync('unzip', ['-p', zip, '*.json'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));
      for (const { key, results } of parseReport(report)) {
        if (!results.some((x) => x.retry > 0 && x.status === 'passed')) continue;
        const [file, title] = key.replace(/ \[[\w-]*\]$/, '').split(/ > (.*)/s);
        found.push({ runId: r.id, attempt: r.run_attempt, job: 'e2e-perf', at: r.created_at, file, title, retried: true, error: 'passed on retry' });
      }
    }
  });
  fs.rmSync(dir, { recursive: true });
  return found;
}

function gitChanges(a, b) {
  try {
    return execFileSync('git', ['diff', '--name-only', a, b], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').filter(Boolean);
  } catch {
    // expected: a shallow clone, or a commit that left the history
    return null;
  }
}

async function main(argv) {
  const arg = (name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback);
  const days = Number(arg('--days', '8'));
  const repo = arg('--repo', 'shlomsh/pdkef');
  const logs = arg('--logs', '');
  if (logs) fs.mkdirSync(logs, { recursive: true });
  const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const runs = (await pages(`repos/${repo}/actions/workflows/ci.yml/runs?status=completed&created=%3E%3D${since}`, 'workflow_runs'))
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  const jobs = [];
  await pool(runs.filter((r) => FAILED.has(r.conclusion) || r.run_attempt > 1), async (r) => {
    jobs.push(...await pages(`repos/${repo}/actions/runs/${r.id}/jobs?filter=all`, 'jobs'));
  });
  const failures = [];
  let unread = 0;
  await pool(jobs.filter((j) => FAILED.has(j.conclusion) && !j.name.startsWith('ci-green')), async (j) => {
    let text = '';
    try {
      text = await api(`repos/${repo}/actions/jobs/${j.id}/logs`);
    } catch {
      unread += 1;
    }
    if (logs) fs.writeFileSync(path.join(logs, `${j.id}.log`), text);
    const tests = parseJobLog(text);
    const step = j.steps?.find((s) => s.conclusion === 'failure')?.name ?? 'no step';
    if (!tests.length) tests.push({ file: OUTSIDE, title: `${familyOf(j.name)}: ${step}`, error: '' });
    for (const t of tests) failures.push({ ...t, runId: j.run_id, attempt: j.run_attempt, job: j.name, at: j.started_at });
  });
  failures.push(...await retriedIn(repo, runs));
  failures.sort((a, b) => a.at.localeCompare(b.at));
  const mainRuns = runs.filter((r) => r.head_branch === 'main');
  console.log(renderSweep(classify(failures, { jobs, mainRuns, changedFiles: gitChanges }), { days, runs: runs.length, repo, unread }));
}

if (isEntry(import.meta.url)) await main(process.argv.slice(2));
