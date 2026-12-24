#!/usr/bin/env node
// QUAL-57: says when the full regression has become slower. Only full regressions are compared, because they run the
// full suite; a push run narrows to its diff. Each job's seconds and the run's wall time are read from the
// GitHub API for this run and the earlier full scheduled runs on main, and the median of the newest 3 is
// held against the median of up to 10 before them. Reporting only: a slower row is a warning, never a failure.
import fs from 'node:fs';
import { isEntry } from './is-entry.mjs';

const MAX_RUNS = 13;
const RECENT = 3;
const MIN_BASELINE = 3;
const SLOWER_PERCENT = 15;
const SLOWER_SECONDS = 20;
const REPORT_JOBS = new Set(['flake-report', 'narrowing-share', 'timing-report']);
const FAILED = new Set(['failure', 'cancelled', 'timed_out']);
const WALL = 'run wall time';

// A night skipped as unchanged still completes, with every e2e job skipped.
const isFull = (jobs) => jobs.some((j) => j.name.startsWith('e2e') && j.conclusion !== 'skipped');

// The successful jobs' seconds by name, plus the wall time when no measured job failed.
function measure(run, jobs) {
  const measured = jobs.filter((j) => !REPORT_JOBS.has(j.name));
  const passed = measured.filter((j) => j.conclusion === 'success');
  const seconds = (from, to) => (Date.parse(to) - Date.parse(from)) / 1000;
  const times = new Map(passed.map((j) => [j.name, seconds(j.started_at, j.completed_at)]));
  // A re-run moves run_started_at past the jobs it kept, so its wall time would read short.
  if (passed.length && !(run.run_attempt > 1) && !measured.some((j) => FAILED.has(j.conclusion))) {
    times.set(WALL, Math.max(...passed.map((j) => seconds(run.run_started_at, j.completed_at))));
  }
  return times;
}

// Newest first: the run in progress, then completed scheduled runs, until there are MAX_RUNS full ones.
async function collect(getJson, repo, currentId) {
  const base = `repos/${repo}/actions`;
  const runs = [];
  const add = async (run) => {
    const { jobs } = await getJson(`${base}/runs/${run.id}/jobs?per_page=100`);
    if (isFull(jobs)) runs.push(measure(run, jobs));
  };
  if (currentId) {
    const current = await getJson(`${base}/runs/${currentId}`);
    if (current.head_branch === 'main') await add(current);
    // Without tonight's own numbers, the table and warnings would only repeat last night's.
    if (!runs.length) return null;
  }
  const list = await getJson(`${base}/workflows/ci.yml/runs?branch=main&event=schedule&status=completed&per_page=100`);
  for (const run of list.workflow_runs) {
    if (runs.length === MAX_RUNS) break;
    if (String(run.id) !== String(currentId)) await add(run);
  }
  return runs;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// The rows are the newest run's jobs, so a removed job cannot keep warning. A run without a job adds
// nothing to its series.
function compare(runs) {
  const names = [...new Set([...(runs[0]?.keys() ?? []), WALL])].filter((name) => runs.some((times) => times.has(name)));
  names.sort((a, b) => (a === WALL) - (b === WALL) || a.localeCompare(b));
  return names.map((name) => {
    const values = runs.filter((times) => times.has(name)).map((times) => times.get(name));
    const recent = median(values.slice(0, RECENT));
    const before = values.slice(RECENT);
    if (before.length < MIN_BASELINE) return { name, recent };
    const baseline = median(before);
    const change = recent - baseline;
    // Multiplied out, so exactly 15% is not rounded into "more than".
    const slower = change * 100 > SLOWER_PERCENT * baseline && change > SLOWER_SECONDS;
    return { name, recent, baseline, change, slower };
  });
}

const secs = (n) => `${Math.round(n)} s`;

function changeText({ baseline, change, slower }) {
  if (baseline === undefined) return 'not enough history yet';
  const sign = change > 0 ? '+' : '';
  const percent = baseline ? Math.round((change / baseline) * 100) : 0;
  return `${sign}${secs(change)} (${sign}${percent}%)${slower ? ', slower' : ''}`;
}

function render(rows, count) {
  const lines = [
    `## CI timings over ${count} full regression runs`,
    '',
    `Recent is the median of the newest ${RECENT}, baseline the median of up to ${MAX_RUNS - RECENT} before them.`,
    '',
    '| Name | Baseline | Recent | Change |',
    '| --- | ---: | ---: | --- |',
    ...rows.map((r) => `| ${r.name} | ${r.baseline === undefined ? '-' : secs(r.baseline)} | ${secs(r.recent)} | ${changeText(r)} |`),
  ];
  return `${lines.join('\n')}\n`;
}

function fetchJson({ GITHUB_TOKEN: token, GITHUB_API_URL: api = 'https://api.github.com' }) {
  return async (path) => {
    const res = await fetch(`${api}/${path}`, { headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${path}`);
    return res.json();
  };
}

export async function main(argv = [], io = {}) {
  const { env = process.env, log = console.log, getJson = env.GITHUB_TOKEN && fetchJson(env) } = io;
  if (!getJson || !env.GITHUB_REPOSITORY) {
    console.error('ci-timings: GITHUB_TOKEN and GITHUB_REPOSITORY are required');
    return 1;
  }
  const runs = await collect(getJson, env.GITHUB_REPOSITORY, env.GITHUB_RUN_ID);
  if (!runs) {
    log('ci-timings: this run is not a full run on main, so nothing compared');
    return 0;
  }
  const rows = compare(runs);
  const table = render(rows, runs.length);
  if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, table);
  log(table);
  for (const r of rows.filter((row) => row.slower)) {
    log(`::warning title=CI is slower::${r.name} took ${secs(r.recent)}, up from ${secs(r.baseline)}`);
  }
  return 0;
}

if (isEntry(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
