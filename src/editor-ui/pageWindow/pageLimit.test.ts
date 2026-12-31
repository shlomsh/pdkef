import { describe, expect, it } from 'vitest';
import { WorkError } from '#lib/telemetry/diagnosedError.ts';
import { LOWEST_LIMIT_BYTES, isDeviceTrouble, lowerPageLimit, readPageLimit } from './pageLimit.ts';

const MB = 1024 ** 2;
const GB = 1024 ** 3;
const DAY = 24 * 60 * 60 * 1000;

function memoryStore(): Pick<Storage, 'getItem' | 'setItem'> & { all: Map<string, string> } {
  const all = new Map<string, string>();
  return { all, getItem: (key) => all.get(key) ?? null, setItem: (key, value) => { all.set(key, value); } };
}
const blocked = { getItem: () => { throw new DOMException('no', 'SecurityError'); }, setItem: () => { throw new DOMException('no', 'SecurityError'); } };

describe('the limit a device starts with and learns', () => {
  it('starts from the device: less memory, less room, and never above 1 GB', () => {
    expect(readPageLimit('redact', 2, memoryStore())).toBe(256 * MB);
    expect(readPageLimit('redact', 64, memoryStore())).toBe(GB);
    expect(readPageLimit('redact', undefined, memoryStore())).toBe(GB);
    expect(readPageLimit('redact', undefined, memoryStore(), Date.now(), true), 'a phone or tablet').toBe(512 * MB);
  });

  it('halves at a sign of trouble, and a later visit starts from there', () => {
    const store = memoryStore();
    expect(lowerPageLimit(8, { tool: 'redact', store })).toBe(512 * MB);
    expect(readPageLimit('redact', 8, store)).toBe(512 * MB);
    expect(lowerPageLimit(8, { tool: 'redact', store })).toBe(256 * MB);
    expect(readPageLimit('redact', 8, store)).toBe(256 * MB);
  });

  it('stops at the lowest limit, and never goes above what the device starts with', () => {
    const store = memoryStore();
    for (let i = 0; i < 10; i += 1) lowerPageLimit(8, { tool: 'redact', store });
    expect(readPageLimit('redact', 8, store)).toBe(LOWEST_LIMIT_BYTES);
    expect(lowerPageLimit(0.5, { tool: 'redact', store: memoryStore() }), 'a device that starts lower than that stays where it is').toBe(64 * MB);
    expect(readPageLimit('redact', 0.5, store)).toBe(64 * MB);
  });

  it('starts over four weeks after the last trouble', () => {
    const store = memoryStore();
    lowerPageLimit(8, { tool: 'redact', store, now: 0 });
    expect(readPageLimit('redact', 8, store, 27 * DAY)).toBe(512 * MB);
    expect(readPageLimit('redact', 8, store, 29 * DAY)).toBe(GB);
    expect(lowerPageLimit(8, { tool: 'redact', store, now: 29 * DAY }), 'and halves from the start again').toBe(512 * MB);
  });

  it('keeps the limit and its day, and nothing about the document', () => {
    const store = memoryStore();
    lowerPageLimit(8, { tool: 'redact', store, now: 5 });
    expect([...store.all.values()].map((value) => JSON.parse(value))).toEqual([{ limit: 512 * MB, at: 5 }]);
  });

  it('remembers each tool apart, Redact under the key it always had', () => {
    const store = memoryStore();
    lowerPageLimit(8, { tool: 'redact', store });
    expect(readPageLimit('highlight', 8, store)).toBe(GB);
    lowerPageLimit(8, { tool: 'highlight', store });
    expect([...store.all.keys()]).toEqual(['pdf-toolkit:redact-page-limit:v1', 'pdf-toolkit:highlight-page-limit:v1']);
  });

  it('falls back to the starting limit when storage is blocked or holds something else', () => {
    expect(readPageLimit('redact', 8, blocked)).toBe(GB);
    expect(lowerPageLimit(8, { tool: 'redact', store: blocked }), 'still lower for this visit').toBe(512 * MB);
    for (const value of ['', 'null', '{"limit":"1"}', '{"limit":-5,"at":0}', '7']) {
      expect(readPageLimit('redact', 8, { getItem: () => value, setItem: () => {} }, 0)).toBe(GB);
    }
  });
});

describe('isDeviceTrouble', () => {
  class Wrapped extends WorkError { constructor(cause: unknown) { super('RedactExportFailed', 'the export failed', { op: 'write', bytes: 'unknown' }, { cause }); } }
  const named = (name: string, facts?: object) => Object.assign(new Error('x'), { name, facts });

  it.each([
    ['the browser running out of memory', new RangeError('Array buffer allocation failed')],
    ['the same inside an error of ours', new Wrapped(new RangeError('Out of memory'))],
    ['a canvas the browser would not give', named('PageCanvasRefused')],
    ['pages that stopped drawing', named('RedactPagesStalled')],
    ['highlight pages that stopped drawing', named('HighlightPagesStalled')],
    ['a download that stopped moving', named('RedactExportStalled')],
    ['a save that stopped moving', named('DraftStoreTransactionStalled')],
    ['an open that stalled on the file itself', named('PdfOpenTimedOut', { received: true })],
  ])('counts %s', (_label, error) => {
    expect(isDeviceTrouble(error)).toBe(true);
  });

  it.each([
    ['an open still waiting for the PDF reader to download', named('PdfOpenTimedOut', { received: false })],
    ['a page the PDF reader cannot draw', named('UnknownErrorException')],
    ['a full disk', named('QuotaExceededError')],
    ['something that is no error', 'out of memory'],
  ])('does not count %s', (_label, error) => {
    expect(isDeviceTrouble(error)).toBe(false);
  });
});
