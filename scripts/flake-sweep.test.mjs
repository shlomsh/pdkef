import { describe, expect, it } from 'vitest';
import { classify, parseJobLog, renderSweep } from './flake-sweep.mjs';

const stamp = (lines) => lines.map((l) => `2026-12-20T21:20:01.1234567Z ${l}`).join('\n');

describe('parseJobLog', () => {
  it('reads a Playwright failure once, although the log prints it twice', () => {
    const head = '  1) [webkit] › src/tools/merge/e2e/merge-mobile.spec.js:622:3 › Merge on a phone › a lit chip ─────';
    expect(parseJobLog(stamp([head, '', '    Test timeout of 45000ms exceeded.', head]))).toEqual([
      { file: 'src/tools/merge/e2e/merge-mobile.spec.js', title: 'Merge on a phone › a lit chip', error: 'Test timeout of 45000ms exceeded.' },
    ]);
  });

  it('reads a coloured Vitest failure, with or without a project name', () => {
    const log = stamp([
      '\x1b[41m FAIL \x1b[49m src/a.test.tsx > island > opens',
      'AssertionError: expected false to be true',
      ' FAIL  |browser (chromium)| src/b.browser.test.ts > draws',
      'Error: Test timed out in 15000ms.',
    ]);
    expect(parseJobLog(log)).toEqual([
      { file: 'src/a.test.tsx', title: 'island > opens', error: 'AssertionError: expected false to be true' },
      { file: 'src/b.browser.test.ts', title: 'draws', error: 'Error: Test timed out in 15000ms.' },
    ]);
  });

  it('names the file of an unhandled error, which fails the run with every test green', () => {
    const log = stamp([
      '⎯⎯⎯⎯ Unhandled Rejection ⎯⎯⎯⎯⎯',
      'ReferenceError: document is not defined',
      'This error originated in "src/c.test.tsx" test file. It doesn\'t mean the error was thrown inside the file itself.',
      ' Test Files  483 passed (483)',
    ]);
    expect(parseJobLog(log)).toEqual([
      { file: 'src/c.test.tsx', title: '(unhandled error)', error: 'ReferenceError: document is not defined' },
    ]);
  });

  it('finds nothing when the job failed outside a test', () => {
    expect(parseJobLog(stamp(['E: Unmet dependencies.', '##[error]Process completed with exit code 1.']))).toEqual([]);
  });
});

describe('classify', () => {
  const failure = (over) => ({ runId: 1, attempt: 1, job: 'units (1)', file: 'src/tools/merge/a.test.tsx', title: 't', at: '2026-12-20T21:20:01Z', error: '', ...over });
  const job = (attempt, conclusion) => ({ run_id: 1, run_attempt: attempt, name: 'units (1)', conclusion });
  const mainRuns = [
    { id: 1, head_sha: 'a', conclusion: 'failure' },
    { id: 2, head_sha: 'b', conclusion: 'cancelled' },
    { id: 3, head_sha: 'c', conclusion: 'success' },
  ];
  const verdict = (failures, { jobs = [job(1, 'failure')], changed = [], runs = mainRuns } = {}) =>
    classify(failures, { jobs, mainRuns: runs, changedFiles: () => changed })[0].verdict;

  it('calls it a flake when another attempt of the same commit passed', () => {
    expect(verdict([failure()], { jobs: [job(1, 'failure'), job(2, 'success')] })).toBe('flake');
  });

  it('calls it a flake when the other attempt failed, but on another test', () => {
    const other = failure({ attempt: 2, title: 'u' });
    expect(verdict([failure(), other], { jobs: [job(1, 'failure'), job(2, 'failure')] })).toBe('flake');
  });

  it('does not count an attempt that died before its tests as a pass', () => {
    const died = failure({ attempt: 2, file: '(outside a test)', title: 'unit: Install' });
    const rows = classify([failure(), died], { jobs: [job(1, 'failure'), job(2, 'failure')], mainRuns, changedFiles: () => ['src/tools/merge/x.ts'] });
    expect(rows.map((r) => [r.title, r.verdict])).toEqual([['unit: Install', 'flake'], ['t', 'change']]);
  });

  it('does not count a cancelled attempt as a pass', () => {
    expect(verdict([failure()], { jobs: [job(1, 'failure'), job(2, 'cancelled')], changed: ['src/tools/merge/x.ts'] })).toBe('change');
  });

  it('calls it a flake when a retry passed', () => {
    expect(verdict([failure({ retried: true })])).toBe('flake');
  });

  it('suspects a failure that went away while its tool stood still, and one git cannot compare', () => {
    expect(verdict([failure()], { changed: ['src/tools/scan/x.ts'] })).toBe('suspect');
    expect(verdict([failure()], { changed: null })).toBe('suspect');
  });

  it('takes no comfort from a next run whose own job of that kind never reached its tests', () => {
    const runs = [mainRuns[0], { id: 2, head_sha: 'b', conclusion: 'failure' }];
    const elsewhere = failure({ runId: 2, job: 'e2e (1)', file: 'e2e/a.spec.js' });
    const sameJob = failure({ runId: 2, job: 'units (2)', file: 'src/lib/b.test.ts' });
    const verdictOfT = (next) => classify([failure(), next], { jobs: [], mainRuns: runs, changedFiles: () => [] }).find((r) => r.file.endsWith('a.test.tsx')).verdict;
    expect(verdictOfT(elsewhere)).toBe('change');
    expect(verdictOfT(sameJob)).toBe('suspect');
  });

  it('blames the change when the next run fails too, or its tool changed', () => {
    expect(verdict([failure(), failure({ runId: 3 })])).toBe('change');
    expect(verdict([failure()], { changed: ['src/tools/merge/x.ts'] })).toBe('change');
  });

  it('puts flakes first and keeps every failure of a test in its row', () => {
    const rows = classify([failure({ file: 'src/tools/scan/b.test.ts' }), failure({ retried: true }), failure({ runId: 3 })],
      { jobs: [], mainRuns, changedFiles: () => [] });
    expect(rows.map((r) => [r.file, r.verdict, r.failures.length])).toEqual([
      ['src/tools/merge/a.test.tsx', 'flake', 2],
      ['src/tools/scan/b.test.ts', 'suspect', 1],
    ]);
  });
});

describe('renderSweep', () => {
  it('links every failure to its run, and says when logs were missing', () => {
    const rows = classify([{ runId: 7, attempt: 1, job: 'e2e (3)', file: 'e2e/a.spec.js', title: 't', at: '2026-12-20T21:20:01Z', error: 'Error: x', retried: true }],
      { jobs: [], mainRuns: [], changedFiles: () => [] });
    const md = renderSweep(rows, { days: 8, runs: 137, repo: 'o/r', unread: 2 });
    expect(md).toContain('### flake (1)');
    expect(md).toContain('https://github.com/o/r/actions/runs/7');
    expect(md).toContain('2 job logs could not be read');
  });
});
