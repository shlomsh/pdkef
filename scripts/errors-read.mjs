// Prints the anonymous error counts (DEBT-17): npm run errors:read -- [--days 7] [--history 14]
// --days is the window the tables count; --history (default 14, never less than --days) is how far back
// first-seen and the per-tool baseline look (DEBT-36). The output leads with "Needs attention".
// Env comes from process.env, else .env.local (written by `vercel env pull`).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { stopLines } from './errors-stops.mjs';
import { fileURLToPath } from 'node:url';
import { sampleLines } from './errors-frames.mjs';
import { driveSaveLines, funnelLines, perfLines, sumUsage } from './errors-funnel.mjs';
import { addUntraced, failuresByBuild, fingerprintHistory, pageStartsByTool, parseDayReplies, sliceWindow, toolRates, untracedTools } from './errors-insights.mjs';
import { unreachableFixes, validateRegistry } from './errors-known.mjs';
import { renderTriage, triage } from './errors-triage.mjs';
import { isEntry } from './is-entry.mjs';

// The one git door for the stale-tab note: repo root, short timeout; failures are caught by the caller.
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const runGit = (args) => execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] });

function envFromFile(cwd) {
  try {
    const out = {};
    for (const line of readFileSync(path.join(cwd, '.env.local'), 'utf8').split('\n')) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*"?([^"\r\n]*)"?\s*$/.exec(line);
      if (m) out[m[1]] = m[2];
    }
    return out;
  } catch {
    return {};
  }
}

// Mirror DAILY_CAP and USAGE_DAILY_CAP in src/site-lib/errorReportStore.ts (a script cannot import TS).
const DAILY_CAP = 1000;
const USAGE_DAILY_CAP = 2400;
// Mirror REJECTS_DAILY_CAP in src/site-lib/errorReportStore.ts too.
const REJECTS_DAILY_CAP = 200;

