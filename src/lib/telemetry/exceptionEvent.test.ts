import { describe, expect, it } from 'vitest';
import { chunkIdsByFile, toExceptionEvent } from './exceptionEvent.ts';
import type { ErrorReport } from './errorReportSchema.ts';

const ORIGIN = 'https://pdkef.com';
const REPORT: ErrorReport = {
  area: 'sign_export',
  name: 'TypeError',
  stack: ['PdfSignTool.Ab12.js:12:345', 'site/entry.js:3:4', 'shared/chunk.js:5:6'],
  step: 'export',
  tool: '/sign/',
  installed: false,
  sw: true,
  age: 'under_1m',
  actions: [],
};

describe('chunkIdsByFile', () => {
  it('reads the first URL of a V8-shaped and a WebKit/Gecko-shaped stack key', () => {
    const map = chunkIdsByFile({
      'Error\n    at https://pdkef.com/_astro/PdfSignTool.Ab12.js:1:60': 'id-a',
      '@https://pdkef.com/site/entry.js:1:60\n@https://pdkef.com/other.js:1:2': 'id-b',
      'Error\n    at f (https://pdkef.com/shared/chunk.mjs:1:60)': 'id-c',
    });
    expect(map.get('PdfSignTool.Ab12.js')).toBe('id-a');
    expect(map.get('site/entry.js')).toBe('id-b');
    expect(map.get('shared/chunk.mjs')).toBe('id-c');
    expect(map.size).toBe(3);
  });
  it('ignores keys with no URL and an absent registry', () => {
    expect(chunkIdsByFile({ 'Error\n    at <anonymous>': 'x' }).size).toBe(0);
    expect(chunkIdsByFile(undefined).size).toBe(0);
  });
});

