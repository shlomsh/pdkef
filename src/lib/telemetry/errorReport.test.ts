import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordStep, resetStepsForTest } from './stepDiary.ts';
import { WorkError } from './diagnosedError.ts';
import { codeFailed, documentFailed } from './failed.ts';
import { errorOfOurs, TestBroke } from './namedError.test-helper.ts';
import { parseBuildCommit } from './pagePerformance.ts';
import {
  ACTIONS,
  MAX_ACTIONS,
  MAX_FRAMES,
  MAX_REPORT_BYTES,
  MAX_STEPS,
  STEP_CODES,
  parseErrorReport,
  readBuildCommit,
  readPageContext,
  toDropRecord,
  dropCause,
  toErrorReport,
  toErrorCount,
  toDropCount,
  type PageContext,
} from './errorReport.ts';

function errorAt(frame: string, message = 'boom', name?: string): Error {
  const e = new TypeError(message);
  if (name) e.name = name;
  e.stack = `${e.name}: ${message}\n    at f (https://pdkef.com/_astro/${frame})`;
  return e;
}

const CTX: PageContext = { tool: '/sign/', installed: false, sw: true, age: 'under_1m', actions: [] };

it('a full disk is reported, not ignored: it is a limit the person hit (PDK-162)', () => {
  expect(toErrorReport('drafts', errorAt('A.js:1:1', 'full', 'QuotaExceededError'), 'save_draft', CTX)?.name).toBe('QuotaExceededError');
});

// PDK-162: our own error around a caught one is made in the catch, so the original's frames say where it broke.
describe('an error of ours wrapped around a caught one', () => {
  class Refused extends WorkError {
    constructor(cause: unknown) { super('Refused', 'the store said no', { op: 'write', bytes: 1 }, { cause }); }
  }
  const at = <E extends Error>(e: E, line: string) => Object.assign(e, { stack: `x\n    at f (${line})` });
  const wrapper = (cause: Error) => at(new Refused(cause), 'https://pdkef.com/_astro/Wrap.js:9:9');

  it("keeps its own name and the original's frames", () => {
    const report = toErrorReport('drafts', wrapper(errorAt('Inner.js:1:2', 'no room')), 'save_draft', CTX);
    expect(report).toMatchObject({ name: 'Refused', stack: ['Inner.js:1:2'], chain: ['TypeError: no room'] });
  });
  it('uses its own frames when the original has none of ours', () => {
    const report = toErrorReport('drafts', wrapper(at(new Error('x'), 'https://cdn.x/o.js:1:1')), 'save_draft', CTX);
    expect(report?.stack).toEqual(['Wrap.js:9:9']);
  });
});