// Sums `field -> count` hashes over the window, biggest first.
function sumCounts(results) {
  const sums = new Map();
  for (const result of results) {
    for (let n = 0; n + 1 < (result?.length ?? 0); n += 2) sums.set(result[n], (sums.get(result[n]) ?? 0) + (Number(result[n + 1]) || 0));
  }
  return [...sums].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

// Maintenance events: events:<day> holds `name|outcome|detail...|engine` -> count.
function sumEvents(results) {
  const sums = new Map();
  for (const result of results) {
    for (let n = 0; n + 1 < (result?.length ?? 0); n += 2) {
      sums.set(result[n], (sums.get(result[n]) ?? 0) + Number(result[n + 1]));
    }
  }
  return [...sums]
    .sort((a, b) => b[1] - a[1])
    .map(([field, count]) => {
      const parts = field.split('|');
      const [name, outcome] = parts;
      const engine = parts.length > 2 ? parts[parts.length - 1] : '';
      return [count, name, outcome ?? '', parts.slice(2, -1).join(' '), engine];
    });
}

// Everything printed after the count table, in order.
function printSections({ dropReplies, rejectReplies, eventReplies, usageReplies, fetched, allKeys, perDay, days }, log) {
  log('\nReports not sent (drop records)');
  const dropRows = sumCounts(dropReplies.map((r) => r.result));
  if (dropRows.length) {
    // cause (DEBT-57) is last; a record stored before it has none.
    log('count | area | step | reason | type | name | build | engine | cause');
    for (const [field, count] of dropRows) log(`${count} | ${field.split('|').join(' | ')}`);
  } else log(`(none in the last ${days} days)`);
  log('\nRejected by the endpoint');
  const rejectRows = sumCounts(rejectReplies.map((r) => r.result));
  if (rejectRows.length) {
    log('count | reason | engine');
    for (const [field, count] of rejectRows) log(`${count} | ${field.split('|').join(' | ')}`);
  } else log(`(none in the last ${days} days)`);

  log('\nMaintenance events');
  const eventRows = sumEvents(eventReplies.map((r) => r.result));
  if (eventRows.length) {
    log('count | event | outcome | detail | engine');
    for (const row of eventRows) log(row.join(' | '));
  } else log('(none)');

  log('\nTool usage');
  const usageRows = sumUsage(usageReplies.map((r) => r.result));
  if (usageRows.length) {
    log('tool | viewed | accepted | first edit | started | ready | failed | ready/accepted');
    for (const row of usageRows) log(row.join(' | '));
  } else log('(none)');
  const funnel = funnelLines(usageReplies.map((r) => r.result));
  if (funnel.length) {
    log('\nFunnel (page loads)');
    for (const line of funnel) log(line);
  }
  // MEM-45: today against yesterday, whatever --days says; days 0 and 1 of the history are always read.
  const perf = perfLines(fetched[allKeys.length * 3]?.result, fetched[allKeys.length * 3 + 1]?.result);
  if (perf.length) {
    log('\nHow it feels (MEM-45)');
    for (const line of perf) log(line);
  }
  const driveLines = driveSaveLines(usageReplies.map((r) => r.result));
  if (driveLines.length) {
    log('\nSave to Google Drive (pilot)');
    for (const line of driveLines) log(line);
  }
  const startLines = pageStartsByTool(perDay, days);
  if (startLines.length) {
    log('\nHow page loads that opened a file started');
    for (const line of startLines) log(line);
  }
  const buildLines = failuresByBuild(perDay, days);
  if (buildLines.length) {
    log('\nFailures by build');
    for (const line of buildLines) log(line);
  }
}

export async function main(argv = [], { cwd = process.cwd(), env = process.env, log = console.log, err = console.error } = {}) {
  const merged = { ...envFromFile(cwd), ...env };
  const url = merged.KV_REST_API_URL || merged.UPSTASH_REDIS_REST_URL;
  const token = merged.KV_REST_API_TOKEN || merged.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) {
    err('Missing KV_REST_API_URL/KV_REST_API_TOKEN: run `vercel env pull .env.local` first.');
    return 1;
  }

  const i = argv.indexOf('--days');
  const days = Math.max(1, Number(i > -1 ? argv[i + 1] : 7) || 7);
  const h = argv.indexOf('--history');
  const history = Math.max(days, Number(h > -1 ? argv[h + 1] : 14) || 14);
  const allKeys = Array.from({ length: history }, (_, n) =>
    new Date(Date.now() - n * 864e5).toISOString().slice(0, 10),
  );

  const res = await fetch(`${url.replace(/\/+$/, '')}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify([
      ...allKeys.flatMap((d) => [['HGETALL', `errors:${d}`], ['HGETALL', `errors:sample:${d}`]]),
      ...allKeys.map((d) => ['HGETALL', `events:${d}`]),
      ...allKeys.map((d) => ['HGETALL', `usage:${d}`]),
      ...allKeys.map((d) => ['GET', `errors:total:${d}`]),
      ...allKeys.map((d) => ['GET', `usage:total:${d}`]),
      ...allKeys.map((d) => ['HGETALL', `drops:${d}`]),
      ...allKeys.map((d) => ['HGETALL', `rejects:${d}`]),
      ...allKeys.map((d) => ['GET', `rejects:total:${d}`]),
    ]),
  });
  if (!res.ok) {
    err(`Store answered ${res.status}.`);
    return 1;
  }

  // HGETALL returns a flat [field, value, field, value, ...] array. Replies come
  // in pairs per day: counts, then samples (newest day first, so the first sample seen wins).
  const rows = new Map();
  const samples = new Map();
  const fetched = await res.json();
  // Everything below the tables reads the window only; first-seen and the baseline read all `history` days.
  const perDay = parseDayReplies(fetched, allKeys);
  const keys = allKeys.slice(0, days);
  const replies = sliceWindow(fetched, history, days);
  const eventReplies = replies.slice(keys.length * 2, keys.length * 3);
  const usageReplies = replies.slice(keys.length * 3, keys.length * 4);
  const errorTotals = replies.slice(keys.length * 4, keys.length * 5).map((r) => Number(r?.result) || 0);
  const usageTotals = replies.slice(keys.length * 5, keys.length * 6).map((r) => Number(r?.result) || 0);
  const dropReplies = replies.slice(keys.length * 6, keys.length * 7);
  const rejectReplies = replies.slice(keys.length * 7, keys.length * 8);
  const rejectTotals = replies.slice(keys.length * 8, keys.length * 9).map((r) => Number(r?.result) || 0);
  replies.slice(0, keys.length * 2).forEach(({ result }, idx) => {
    const isSample = idx % 2 === 1;
    for (let n = 0; n + 1 < (result?.length ?? 0); n += 2) {
      const field = result[n];
      if (isSample) {
        if (!samples.has(field)) samples.set(field, result[n + 1]);
      } else rows.set(field, (rows.get(field) ?? 0) + Number(result[n + 1]));
    }
  });
  const table = [...rows].sort((a, b) => b[1] - a[1]);

  // Anything that makes this read incomplete is said before the verdict, so "nothing needs attention" is never an
  // all-clear by accident: a store that answered with errors or too little, or a day that hit its cap.
  const problems = [];
  const badReplies = Array.isArray(fetched) ? fetched.filter((r) => !r || r.error !== undefined).length : 0;
  if (!Array.isArray(fetched) || badReplies || fetched.length < allKeys.length * 9) {
    problems.push(`WARNING: the store returned errors or too little (${badReplies} bad of ${Array.isArray(fetched) ? fetched.length : 0} replies, ${allKeys.length * 9} expected), so this read is incomplete`);
  }
  // The total is the INCR count, so a day past the cap reads above it; later events that day went uncounted.
  keys.forEach((day, n) => {
    if (errorTotals[n] > DAILY_CAP) problems.push(`WARNING: ${day} reached the daily cap of ${DAILY_CAP} error reports and Sign events; later ones that day were not counted`);
    if (usageTotals[n] > USAGE_DAILY_CAP) problems.push(`WARNING: ${day} reached the daily cap of ${USAGE_DAILY_CAP} tool usage events; later ones that day were not counted`);
    if (rejectTotals[n] > REJECTS_DAILY_CAP) problems.push(`WARNING: ${day} reached the daily cap of ${REJECTS_DAILY_CAP} endpoint rejects; later ones that day were not counted`);
  });
  for (const line of problems) log(line);

  // The verdict first (DEBT-36). Builds are looked up in git, so bring origin up to date, but only when there is
  // something to look up; offline or failing, the verdicts degrade to "unverifiable", never an error.
  if (table.length && !env.ERRORS_READ_OFFLINE) {
    try {
      execFileSync('git', ['fetch', '-q', 'origin'], { cwd: repoRoot, timeout: 20000, stdio: 'ignore' });
    } catch {
      // expected: offline or no remote; verdicts that need git then say they could not tell
    }
  }
  // The registry as origin/main has it, so a shared checkout that lags does not make known crashes read as new;
  // the working-tree file is the fallback.
  const REGISTRY = 'docs/error-known-items.json';
  let knownItems = [];
  try {
    let text;
    try {
      text = runGit(['show', `origin/main:${REGISTRY}`]);
    } catch {
      // expected: no origin/main here, read the working tree instead
      text = readFileSync(path.join(repoRoot, REGISTRY), 'utf8');
    }
    knownItems = JSON.parse(text);
    const invalid = validateRegistry(knownItems);
    if (invalid.length) {
      log(`${REGISTRY} is invalid, treating every report as unknown: ${invalid.join('; ')}`);
      knownItems = [];
    }
  } catch (error) {
    log(`${REGISTRY} could not be read (${error.message}); treating every report as unknown`);
  }
  for (const { id, fixedIn } of unreachableFixes(knownItems, runGit)) {
    log(`WARNING known item ${id}: fix commit ${fixedIn} is not on origin/main, so its reports read as old tabs; point fixedIn at main's commit (DEBT-83)`);
  }
  const verdicts = triage({ table, samples, history: fingerprintHistory(perDay, days), entries: knownItems, run: runGit });
  for (const line of addUntraced(renderTriage(verdicts, toolRates(perDay, days)), untracedTools(perDay, days))) log(line);
  log(`(window ${days} day${days === 1 ? '' : 's'}, history ${history}; today is a partial UTC day; a fingerprint includes its chunk hash, so a rebuilt chunk reads as a new one)\n`);
  const verdictByField = new Map([...verdicts.needs, ...verdicts.known].map((item) => [item.field, item.verdict]));

  log('count | area | name | frame | step | engine');
  for (const [field, count] of table) {
    log(`${count} | ${field.split('|').join(' | ')}`);
    const verdict = verdictByField.get(field);
    if (verdict) log(`    verdict: ${verdict.category} (${verdict.reason})${verdict.ticket ? ` ${verdict.ticket}` : ''}`);
    let sample = null;
    try {
      sample = JSON.parse(samples.get(field) ?? 'null');
    } catch {}
    if (!sample) continue;
    for (const line of sampleLines(sample, runGit)) log(line);
  }
  if (!table.length) log(`(no reports in the last ${days} days)`);

  log('\nWhere things stopped');
  for (const line of stopLines(table, samples, days)) log(line);

  printSections({ dropReplies, rejectReplies, eventReplies, usageReplies, fetched, allKeys, perDay, days }, log);
  return 0;
}

if (isEntry(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