describe('toExceptionEvent', () => {
  const frames = (e: ReturnType<typeof toExceptionEvent>) =>
    (e.properties.$exception_list as { stacktrace: { frames: Record<string, unknown>[] } }[])[0].stacktrace.frames;

  it('reverses frames and builds the full URL for all three file kinds', () => {
    const event = toExceptionEvent(REPORT, ORIGIN, new Map());
    expect(event.name).toBe('$exception');
    expect(frames(event).map((f) => f.filename)).toEqual([
      `${ORIGIN}/shared/chunk.js`,
      `${ORIGIN}/site/entry.js`,
      `${ORIGIN}/_astro/PdfSignTool.Ab12.js`,
    ]);
    expect(frames(event)[2]).toEqual({
      platform: 'web:javascript',
      filename: `${ORIGIN}/_astro/PdfSignTool.Ab12.js`,
      abs_path: `${ORIGIN}/_astro/PdfSignTool.Ab12.js`,
      lineno: 12,
      colno: 345,
      function: '?',
      in_app: true,
    });
  });
  it('sends the earlier failures the report names (PDK-170)', () => {
    const before = ['NotReadableError@render_preview_page:under_1m'];
    expect(toExceptionEvent({ ...REPORT, before }, ORIGIN, new Map()).properties.before).toEqual(before);
    expect(toExceptionEvent(REPORT, ORIGIN, new Map()).properties).not.toHaveProperty('before');
  });
  it('uses the message as the exception value and sends the chain, falling back to the name', () => {
    const list = (e: ReturnType<typeof toExceptionEvent>) => (e.properties.$exception_list as { value: string }[])[0];
    const plain = toExceptionEvent(REPORT, ORIGIN, new Map());
    expect(list(plain).value).toBe('TypeError');
    expect(plain.properties).not.toHaveProperty('chain');
    const rich = toExceptionEvent({ ...REPORT, message: 'undefined is not a function', chain: ['Error: inner'] }, ORIGIN, new Map());
    expect(list(rich).value).toBe('undefined is not a function');
    expect(rich.properties.chain).toEqual(['Error: inner']);
  });
  it('adds chunk_id only for a file the registry knows', () => {
    const f = frames(toExceptionEvent(REPORT, ORIGIN, new Map([['site/entry.js', 'cid']])));
    expect(f.map((x) => x.chunk_id)).toEqual([undefined, 'cid', undefined]);
    expect('chunk_id' in f[0]).toBe(false);
  });
  it('marks uncaught as unhandled and anything else handled', () => {
    const mech = (r: ErrorReport) =>
      (toExceptionEvent(r, ORIGIN, new Map()).properties.$exception_list as { mechanism: unknown }[])[0].mechanism;
    expect(mech({ ...REPORT, area: 'uncaught' })).toEqual({ handled: false, synthetic: false, type: 'generic' });
    expect(mech(REPORT)).toEqual({ handled: true, synthetic: false, type: 'generic' });
  });
  it('carries type, value, level and flat context, omitting absent optional fields', () => {
    const p = toExceptionEvent(REPORT, ORIGIN, new Map()).properties;
    expect(p).toMatchObject({ $exception_level: 'error', area: 'sign_export', step: 'export', tool: '/sign/', installed: false, sw: true, age: 'under_1m', actions: [] });
    expect((p.$exception_list as { type: string; value: string }[])[0]).toMatchObject({ type: 'TypeError', value: 'TypeError' });
    for (const k of ['$exception_release', 'build', 'translated', 'open', 'diary']) expect(k in p).toBe(false);
    const full = toExceptionEvent({ ...REPORT, build: 'abc1234', translated: true, diary: 'x.1' }, ORIGIN, new Map()).properties;
    expect(full).toMatchObject({ $exception_release: 'abc1234', build: 'abc1234', translated: true, diary: 'x.1' });
  });
  it('adds each cause as its own entry, and shows where a wrapped error was caught', () => {
    const list = toExceptionEvent(REPORT, ORIGIN, new Map(), {
      causes: [{ name: 'RangeError', message: 'deep', stack: ['Inner.js:1:2'] }, { name: 'DOMException', message: '', stack: [] }],
      own: ['Outer.js:3:4'],
    }).properties.$exception_list as { type: string; value: string; mechanism: { type: string }; stacktrace?: { frames: { filename: string }[] } }[];
    expect(list.map((entry) => [entry.type, entry.value, entry.mechanism.type])).toEqual([
      ['TypeError', 'TypeError', 'generic'], ['RangeError', 'deep', 'chained'], ['DOMException', 'DOMException', 'chained'],
    ]);
    expect(list[0].stacktrace?.frames[0].filename).toContain('Outer.js');
    expect(list[1].stacktrace?.frames[0].filename).toContain('Inner.js');
    expect(list[2]).not.toHaveProperty('stacktrace');
  });
  it('says what the device had (PDK-162)', () => {
    const limits = { browser_version: 156, memory_gb: 4, free_storage: 'under_1gb' as const };
    expect(toExceptionEvent(REPORT, ORIGIN, new Map(), { facts: limits }).properties).toMatchObject(limits);
  });
  it('keeps failures of the same step with different causes apart (PDK-162)', () => {
    const of = (failed_with: string) => toExceptionEvent(REPORT, ORIGIN, new Map(), { diagnosis: { pillar: 'work', what: 'x', facts: { failed_with } } }).properties;
    expect(of('DataCloneError').$exception_fingerprint).toBe('TypeError|export|sign|DataCloneError');
    expect(of('QuotaExceededError').$exception_fingerprint).not.toBe(of('DataCloneError').$exception_fingerprint);
  });
  it('groups a diagnosed error by name, step and tool, names the issue, and sends its facts', () => {
    const diagnosis = { pillar: 'document' as const, what: 'stall_run did not finish', facts: { limit_ms: 60000, elapsed_ms: 61000 } };
    const p = toExceptionEvent({ ...REPORT, name: 'StepStalled', step: 'stall_run', tool: '/he/pdf-to-image/' }, ORIGIN, new Map(), { diagnosis }).properties;
    expect(p.$exception_fingerprint).toBe('StepStalled|stall_run|pdf-to-image');
    expect(p.$issue_name).toBe('StepStalled at stall_run on pdf-to-image');
    expect(p.$issue_description).toBe('stall_run did not finish');
    expect(p.facts).toEqual({ limit_ms: 60000, elapsed_ms: 61000 });
    expect(p.pillar).toBe('document');
  });
  it('names the home page tool and leaves a library error to the default grouping', () => {
    const home = toExceptionEvent({ ...REPORT, tool: '/' }, ORIGIN, new Map(), { diagnosis: { pillar: 'code', what: 'w', facts: {} } }).properties;
    expect(home.$exception_fingerprint).toBe('TypeError|export|home');
    expect('facts' in home).toBe(false);
    const plain = toExceptionEvent(REPORT, ORIGIN, new Map()).properties;
    for (const k of ['$exception_fingerprint', '$issue_name', '$issue_description', 'facts', 'pillar']) expect(k in plain).toBe(false);
  });
});