describe('toErrorReport', () => {
  it('carries the scrubbed message and never a label, path or filename from it', () => {
    const e = errorAt('PdfSignTool.Ab12Cd.js:12:345', 'Cannot read "Social Security Number" of /Users/me/tax return 2024.pdf');
    const report = toErrorReport('sign_export', e, 'export', CTX);
    expect(report).toEqual({ area: 'sign_export', name: 'TypeError', stack: ['PdfSignTool.Ab12Cd.js:12:345'], step: 'export', message: 'Cannot read ... of ... return ...', ...CTX });
    const json = JSON.stringify(report);
    for (const leak of ['Social', 'Users', 'tax', '2024.pdf']) expect(json).not.toContain(leak);
  });
  it('omits message and chain when the message is empty and there is no cause', () => {
    const report = toErrorReport('sign_export', errorAt('A.js:1:1', ''), 'export', CTX);
    expect(report).not.toHaveProperty('message');
    expect(report).not.toHaveProperty('chain');
  });
  it('carries up to three Error causes as Name or Name: message', () => {
    const e = errorAt('A.js:1:1', 'top');
    const c3 = new RangeError('three');
    const c2 = new Error('two', { cause: c3 });
    c2.name = 'Wrapped';
    const c1 = new Error('', { cause: c2 });
    c1.name = 'Inner';
    const c0 = new Error('deep', { cause: c1 });
    e.cause = new TypeError('one', { cause: c2 });
    expect(toErrorReport('drafts', e, 'save_draft', CTX)?.chain).toEqual(['TypeError: one', 'Wrapped: two', 'RangeError: three']);
    e.cause = c0;
    e.cause = new Error('x', { cause: c1 });
    expect(toErrorReport('drafts', e, 'save_draft', CTX)?.chain).toEqual(['Error: x', 'Inner', 'Wrapped: two']);
    e.cause = 'a string';
    expect(toErrorReport('drafts', e, 'save_draft', CTX)).not.toHaveProperty('chain');
  });
  it('survives a throwing message or cause getter', () => {
    const e = errorAt('A.js:1:1');
    Object.defineProperty(e, 'cause', { get() { throw new Error('nope'); } });
    const report = toErrorReport('drafts', e, 'save_draft', CTX);
    expect(report?.name).toBe('TypeError');
    expect(report).not.toHaveProperty('chain');
  });
  it('fits MAX_REPORT_BYTES by dropping the chain first and keeping the message and every frame', () => {
    const bytes = (r: unknown) => new TextEncoder().encode(JSON.stringify(r)).length;
    const frame = (n: number) => `${'a'.repeat(118)}${String(n).padStart(2, '0')}.js:1234567:1234567`;
    const cause = (c: string, next?: Error) => new Error(c.repeat(200), { cause: next });
    const e = new Error('m'.repeat(200), { cause: cause('c', cause('d', cause('f'))) });
    e.name = 'Z'.repeat(60);
    e.stack = `${e.name}\n${Array.from({ length: MAX_FRAMES }, (_, n) => `    at f (https://pdkef.com/_astro/${frame(n)})`).join('\n')}`;
    const ctx: PageContext = { ...CTX, tool: '/he/sign/', actions: Array(MAX_ACTIONS).fill('save_to_drive'), diary: Array(MAX_STEPS).fill('open_stall.7').join(' '), build: 'abc1234' };
    expect(toErrorReport('drafts', e, 'save_draft', CTX)?.chain).toHaveLength(3);
    const report = toErrorReport('drafts', e, 'save_draft', ctx);
    expect(bytes(report)).toBeLessThanOrEqual(MAX_REPORT_BYTES);
    expect(report).not.toHaveProperty('chain');
    expect(report?.message).toBe('m'.repeat(200));
    expect(report?.stack).toHaveLength(MAX_FRAMES);
  });
  it('has a schema ceiling of 4096 bytes', () => {
    expect(MAX_REPORT_BYTES).toBe(4096);
  });
  it('drops ignored names, extension-only stacks and non-errors', () => {
    expect(toErrorReport('pdf_render', errorAt('A.js:1:1', 'x', 'PasswordException'), 'save_draft', CTX)).toBeNull();
    const ext = new Error('x');
    ext.stack = 'Error: x\n at chrome-extension://abc/inject.js:1:2';
    expect(toErrorReport('uncaught', ext, 'save_draft', CTX)).toBeNull();
    expect(toErrorReport('uncaught', 'a string', 'save_draft', CTX)).toBeNull();
    expect(toErrorReport('uncaught', { name: 'TypeError' }, 'save_draft', CTX)).toBeNull();
  });
  it('reports a file pdf.js calls damaged, so a valid file it cannot parse is not invisible', () => {
    for (const name of ['InvalidPDFException', 'MissingPDFException', 'FormatError']) {
      expect(toErrorReport('pdf_render', errorAt('pdf.Ab12.js:1:1', 'x', name), 'load_document', CTX)).toMatchObject({ name, step: 'load_document' });
    }
    expect(toErrorReport('pdf_render', errorAt('pdf.Ab12.js:1:1', 'x', 'PasswordException'), 'load_document', CTX)).toBeNull();
  });
  it('drops the pdf-lib encrypted-file error under a minified name, keeps an unrelated unnamed error', () => {
    const enc = errorAt(
      'PdfRedactTool.Ab12Cd.js:1:1',
      'Input document to `PDFDocument.load` is encrypted. You can use `PDFDocument.load(..., { ignoreEncryption: true })` if you wish to load the document anyways.',
      'fm',
    );
    expect(toErrorReport('redact', enc, 'details_read', CTX)).toBeNull();
    expect(toErrorReport('redact', errorAt('PdfRedactTool.Ab12Cd.js:1:1', 'something else broke'), 'details_read', CTX)).not.toBeNull();
  });
  it('cuts 30 frames to MAX_FRAMES and skips frames from other origins', () => {
    const e = new TypeError('x');
    const lines = Array.from({ length: 30 }, (_, i) => `    at f (https://pdkef.com/_astro/A.js:${i + 1}:1)\n    at g (https://cdn.x/o.js:${i}:1)`);
    e.stack = `TypeError: x\n${lines.join('\n')}`;
    const report = toErrorReport('drafts', e, 'save_draft', CTX);
    expect(MAX_FRAMES).toBe(20);
    expect(report?.stack).toHaveLength(20);
    expect(report?.stack[19]).toBe('A.js:20:1');
  });
  it('never reads a frame out of a multi-line message', () => {
    const e = new TypeError("bad\n    at x (https://pdkef.com/_astro/Secret.js:1:1)");
    e.stack = `${String(e)}\n    at f (https://pdkef.com/_astro/Real.js:5:6)`;
    expect(toErrorReport('drafts', e, 'save_draft', CTX)?.stack).toEqual(['Real.js:5:6']);
  });
  it('is null when the schema rejects the step', () => {
    expect(toErrorReport('drafts', errorAt('A.js:1:1'), 'has space', CTX)).toBeNull();
  });
});

describe('message and chain fields (PDK-147)', () => {
  const base = { ...CTX, area: 'drafts', name: 'TypeError', stack: ['a.abc123.js:1:1'], step: 'export' };
  it('accepts a 1-200 printable ASCII message and keeps it', () => {
    expect(parseErrorReport({ ...base, message: 'x' })?.message).toBe('x');
    expect(parseErrorReport({ ...base, message: 'x'.repeat(200) })?.message).toHaveLength(200);
  });
  it('drops an invalid message or chain and keeps the report', () => {
    for (const bad of ['', 'x'.repeat(201), 'caf\u00e9', 'a\nb', 5, null]) {
      const parsed = parseErrorReport({ ...base, message: bad });
      expect(parsed).not.toBeNull();
      expect(parsed).not.toHaveProperty('message');
    }
    for (const bad of [[], ['a', 'b', 'c', 'd'], ['1bad'], ['Name: caf\u00e9'], 'Name', [5]]) {
      const parsed = parseErrorReport({ ...base, chain: bad });
      expect(parsed).not.toBeNull();
      expect(parsed).not.toHaveProperty('chain');
    }
  });
  it('accepts a chain of Name and Name: message entries', () => {
    expect(parseErrorReport({ ...base, chain: ['TypeError: x y', 'Error'] })?.chain).toEqual(['TypeError: x y', 'Error']);
  });
  it('still rejects an unknown extra key', () => {
    expect(parseErrorReport({ ...base, message: 'x', extra: 1 })).toBeNull();
  });
  it('allows 20 frames and not 21', () => {
    expect(parseErrorReport({ ...base, stack: Array(20).fill('a.js:1:1') })).not.toBeNull();
    expect(parseErrorReport({ ...base, stack: Array(21).fill('a.js:1:1') })).toBeNull();
  });
});

describe('stack frames, as the review attacked them', () => {
  it('never reads a frame out of the message of an error renamed after construction', () => {
    class Renamed extends Error {}
    const e = new Renamed("bad font '\n    at x (https://pdkef.com/_astro/Forged.js:1:1)'");
    e.name = 'FontError';
    e.stack = `Error: ${e.message}\n    at f (https://pdkef.com/_astro/Real.1.js:5:6)`;
    expect(toErrorReport('fonts', e, 'save_draft', CTX)?.stack).toEqual(['Real.1.js:5:6']);
  });
  it('skips an oversized frame instead of losing the report', () => {
    const e = new TypeError('x');
    e.stack = `TypeError: x\n    at f (https://pdkef.com/_astro/${'a'.repeat(130)}.js:1:1)\n    at g (https://pdkef.com/_astro/Ok.2.js:3:4)`;
    expect(toErrorReport('drafts', e, 'save_draft', CTX)?.stack).toEqual(['Ok.2.js:3:4']);
  });
  it('reads a V8 frame after an await, with and without a function name', () => {
    const e = new TypeError('x');
    e.stack = 'TypeError: x\n    at async https://pdkef.com/_astro/Sign.1.js:9:9\n    at async open (https://pdkef.com/_astro/Sign.1.js:2:3)';
    expect(toErrorReport('drafts', e, 'save_draft', CTX)?.stack).toEqual(['Sign.1.js:9:9', 'Sign.1.js:2:3']);
  });
  it('reads WebKit and Gecko frames', () => {
    const e = new TypeError('x');
    // The async line is verbatim from Playwright WebKit against a production build.
    e.stack = 'readTextItems@https://pdkef.com/_astro/pdf.Zn.js:44:100768\nasync outer@http://localhost:4395/_astro/raw.Zz9.js:2:36\nasync*pageTextRuns@https://pdkef.com/_astro/Sign.1.js:9:9\n@https://pdkef.com/_astro/Sign.1.js:2:3';
    expect(toErrorReport('sign_form_detection', e, 'detect_fields', CTX)?.stack).toEqual(['pdf.Zn.js:44:100768', 'raw.Zz9.js:2:36', 'Sign.1.js:9:9', 'Sign.1.js:2:3']);
  });
});

describe('parseErrorReport', () => {
  const ok = { area: 'drafts', name: 'TypeError', stack: ['A.1.js:1:2'], step: 'none', ...CTX };
  it('accepts the exact shape', () => expect(parseErrorReport(ok)).toEqual(ok));
  it('accepts site/ and shared/ prefixed frames and no other folder', () => {
    expect(parseErrorReport({ ...ok, stack: ['site/PdfSignTool.js:2:16571', 'shared/openPdfDoc.js:1:2'] })?.stack).toEqual(['site/PdfSignTool.js:2:16571', 'shared/openPdfDoc.js:1:2']);
    expect(parseErrorReport({ ...ok, stack: ['evil/X.js:1:2'] })).toBeNull();
    expect(parseErrorReport({ ...ok, stack: ['site/a/X.js:1:2'] })).toBeNull();
  });
  it('rejects extra keys, unknown areas, spaced names and slashed frames', () => {
    expect(parseErrorReport({ ...ok, extra: 'x' })).toBeNull();
    expect(parseErrorReport({ ...ok, area: 'other' })).toBeNull();
    expect(parseErrorReport({ ...ok, name: 'Type Error' })).toBeNull();
    expect(parseErrorReport({ ...ok, stack: ['/_astro/A.js:1:2'] })).toBeNull();
  });
});

describe('actions field', () => {
  const ok = { area: 'drafts', name: 'TypeError', stack: ['A.1.js:1:2'], step: 'none', ...CTX };
  const names = (n: number) => Array.from({ length: n }, (_, i) => ACTIONS[i % ACTIONS.length]);
  it('accepts 0 and exactly MAX_ACTIONS names', () => {
    expect(parseErrorReport({ ...ok, actions: [] })?.actions).toEqual([]);
    expect(parseErrorReport({ ...ok, actions: names(MAX_ACTIONS) })?.actions).toHaveLength(10);
  });
  it('rejects 11 names', () => {
    expect(parseErrorReport({ ...ok, actions: names(MAX_ACTIONS + 1) })).toBeNull();
  });
  it('rejects names off the list, near misses and non-strings', () => {
    for (const bad of ['nope', 'Add_files', 'add_files ', ' add_files', 'add-files', '', 1, null, undefined, {}, ['add_files']]) {
      expect(parseErrorReport({ ...ok, actions: [bad] })).toBeNull();
    }
  });
  it('rejects a non-array actions, and an extra key, accepting a missing one (older build)', () => {
    expect(parseErrorReport({ ...ok, actions: { 0: 'add_files', length: 1 } })).toBeNull();
    expect(parseErrorReport({ ...ok, actions: 'add_files' })).toBeNull();
    const { actions: _drop, ...without } = ok as Record<string, unknown>;
    expect(parseErrorReport(without)?.actions).toEqual([]);
    expect(parseErrorReport({ ...without, tenth: 1 })).toBeNull();
    expect(parseErrorReport({ ...ok, actions: null })).toBeNull();
    expect(parseErrorReport({ ...ok, actions: [], tenth: 1 })).toBeNull();
  });
  it('returns a frozen copy, not the input array', () => {
    const input = ['add_files', 'clear_all'];
    const parsed = parseErrorReport({ ...ok, actions: input });
    expect(parsed?.actions).toEqual(input);
    expect(parsed?.actions).not.toBe(input);
    expect(Object.isFrozen(parsed?.actions)).toBe(true);
    input.push('undo');
    expect(parsed?.actions).toHaveLength(2);
  });
  it('toErrorReport carries the context actions', () => {
    const report = toErrorReport('drafts', errorAt('A.js:1:1'), 'save_draft', { ...CTX, actions: ['undo', 'redo'] });
    expect(report?.actions).toEqual(['undo', 'redo']);
  });
  it('keeps the largest valid report under MAX_REPORT_BYTES', () => {
    const longest = [...ACTIONS].sort((a, b) => b.length - a.length)[0];
    const frame = `${'a'.repeat(120)}.js:1234567:1234567`;
    const largest = {
      actions: Array(MAX_ACTIONS).fill(longest),
      area: 'sign_form_detection',
      name: 'A' + 'b'.repeat(63),
      stack: Array(MAX_FRAMES).fill(frame),
      step: 'a' + 'b'.repeat(31),
      tool: '/he/sign/',
      installed: true,
      sw: true,
      age: 'under_10m',
    };
    expect(parseErrorReport(largest)).not.toBeNull();
    const bytes = new TextEncoder().encode(JSON.stringify(largest)).length;
    expect(bytes).toBe(3242);
    expect(bytes).toBeLessThan(MAX_REPORT_BYTES);
  });
});

describe('build field', () => {
  const base = { area: 'drafts', name: 'TypeError', stack: ['A.1.js:1:2'], step: 'none', ...CTX };
  it('accepts exactly 7 lowercase hex characters', () => {
    expect(parseErrorReport({ ...base, build: 'abc1234' })?.build).toBe('abc1234');
    expect(parseErrorReport({ ...base, build: '0123456' })?.build).toBe('0123456');
  });
  it('rejects 6 or 8 characters, uppercase, non-hex and non-strings', () => {
    for (const bad of ['abc123', 'abc12345', 'ABC1234', 'abc123g', 'abc 123', ' abc1234', 'abc1234\n', '', 1234567, null, undefined, ['abc1234'], {}]) {
      expect(parseErrorReport({ ...base, build: bad })).toBeNull();
    }
  });
  it('rejects build without actions, and an unknown extra key beside it', () => {
    const { actions: _drop, ...noActions } = base as Record<string, unknown>;
    expect(parseErrorReport({ ...noActions, build: 'abc1234' })).toBeNull();
    expect(parseErrorReport({ ...base, build: 'abc1234', extra: 1 })).toBeNull();
  });
  it('still accepts the 8-key and 9-key older shapes, with no build key in the result', () => {
    const { actions: _drop, ...eight } = base as Record<string, unknown>;
    const old8 = parseErrorReport(eight);
    const old9 = parseErrorReport(base);
    expect(old8).not.toBeNull();
    expect(old9).not.toBeNull();
    expect('build' in (old8 as object)).toBe(false);
    expect('build' in (old9 as object)).toBe(false);
  });
  it('keeps the largest valid report with a build under MAX_REPORT_BYTES', () => {
    const longest = [...ACTIONS].sort((a, b) => b.length - a.length)[0];
    const largest = {
      actions: Array(MAX_ACTIONS).fill(longest),
      area: 'sign_form_detection',
      name: 'A' + 'b'.repeat(63),
      stack: Array(MAX_FRAMES).fill(`${'a'.repeat(120)}.js:1234567:1234567`),
      step: 'a' + 'b'.repeat(31),
      tool: '/he/sign/',
      installed: true,
      sw: true,
      age: 'under_10m',
      build: 'abc1234',
      translated: true,
      open: { size: 'under_50mb', bytes: 'not_received', hidden: 'yes', online: 'yes' },
      diary: Array(MAX_STEPS).fill(`${[...STEP_CODES].sort((a, b) => b.length - a.length)[0]}.7`).join(' '),
    };
    expect(parseErrorReport(largest)).not.toBeNull();
    const bytes = new TextEncoder().encode(JSON.stringify(largest)).length;
    expect(bytes).toBe(3630);
    expect(bytes).toBeLessThan(MAX_REPORT_BYTES);
  });
});

describe('diary (PDK-146)', () => {
  const base = { ...CTX, area: 'drafts', name: 'TypeError', stack: ['a.abc123.js:1:1'], step: 'export' };
  it('accepts 1 to MAX_STEPS tokens and keeps the string', () => {
    expect(parseErrorReport({ ...base, diary: 'open_new.0' })?.diary).toBe('open_new.0');
    expect(parseErrorReport({ ...base, diary: Array(MAX_STEPS).fill('net_on.7').join(' ') })).not.toBeNull();
  });
  it('has no diary key when none was sent', () => {
    expect('diary' in (parseErrorReport(base) as object)).toBe(false);
  });
  it.each([
    ['unknown code', 'nope.1'],
    ['bad digit', 'open_new.8'],
    ['no digit', 'open_new'],
    ['two digits', 'open_new.10'],
    ['21 tokens', Array(MAX_STEPS + 1).fill('net_on.1').join(' ')],
    ['double space', 'open_new.0  open_ok.1'],
    ['empty', ''],
    ['leading space', ' open_new.0'],
    ['trailing space', 'open_new.0 '],
    ['a number', 5],
    ['an array', ['open_new.0']],
    ['null', null],
  ])('rejects the whole report for %s', (_label, diary) => {
    expect(parseErrorReport({ ...base, diary })).toBeNull();
  });
  it('reads the page diary into the context only when it has one', () => {
    expect('diary' in readPageContext()).toBe(false);
    recordStep('open_new', 0);
    expect(readPageContext().diary).toBe('open_new.0');
    resetStepsForTest();
  });
  it('is not part of the analytics count', () => {
    const report = parseErrorReport({ ...base, diary: 'open_new.0' })!;
    expect(JSON.stringify(toErrorCount(report))).not.toContain('open_new');
  });
});

describe('readBuildCommit', () => {
  const entries = (timing: { name: string; description: string }[] | null) => (timing ? [{ serverTiming: timing }] : []) as unknown as PerformanceEntry[];
  const build = (description: string) => [{ name: 'build', description }];
  it('reads a valid build entry', () => expect(parseBuildCommit(entries(build('abc1234')))).toBe('abc1234'));
  it('finds it among other entries', () => {
    expect(parseBuildCommit(entries([{ name: 'cdn', description: 'hit' }, ...build('abc1234')]))).toBe('abc1234');
  });
  it('is undefined with no navigation entry or no build entry', () => {
    expect(parseBuildCommit(entries(null))).toBeUndefined();
    expect(parseBuildCommit(entries([{ name: 'cdn', description: 'hit' }]))).toBeUndefined();
  });
  it('is undefined for invalid content', () => {
    for (const bad of ['', 'ABC1234', 'abc123', 'abc12345', 'zzzzzzz']) {
      expect(parseBuildCommit(entries(build(bad)))).toBeUndefined();
    }
  });
  it('reads the build off the browser navigation entry', () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom's performance has no navigation entry
    vi.spyOn(performance, 'getEntriesByType').mockImplementation((type) => (type === 'navigation' ? entries(build('abc1234')) : []));
    try {
      expect(readBuildCommit()).toBe('abc1234');
    } finally {
      vi.restoreAllMocks();
    }
  });
  it('never throws when the performance object throws', () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a performance timeline that throws, which no browser can be put in
    vi.spyOn(performance, 'getEntriesByType').mockImplementation(() => {
      throw new Error('no');
    });
    try {
      expect(readBuildCommit()).toBeUndefined();
    } finally {
      vi.restoreAllMocks();
    }
  });
});

