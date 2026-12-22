import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { main, browserTestCount, browserTestTotal, compareBrowserTests } from './check-browser-test-count.mjs';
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

// check:push's half: the total comes from a run that loads every file and runs no test, so an over-record
// diff stops before the push. `spawn` is the seam, so the real command line and its exit code are covered.
describe('check-browser-test-count --collect', () => {
  const recorded = readRatchetLimits().browserTests.ci;
  const GRID = 'src/test/cross-tool/pageGridTools.browser.test.tsx';
  const file = (name, tests) => ({ name: path.join(process.cwd(), name), assertionResults: Array.from({ length: tests }, () => ({})) });
  const run = (changed, spawn) => {
    const out = [];
    const code = main(['--collect', ...changed], { log: (l) => out.push(String(l)), err: (l) => out.push(String(l)), spawn });
    return { code, out: out.join('\n') };
  };
  const reportPath = (args) => args.find((arg) => arg.startsWith('--outputFile.json=')).split('=')[1];
  const vitestWrites = (over, status = 0) => (_command, args) => {
    fs.writeFileSync(reportPath(args), JSON.stringify(report(over)));
    return { status };
  };

  it('fails a diff that adds one browser test, naming its file and the way down', () => {
    const { code, out } = run([GRID, 'src/shell/pageGrid/PageGrid.tsx'], vitestWrites({ numTotalTests: recorded + 1, testResults: [file(GRID, 4), file('src/untouched.browser.test.ts', 9)] }));
    expect(code).toBe(1);
    expect(out).toContain(`${recorded + 1} browser tests, the record is ${recorded}`);
    expect(out).toContain(`${GRID} (4)`);
    expect(out).toContain('Move 1 case to jsdom or plain logic');
    expect(out).not.toContain('untouched');
    expect(out).not.toContain('PageGrid.tsx');
  });
  it('passes a diff that removes as many as it adds', () => {
    expect(run([GRID], vitestWrites({ numTotalTests: recorded, testResults: [file(GRID, 4)] })).code).toBe(0);
  });
  it('adds up a file that two browser instances run', () => {
    const { out } = run([GRID], vitestWrites({ numTotalTests: recorded + 2, testResults: [file(GRID, 2), file(GRID, 2)] }));
    expect(out).toContain(`${GRID} (4)`);
  });
  it('names what set the count off when the diff holds no browser test file', () => {
    const { code, out } = run(['vitest.config.js'], vitestWrites({ numTotalTests: recorded + 2, testResults: [file(GRID, 5)] }));
    expect(code).toBe(1);
    expect(out).toContain('vitest.config.js');
    expect(out).toContain('Move 2 cases');
  });
  it('refuses a short count: a browser that did not start exits 1 while its report still says success', () => {
    expect(() => run([GRID], vitestWrites({ success: true, numTotalTests: recorded - 6 }, 1))).toThrow('exit 1');
    expect(() => run([GRID], vitestWrites({ success: false, numTotalTests: 3 }))).toThrow('failed');
  });
  it('refuses a run that never started or left no report', () => {
    expect(() => run([GRID], () => ({ status: null, error: new Error('spawn npx ENOENT') }))).toThrow('ENOENT');
    expect(() => run([GRID], () => ({ status: 0 }))).toThrow('no such file');
  });

  // The whole check rests on this: the real command counts every generated case and runs no body. Same
  // arguments, on a small tree of its own under node instead of the browser project.
  let real;
  let command;
  beforeAll(() => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'browser-tests-collect-'));
    fs.writeFileSync(path.join(root, 'rows.test.mjs'), `
      const body = () => { throw new Error('a body ran'); };
      it('plain', body);
      it.each([1, 2, 3])('row %i', body);
      for (const n of [1, 2]) it('loop ' + n, body);
    `);
    real = run([GRID], (bin, args, options) => {
      command = [bin, ...args];
      return spawnSync(bin, [...args.filter((arg) => arg !== '--project=browser'), '--root', root, '--globals'], { ...options, stdio: 'pipe' });
    });
    fs.rmSync(root, { recursive: true, force: true });
  }, 60_000);
  it('counts each it.each row and each looped test, and runs none of them', () => {
    expect(real).toEqual({ code: 0, out: `browser test count: ok (6, record ${recorded}).` });
  });
  it('asks for the whole browser project', () => {
    expect(command.slice(0, 4)).toEqual(['npx', 'vitest', 'run', '--project=browser']);
  });
});
