#!/usr/bin/env node
// LAND-04: the number of tests the `browser` project runs is a ratchet that only shrinks, recorded as
// "browserTests": { "ci": N } in scripts/ratchet-limits.json. The input is the JSON report of a full
// `vitest run --project=browser`, since `vitest list` undercounts generated tests. A drop passes
// and prints the new record; nothing is written, as a filtered run would lower it. check-ratchet-raises
// refuses a raise.
//
//   npx vitest run --project=browser --reporter=default --reporter=json --outputFile.json=test-results/browser.json
//   node scripts/check-browser-test-count.mjs test-results/browser.json   (or one report per shard)
//
// check:push asks the same question before the push, without running a test (COLLECT_FLAGS, 5s on an idle machine):
//   node scripts/check-browser-test-count.mjs --collect <changed file>...
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readRatchetLimits } from './ratchet-limits.mjs';
import { isEntry } from './is-entry.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BROWSER_TEST = /\.browser\.test\.[jt]sx?$/;

// No test name matches `(?!)`, so vitest loads every file, which makes each it.each row and looped test, and runs no body.
const COLLECT_FLAGS = ['-t', '(?!)'];

// Pure: tests in a vitest JSON report, skipped ones included.
export function browserTestCount(report) {
  if (typeof report?.numTotalTests !== 'number') throw new Error('the report has no numTotalTests');
  if (report.numTotalTests === 0) throw new Error('the report has no browser tests');
  if (report.success !== true) throw new Error('the browser run failed, so its count may be short');
  return report.numTotalTests;
}

// Pure: the same over one report per shard.
export function browserTestTotal(reports) {
  if (reports.length === 0) throw new Error('no report given');
  return reports.reduce((sum, report) => sum + browserTestCount(report), 0);
}

// Pure: failed when the count rose past the record; lowered when it fell below it.
export function compareBrowserTests(recorded, current) {
  return { failed: current > recorded, lowered: current < recorded };
}

// The report of a browser run that loads every test file and runs no test. The exit code matters as much
// as the report: when a browser does not start, vitest exits 1 but writes `success: true` and a short count.
function collectBrowserTests(spawn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'browser-test-count-'));
  try {
    const file = path.join(dir, 'report.json');
    const args = ['vitest', 'run', '--project=browser', ...COLLECT_FLAGS, '--reporter=default', '--reporter=json', `--outputFile.json=${file}`];
    const { error, status } = spawn('npx', args, { cwd: ROOT, stdio: 'inherit' });
    if (error) throw error;
    if (status !== 0) throw new Error(`the browser tests did not all load (vitest exit ${status}), so their count may be short`);
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// Pure: the changed browser test files with their counts, or every changed file when none is one.
function describeChange(report, changed) {
  const tests = new Map();
  for (const { name, assertionResults } of report.testResults) {
    const file = path.relative(ROOT, name);
    tests.set(file, (tests.get(file) ?? 0) + assertionResults.length); // one entry per browser instance that runs it
  }
  const browserFiles = changed.filter((file) => BROWSER_TEST.test(file) && tests.has(file));
  if (browserFiles.length === 0) return `This diff touches no browser test file that still exists, only: ${changed.join(', ')}.`;
  return `Browser test files this diff touches: ${browserFiles.map((file) => `${file} (${tests.get(file)})`).join(', ')}.`;
}

function mainCollect(changed, { log, err, spawn }) {
  const report = collectBrowserTests(spawn);
  const current = browserTestCount(report);
  const recorded = readRatchetLimits().browserTests.ci;
  if (!compareBrowserTests(recorded, current).failed) {
    log(`browser test count: ok (${current}, record ${recorded}).`);
    return 0;
  }
  const over = current - recorded;
  err(`browser test count: ${current} browser tests, the record is ${recorded}, so CI would refuse this push. ${describeChange(report, changed)} Move ${over} case${over === 1 ? '' : 's'} to jsdom or plain logic instead of raising the record (docs/landmines/no-test-doubles.md, "The browser layer stays small").`);
  return 1;
}

export function main(files, { log = console.log, err = console.error, spawn = spawnSync } = {}) {
  if (files[0] === '--collect') return mainCollect(files.slice(1), { log, err, spawn });
  if (files.length === 0) throw new Error('usage: node scripts/check-browser-test-count.mjs <vitest json report>...');
  const current = browserTestTotal(files.map((file) => JSON.parse(fs.readFileSync(file, 'utf8'))));
  const limits = readRatchetLimits();
  const recorded = limits.browserTests.ci;
  const { failed, lowered } = compareBrowserTests(recorded, current);
  if (failed) {
    err(`browser test count: ${current} browser tests, the record is ${recorded}. Move one to jsdom or Node instead of raising the record (docs/landmines/no-test-doubles.md, "The browser layer stays small").`);
    return 1;
  }
  if (lowered) log(`browser test count: lower browserTests.ci in scripts/ratchet-limits.json, ${recorded} -> ${current}.`);
  log(`browser test count: ok (${current}, record ${recorded}).`);
  return 0;
}

if (isEntry(import.meta.url)) {
  process.exit(main(process.argv.slice(2)));
}