describe('build in the page context and report', () => {
  it('toErrorReport carries a valid build and omits it otherwise', () => {
    expect(toErrorReport('drafts', errorAt('A.js:1:1'), 'x', { ...CTX, build: 'abc1234' })?.build).toBe('abc1234');
    const without = toErrorReport('drafts', errorAt('A.js:1:1'), 'x', CTX);
    expect(without).not.toBeNull();
    expect('build' in (without as object)).toBe(false);
  });
});

describe('translated field (SIGN-40)', () => {
  const base = { area: 'drafts', name: 'TypeError', stack: ['A.js:1:1'], step: 'x', tool: '/sign/', installed: false, sw: true, age: 'under_1m', actions: [], build: 'abc1234' };
  it('accepts translated true and false beside the other shapes, rejects a non-boolean', () => {
    expect(parseErrorReport({ ...base, translated: true })?.translated).toBe(true);
    expect(parseErrorReport({ ...base, translated: false })?.translated).toBe(false);
    const { build: _b, ...noBuild } = base;
    expect(parseErrorReport({ ...noBuild, translated: true })?.translated).toBe(true);
    for (const bad of ['true', 1, null, undefined]) expect(parseErrorReport({ ...base, translated: bad })).toBeNull();
  });
  it('omits translated from a report that lacks it', () => {
    expect('translated' in (parseErrorReport(base) as object)).toBe(false);
  });
  it('toErrorReport carries translated', () => {
    expect(toErrorReport('drafts', errorAt('A.js:1:1'), 'x', { ...CTX, translated: true })?.translated).toBe(true);
  });
});

