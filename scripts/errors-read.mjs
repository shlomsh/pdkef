// Prints the anonymous usage, maintenance and reject counts: npm run errors:read -- [--days 7] [--history 14]
// --days is the window the tables count; --history (default 14, never less than --days) is how far back
// the per-tool baseline looks. Errors themselves are read in the analytics host's error tracking (PDK-147).
// Env comes from process.env, else .env.local (written by `vercel env pull`).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { driveSaveLines, funnelLines, perfLines, sumUsage } from './errors-funnel.mjs';
import { BLOCKS, failuresByBuild, pageStartsByTool, parseDayReplies, sliceWindow, toolRates } from './errors-insights.mjs';
import { isEntry } from './is-entry.mjs';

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

// Mirror DAILY_CAP (it caps maintenance events now) and USAGE_DAILY_CAP in src/site-lib/errorReportStore.ts (a script cannot import TS).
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
function printSections({ rejectReplies, eventReplies, usageReplies, fetched, allKeys, perDay, days }, log) {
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
  const perf = perfLines(fetched[allKeys.length]?.result, fetched[allKeys.length + 1]?.result);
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
      ...allKeys.map((d) => ['HGETALL', `events:${d}`]),
      ...allKeys.map((d) => ['HGETALL', `usage:${d}`]),
      ...allKeys.map((d) => ['GET', `errors:total:${d}`]),
      ...allKeys.map((d) => ['GET', `usage:total:${d}`]),
      ...allKeys.map((d) => ['HGETALL', `rejects:${d}`]),
      ...allKeys.map((d) => ['GET', `rejects:total:${d}`]),
    ]),
  });
  if (!res.ok) {
    err(`Store answered ${res.status}.`);
    return 1;
  }

  // HGETALL returns a flat [field, value, field, value, ...] array; one reply per day in each block.
  const fetched = await res.json();
  // Everything below reads the window only; the per-tool baseline reads all `history` days.
  const perDay = parseDayReplies(fetched, allKeys);
  const keys = allKeys.slice(0, days);
  const replies = sliceWindow(fetched, history, days);
  const eventReplies = replies.slice(0, keys.length);
  const usageReplies = replies.slice(keys.length, keys.length * 2);
  const maintenanceTotals = replies.slice(keys.length * 2, keys.length * 3).map((r) => Number(r?.result) || 0);
  const usageTotals = replies.slice(keys.length * 3, keys.length * 4).map((r) => Number(r?.result) || 0);
  const rejectReplies = replies.slice(keys.length * 4, keys.length * 5);
  const rejectTotals = replies.slice(keys.length * 5, keys.length * 6).map((r) => Number(r?.result) || 0);

  // Anything that makes this read incomplete is said first, so a quiet read is never an all-clear by accident:
  // a store that answered with errors or too little, or a day that hit its cap.
  const problems = [];
  const badReplies = Array.isArray(fetched) ? fetched.filter((r) => !r || r.error !== undefined).length : 0;
  if (!Array.isArray(fetched) || badReplies || fetched.length < allKeys.length * BLOCKS) {
    problems.push(`WARNING: the store returned errors or too little (${badReplies} bad of ${Array.isArray(fetched) ? fetched.length : 0} replies, ${allKeys.length * BLOCKS} expected), so this read is incomplete`);
  }
  // The total is the INCR count, so a day past the cap reads above it; later events that day went uncounted.
  keys.forEach((day, n) => {
    if (maintenanceTotals[n] > DAILY_CAP) problems.push(`WARNING: ${day} reached the daily cap of ${DAILY_CAP} maintenance events; later ones that day were not counted`);
    if (usageTotals[n] > USAGE_DAILY_CAP) problems.push(`WARNING: ${day} reached the daily cap of ${USAGE_DAILY_CAP} tool usage events; later ones that day were not counted`);
    if (rejectTotals[n] > REJECTS_DAILY_CAP) problems.push(`WARNING: ${day} reached the daily cap of ${REJECTS_DAILY_CAP} endpoint rejects; later ones that day were not counted`);
  });
  log('Errors are read in error tracking on the analytics host (since PDK-147); this report covers usage, maintenance and rejects.');
  for (const line of problems) log(line);
  const rising = toolRates(perDay, days).filter((r) => r.flag);
  if (rising.length) {
    log('\nTools failing more than usual');
    for (const r of rising) log(`  RISING  ${r.tool}: ${r.why}`);
  }

  printSections({ rejectReplies, eventReplies, usageReplies, fetched, allKeys, perDay, days }, log);
  return 0;
}

if (isEntry(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
