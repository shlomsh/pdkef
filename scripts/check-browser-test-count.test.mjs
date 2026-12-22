import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { main, browserTestCount, browserTestTotal, compareBrowserTests, COLLECT_FLAGS } from './check-browser-test-count.mjs';
import { readRatchetLimits } from './ratchet-limits.mjs';

const script = fileURLToPath(new URL('./check-browser-test-count.mjs', import.meta.url));
const report = (over = {}) => ({ success: true, numTotalTests: 12, numPassedTests: 11, numPendingTests: 1, testResults: [{}], ...over });

describe('browserTestCount', () => {
  it('counts every test of the run, skipped ones too', () => {
    expect(browserTestCount(report())).toBe(12);
  });
  it('refuses a report that is not a full run', () => {
    expect(() => browserTestCount({})).toThrow('numTotalTests');
    expect(() => browserTestCount(report({ numTotalTests: 0 }))).toThrow('no browser tests');
    expect(() => browserTestCount(report({ success: false }))).toThrow('failed');
  });
});

describe('compareBrowserTests', () => {
  it('fails above the record, passes at it and below it', () => {
    expect(compareBrowserTests(12, 13)).toEqual({ failed: true, lowered: false });
    expect(compareBrowserTests(12, 12)).toEqual({ failed: false, lowered: false });
    expect(compareBrowserTests(12, 11)).toEqual({ failed: false, lowered: true });
  });
});

describe('browserTestTotal', () => {
  it('adds the shards up, and refuses one that failed', () => {
    expect(browserTestTotal([report({ numTotalTests: 7 }), report({ numTotalTests: 5 })])).toBe(12);
    expect(() => browserTestTotal([report(), report({ success: false })])).toThrow('failed');
    expect(() => browserTestTotal([])).toThrow('no report');
  });
});

describe('check-browser-test-count', () => {
  let dir = '';
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
  const run = (count) => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'browser-tests-'));
    const file = path.join(dir, 'report.json');
    fs.writeFileSync(file, JSON.stringify(report({ numTotalTests: count })));
    const out = [];
    const err = [];
    const code = main([file], { log: (l) => out.push(String(l)), err: (l) => err.push(String(l)) });
    return { code, out: [...out, ...err].join('\n') };
  };
  let cli;
  beforeAll(() => {
    const cliDir = fs.mkdtempSync(path.join(os.tmpdir(), 'browser-tests-cli-'));
    const file = path.join(cliDir, 'report.json');
    fs.writeFileSync(file, JSON.stringify(report({ numTotalTests: readRatchetLimits().browserTests.ci })));
    try {
      cli = { code: 0, out: execFileSync(process.execPath, [script, file], { encoding: 'utf8', stdio: 'pipe' }) };
    } catch (error) {
      cli = { code: error.status, out: String(error.stderr) };
    }
    fs.rmSync(cliDir, { recursive: true, force: true });
  });
  it('runs as a command', () => {
    expect(cli.code).toBe(0);
    expect(cli.out).toContain('browser test count: ok');
  });
  const recorded = () => readRatchetLimits().browserTests.ci;

  it('passes at the recorded count', () => {
    expect(run(recorded()).code).toBe(0);
  });
  it('fails one above it, naming both counts and the way down', () => {
    const { code, out } = run(recorded() + 1);
    expect(code).toBe(1);
    expect(out).toContain(`${recorded() + 1} browser tests`);
    expect(out).toContain(`record is ${recorded()}`);
    expect(out).toContain('The browser layer stays small');
  });
  it('says the record can be lowered, and writes nothing', () => {
    const before = recorded();
    const { code, out } = run(before - 1);
    expect(code).toBe(0);
    expect(out).toContain(`${before} -> ${before - 1}`);
    expect(recorded()).toBe(before);
  });
  it('fails without a report', () => {
    expect(() => main(['/nowhere/report.json'], { log: () => {}, err: () => {} })).toThrow();
  });
});

// check:push's half: the total comes from a collect-only run, so an over-record diff stops before the push.
describe('check-browser-test-count --collect', () => {
  const recorded = readRatchetLimits().browserTests.ci;
  const GRID = 'src/test/cross-tool/pageGridTools.browser.test.tsx';
  const file = (name, tests) => ({ name: path.join(process.cwd(), name), assertionResults: Array.from({ length: tests }, () => ({})) });
  const run = (collected, changed) => {
    const out = [];
    const io = { log: (l) => out.push(String(l)), err: (l) => out.push(String(l)), collect: () => collected };
    return { code: main(['--collect', ...changed], io), out: out.join('\n') };
  };

  it('fails a diff that adds one browser test, naming its file and the way down', () => {
    const { code, out } = run(report({ numTotalTests: recorded + 1, testResults: [file(GRID, 4), file('src/untouched.browser.test.ts', 9)] }), [GRID, 'src/shell/pageGrid/PageGrid.tsx']);
    expect(code).toBe(1);
    expect(out).toContain(`${recorded + 1} browser tests, the record is ${recorded}`);
    expect(out).toContain(`${GRID} (4)`);
    expect(out).toContain('Move 1 case to jsdom or plain logic');
    expect(out).not.toContain('untouched');
    expect(out).not.toContain('PageGrid.tsx');
  });
  it('passes a diff that removes as many as it adds', () => {
    expect(run(report({ numTotalTests: recorded, testResults: [file(GRID, 4)] }), [GRID]).code).toBe(0);
  });
  it('names what set the count off when the diff holds no browser test file', () => {
    const { code, out } = run(report({ numTotalTests: recorded + 2, testResults: [file(GRID, 5)] }), ['vitest.config.js']);
    expect(code).toBe(1);
    expect(out).toContain('vitest.config.js');
    expect(out).toContain('Move 2 cases');
  });
  it('refuses a collection that broke, whose count is short', () => {
    expect(() => run(report({ success: false, numTotalTests: 3 }), [GRID])).toThrow('failed');
  });

  // The whole check rests on this: the flags count every generated case and run no body.
  let collected;
  beforeAll(() => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'browser-tests-collect-'));
    const out = path.join(root, 'report.json');
    fs.writeFileSync(path.join(root, 'rows.test.mjs'), `
      const body = () => { throw new Error('a body ran'); };
      it('plain', body);
      it.each([1, 2, 3])('row %i', body);
      for (const n of [1, 2]) it('loop ' + n, body);
    `);
    execFileSync('npx', ['vitest', 'run', '--root', root, '--globals', ...COLLECT_FLAGS, '--reporter=json', `--outputFile.json=${out}`], { stdio: 'pipe' });
    collected = JSON.parse(fs.readFileSync(out, 'utf8'));
    fs.rmSync(root, { recursive: true, force: true });
  }, 60_000);
  it('counts each it.each row and each looped test, and runs none of them', () => {
    expect(browserTestCount(collected)).toBe(6);
    expect(collected.numPassedTests).toBe(0);
  });
});