describe('open facts (PDK-144)', () => {
  const base = { area: 'drafts', name: 'TypeError', stack: ['A.js:1:1'], step: 'x', tool: '/sign/', installed: false, sw: true, age: 'under_1m', actions: [], build: 'abc1234' };
  const open = { size: 'under_1mb', bytes: 'not_received', hidden: 'yes', online: 'no' };
  it('accepts and keeps a valid open beside every shape', () => {
    expect(parseErrorReport({ ...base, open })?.open).toEqual(open);
    const { build: _b, ...noBuild } = base;
    expect(parseErrorReport({ ...noBuild, open })?.open).toEqual(open);
    const { actions: _a, ...bare } = noBuild;
    expect(parseErrorReport({ ...bare, open })?.open).toEqual(open);
  });
  it('leaves a report without open unchanged', () => {
    expect('open' in (parseErrorReport(base) as object)).toBe(false);
  });
  it('rejects an unknown key, a missing key, a value off the list and a non-object', () => {
    expect(parseErrorReport({ ...base, open: { ...open, extra: 'x' } })).toBeNull();
    const { online: _o, ...missing } = open;
    expect(parseErrorReport({ ...base, open: missing })).toBeNull();
    expect(parseErrorReport({ ...base, open: { ...open, size: 'huge' } })).toBeNull();
    expect(parseErrorReport({ ...base, open: { ...open, bytes: 'maybe' } })).toBeNull();
    expect(parseErrorReport({ ...base, open: { ...open, hidden: true } })).toBeNull();
    expect(parseErrorReport({ ...base, open: { ...open, online: 'YES' } })).toBeNull();
    for (const bad of ['x', 1, true, null, undefined, [], [open]]) expect(parseErrorReport({ ...base, open: bad })).toBeNull();
  });
});

describe('toDropRecord (DEBT-44)', () => {
  const noFrame = (e: Error): Error => {
    e.stack = `${e.name}: x\n    at f (chrome-extension://abc/inject.js:1:2)`;
    return e;
  };
  it('maps a thrown string, null and other non-errors to non_error', () => {
    expect(toDropRecord('redact', 'boom', 'export')).toEqual({ kind: 'dropped', area: 'redact', step: 'export', reason: 'non_error', type: 'string' });
    expect(toDropRecord('redact', null, 'export')?.type).toBe('null');
    expect(toDropRecord('redact', { name: 'TypeError' }, 'export')?.type).toBe('object');
  });
  it('maps a DOMException with no built frame to no_frame, keeping a listed name', () => {
    const e = noFrame(new DOMException('x', 'NotReadableError'));
    expect(toDropRecord('redact', e, 'export')).toMatchObject({ reason: 'no_frame', type: 'DOMException', name: 'NotReadableError' });
  });
  it('maps an ignored name to ignored', () => {
    const e = errorAt('A.js:1:1', 'x', 'AbortError');
    expect(toDropRecord('drafts', e, 'save_draft')).toMatchObject({ reason: 'ignored', type: 'TypeError', name: 'AbortError' });
  });
  it('maps pdf-lib encrypted error under a minified name to encrypted / EncryptedPDFError', () => {
    const e = errorAt('A.js:1:1', 'Input to `PDFDocument.load` is encrypted.', 'fm');
    expect(toDropRecord('redact', e, 'details_read')).toMatchObject({ reason: 'encrypted', name: 'EncryptedPDFError' });
  });
  it('omits a name that is not on the list, and types by class', () => {
    const plain = noFrame(new Error('x'));
    const r = toDropRecord('drafts', plain, 'save_draft');
    expect(r).toMatchObject({ reason: 'no_frame', type: 'Error' });
    expect('name' in (r as object)).toBe(false);
    class MyErr extends Error {}
    expect(toDropRecord('drafts', noFrame(new MyErr('x')), 'save_draft')?.type).toBe('custom');
    expect(toDropRecord('drafts', noFrame(new RangeError('x')), 'save_draft')?.type).toBe('RangeError');
  });
  it('carries build only when given, and is null for a bad step', () => {
    expect(toDropRecord('drafts', 's', 'save_draft', 'abc1234')?.build).toBe('abc1234');
    expect('build' in (toDropRecord('drafts', 's', 'save_draft') as object)).toBe(false);
    expect(toDropRecord('drafts', 's', 'has space')).toBeNull();
  });
});

describe('dropCause (DEBT-57)', () => {
  it.each([
    ['Safari, a chunk that did not load', new TypeError('Importing a module script failed.'), 'module_load'],
    ['Chromium, a chunk that did not load', new TypeError('Failed to fetch dynamically imported module: https://pdkef.com/_astro/pdf.js'), 'module_load'],
    ['Firefox, a chunk that did not load', new TypeError('error loading dynamically imported module: https://pdkef.com/_astro/a.js'), 'module_load'],
    ['Vite, a stylesheet a chunk needs did not load', new Error('Unable to preload CSS for /_astro/PdfRedactTool.qYvsChfB.css'), 'module_load'],
    ['Safari, a request that did not complete', new TypeError('Load failed'), 'network'],
    ['Chromium, a request that did not complete', new TypeError('Failed to fetch'), 'network'],
    ['Firefox, a request that did not complete', new TypeError('NetworkError when attempting to fetch resource.'), 'network'],
    ['a file the browser could not read', new DOMException('The requested file could not be read, typically due to permission problems.', 'NotReadableError'), 'file_read'],
    ['Safari, a file it could not read', new DOMException('The I/O read operation failed.', 'NotReadableError'), 'file_read'],
    ['an allocation that failed', new RangeError('Array buffer allocation failed'), 'memory'],
    ['Safari out of memory', new RangeError('Out of memory'), 'memory'],
    ['anything else', new TypeError("undefined is not an object (evaluating 'a.b')"), 'other'],
    ['Chromium, a page served as code', new SyntaxError("Unexpected token '<'"), 'parse_html'],
    ['Firefox, a page served as code', new SyntaxError("expected expression, got '<'"), 'parse_html'],
    ['Safari, a page served as code', new SyntaxError("Unexpected token '<'"), 'parse_html'],
    ['Chromium, a cut-off script', new SyntaxError('Unexpected end of input'), 'parse_truncated'],
    ['Firefox, a cut-off script', new SyntaxError('unexpected end of script'), 'parse_truncated'],
    ['Safari, a cut-off script', new SyntaxError('Unexpected EOF'), 'parse_truncated'],
    ['the same wording on a non-SyntaxError keeps today\'s result', new TypeError("Unexpected token '<'"), 'other'],
    ['any other syntax error', new SyntaxError("Unexpected identifier 'x'"), 'parse_other'],
  ])('%s', (_what, error, cause) => expect(dropCause(error)).toBe(cause));

  it('has no cause for a value that is not an Error', () => {
    expect(dropCause('Load failed')).toBeUndefined();
    expect(dropCause(null)).toBeUndefined();
  });

  it('puts the cause on the drop record, never the message', () => {
    const e = new TypeError('Importing a module script failed.');
    e.stack = '';
    const record = toDropRecord('pdf_render', e, 'load_document');
    expect(record).toMatchObject({ reason: 'no_frame', type: 'TypeError', cause: 'module_load' });
    expect(JSON.stringify(record)).not.toContain('Importing');
  });
});

describe('toErrorCount and toDropCount (MEM-45)', () => {
  // What is sent: the count as serialised, where an absent value leaves no key.
  const sent = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
  const STACK_LINE = 'SecretFrame.Zz9.js:77:13';
  it('toErrorCount carries only area, step, error and build, never the stack', () => {
    const report = toErrorReport('sign_export', errorAt(STACK_LINE), 'export', { ...CTX, build: 'abc1234' });
    const count = sent(toErrorCount(report!));
    expect(count.name).toBe('error_reported');
    expect(Object.keys(count.properties).sort()).toEqual(['area', 'build', 'error', 'step']);
    expect(count.properties).toEqual({ area: 'sign_export', step: 'export', error: 'TypeError', build: 'abc1234' });
    expect(JSON.stringify(count)).not.toContain('SecretFrame');
  });
  it('toErrorCount leaves build out when the report has none', () => {
    const count = sent(toErrorCount(toErrorReport('drafts', errorAt('A.js:1:2'), 'save_draft', CTX)!));
    expect(Object.keys(count.properties).sort()).toEqual(['area', 'error', 'step']);
  });
  it('an error name with spaces, punctuation or over 64 characters becomes other', () => {
    for (const bad of ['Type Error', 'Type-Error', 'a.b', '9Error', 'A'.repeat(65)]) {
      const report = { ...toErrorReport('drafts', errorAt('A.js:1:2'), 'save_draft', CTX)!, name: bad };
      expect(toErrorCount(report).properties.error).toBe('other');
    }
    const ok = { ...toErrorReport('drafts', errorAt('A.js:1:2'), 'save_draft', CTX)!, name: 'A'.repeat(64) };
    expect(toErrorCount(ok).properties.error).toBe('A'.repeat(64));
  });
  it('toDropCount carries area, step, reason, the kind of throw, the sanitised error name and build', () => {
    const record = toDropRecord('redact', new RangeError('x'), 'export', 'abc1234')!;
    const count = sent(toDropCount({ ...record, name: 'Bad Name' }));
    expect(count.name).toBe('error_dropped');
    expect(count.properties).toEqual({ area: 'redact', step: 'export', reason: record.reason, type: 'RangeError', error: 'other', build: 'abc1234', cause: 'other' });
    const plain = sent(toDropCount(toDropRecord('redact', 'boom', 'export')!));
    expect(Object.keys(plain.properties).sort()).toEqual(['area', 'reason', 'step', 'type']);
  });
  it('toErrorCount never carries a cause or chunk (a report has neither)', () => {
    const count = sent(toErrorCount(toErrorReport('drafts', errorAt('A.js:1:2'), 'save_draft', CTX)!));
    expect(Object.keys(count.properties)).not.toContain('cause');
    expect(Object.keys(count.properties)).not.toContain('chunk');
  });
  it('a chunk_load drop carries the cause and our chunk file name to the count, never the URL', () => {
    const e = new TypeError('Failed to fetch dynamically imported module: https://pdkef.com/_astro/RedactWorkspace.Bx12ab_C.js');
    e.stack = '';
    const record = toDropRecord('chunk_load', e, 'import_redact', 'abc1234')!;
    expect(record).toMatchObject({ cause: 'module_load', chunk: 'RedactWorkspace.Bx12ab_C.js' });
    const count = sent(toDropCount(record));
    expect(count.properties).toMatchObject({ cause: 'module_load', chunk: 'RedactWorkspace.Bx12ab_C.js' });
    expect(JSON.stringify(count)).not.toContain('pdkef.com');
  });
  it('a chunk_load SyntaxError with no URL is named from the timing list (PDK-158)', () => {
    const e = new SyntaxError('Unexpected end of script');
    e.stack = '';
    const timing = [{ name: 'https://pdkef.com/_astro/Big.Ab1.js', transferSize: 0, decodedBodySize: 0 }];
    const record = toDropRecord('chunk_load', e, 'import_redact', 'abc1234', timing)!;
    expect(record).toMatchObject({ cause: 'parse_truncated', chunk: 'Big.Ab1.js' });
    expect(sent(toDropCount(record)).properties).toMatchObject({ chunk: 'Big.Ab1.js' });
  });
  it('a Chromium fetch failure names the chunk from the error, whatever the timing says (PDK-158)', () => {
    const e = new TypeError('Failed to fetch dynamically imported module: https://pdkef.com/_astro/A.1.js');
    e.stack = '';
    const timing = [{ name: 'https://pdkef.com/_astro/A.1.js', responseStatus: 200, contentType: 'text/html', decodedBodySize: 42 }];
    expect(toDropRecord('chunk_load', e, 'import_redact', undefined, timing)).toMatchObject({ chunk: 'A.1.js' });
  });
  it('a drop outside chunk_load ignores the timing', () => {
    const e = new TypeError('Failed to fetch dynamically imported module: https://pdkef.com/_astro/A.1.js');
    e.stack = '';
    const record = toDropRecord('redact', e, 'export', undefined, [{ name: 'https://pdkef.com/_astro/A.1.js', contentType: 'text/html' }])!;
    expect(record).not.toHaveProperty('chunk');
  });
  it('a drop outside chunk_load never carries a chunk', () => {
    const e = new TypeError('Failed to fetch dynamically imported module: https://pdkef.com/_astro/RedactWorkspace.Bx12ab_C.js');
    e.stack = '';
    expect('chunk' in toDropRecord('redact', e, 'export')!).toBe(false);
  });
});

// PDK-170: a preview that could not read a file (a drop) 8 to 35 s before Merge's report was never tied to it.
describe('an earlier failure on the page travels with the next report', () => {
  // The page clock, moved by the fake timers to `ms` since the test began.
  let clock = 0;
  const at = (ms: number) => { vi.advanceTimersByTime(ms - clock); clock = ms; };
  beforeEach(() => { vi.useFakeTimers({ toFake: ['performance'] }); clock = 0; });
  afterEach(() => { vi.useRealTimers(); });
  const unreadable = () => new TestBroke('NotReadableError', 'The file could not be read', '');

  it('names a dropped failure, its step and how long before', async () => {
    const { reportError, resetErrorReportingForTests } = await import('./errorReport.ts');
    resetErrorReportingForTests();
    at(100_000);
    reportError('pdf_render', unreadable(), 'render_preview_page');
    at(130_000);
    expect(readPageContext().before).toEqual(['NotReadableError@render_preview_page:under_1m']);
  });
  it('keeps the last three from the last ten minutes, oldest first, and never a cancellation', async () => {
    const { reportError, resetErrorReportingForTests } = await import('./errorReport.ts');
    resetErrorReportingForTests();
    at(0);
    reportError('drafts', errorOfOurs('A.js:1:1'), 'too_old');
    at(700_000);
    for (const step of ['one', 'two', 'three', 'four']) reportError('drafts', errorOfOurs('A.js:1:1'), step);
    reportError('drafts', codeFailed('SignKeepWork', Object.assign(new Error('x'), { name: 'AbortError' }), { asset: 'ui' }), 'cancelled');
    at(705_000);
    expect(readPageContext().before).toEqual(['TypeError@two:under_10s', 'TypeError@three:under_10s', 'TypeError@four:under_10s']);
  });
  // Review of PDK-170: a preview failing in a loop filled all three places with itself.
  it('a repeat of the newest failure moves it, so a loop cannot push the earlier cause out', async () => {
    const { reportError, resetErrorReportingForTests } = await import('./errorReport.ts');
    resetErrorReportingForTests();
    at(1000);
    reportError('drafts', errorOfOurs('A.js:1:1'), 'first_cause');
    for (let i = 0; i < 5; i++) reportError('pdf_render', unreadable(), 'render_preview_page');
    at(40_000);
    reportError('pdf_render', unreadable(), 'render_preview_page');
    at(45_000);
    expect(readPageContext().before).toEqual(['TypeError@first_cause:under_1m', 'NotReadableError@render_preview_page:under_10s']);
  });
  it("never names a window error from outside our code (an extension's), which is not reported either", async () => {
    const { reportError, reportUncaught, resetErrorReportingForTests } = await import('./errorReport.ts');
    resetErrorReportingForTests();
    reportError('pdf_render', unreadable(), 'render_preview_page');
    for (const noise of [null, 'x', Object.assign(new Error('ext'), { stack: 'Error\n    at f (chrome-extension://abc/x.js:1:1)' })]) {
      reportUncaught(noise, 'window_error');
    }
    reportUncaught(errorAt('Ours.js:1:1'), 'window_error');
    expect(readPageContext().before).toEqual(['NotReadableError@render_preview_page:under_10s', 'TypeError@window_error:under_10s']);
  });
  it("never names an encrypted PDF, which is the person's file, not a failure", async () => {
    const { reportError, resetErrorReportingForTests } = await import('./errorReport.ts');
    resetErrorReportingForTests();
    reportError('pdf_tool_run', documentFailed('Merge', Object.assign(errorAt('A.js:1:1', 'Input document to `PDFDocument.load` is encrypted'), { name: 'fm' }), { bytes: 1, pages: 'unknown' }), 'merge');
    expect(readPageContext()).not.toHaveProperty('before');
  });
  it('rides in the report, and a malformed one costs only itself', () => {
    const before = ['NotReadableError@render_preview_page:under_1m'];
    expect(toErrorReport('pdf_tool_run', errorAt('A.js:1:1'), 'merge_source_gone', { ...CTX, before })?.before).toEqual(before);
    const bad = toErrorReport('pdf_tool_run', errorAt('A.js:1:1'), 'merge_source_gone', { ...CTX, before: ['a file named tax.pdf'] });
    expect(bad).not.toBeNull();
    expect(bad).not.toHaveProperty('before');
    const mixed = toErrorReport('pdf_tool_run', errorAt('A.js:1:1'), 'merge_source_gone', { ...CTX, before: ['TypeError@Bad-Step:under_1m', ...before] });
    expect(mixed?.before).toEqual(before);
  });
});


describe('reportCodeNotLoaded', () => {
  it('names the failed chunk under one name, whatever the browser threw', async () => {
    const { reportCodeNotLoaded, onReportedError } = await import('./errorReport.ts');
    const seen: unknown[] = [];
    const stop = onReportedError((error) => seen.push(error));
    reportCodeNotLoaded(new TypeError('Failed to fetch dynamically imported module: https://pdkef.com/_astro/Big.Ab1.js'), 'import_sign');
    stop();
    expect(seen).toMatchObject([{ name: 'PageCodeNotLoaded', facts: { asset: 'chunk', chunk: 'Big.Ab1.js', failed_with: 'TypeError' } }]);
  });
});
