import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { reportError } from '../telemetry/errorReport.ts';
import { codeLoadFacts } from '../telemetry/codeLoadFacts.ts';
import { PdfOpenTimedOut } from './pdfErrors.ts';
import { PDFJS_IMPORT_LIMIT_MS, pdfjsWithinLimit, stuckPdfjsImport } from './pdfjsImportDeadline.ts';

vi.mock('../telemetry/errorReport.ts', { spy: true });
// Called through: Node has no Resource Timing, so only which file the facts are about can be checked here.
vi.mock('../telemetry/codeLoadFacts.ts', { spy: true });

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(reportError).mockClear();
  vi.mocked(codeLoadFacts).mockClear();
});
afterEach(() => {
  vi.useRealTimers();
});

// An import the test lets arrive at its end, so the stuck state it leaves behind ends with the test.
let arriveLate: () => void = () => {};
const late = () => new Promise<never>((resolve) => { arriveLate = () => resolve(undefined as never); });
afterEach(async () => {
  arriveLate();
  await Promise.resolve();
});

it('a pdf.js import that never arrives fails as the open timing out at pdfjs_import, with the network facts, reported once', async () => {
  const opened = pdfjsWithinLimit(late(), { purpose: 'compress', bytes: 2_000_000 });
  const settled = opened.then(() => 'resolved', (error: unknown) => error);

  await vi.advanceTimersByTimeAsync(PDFJS_IMPORT_LIMIT_MS - 1);
  expect(reportError).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);

  const error = await settled;
  expect(error).toBeInstanceOf(PdfOpenTimedOut);
  expect((error as PdfOpenTimedOut).facts).toMatchObject({ purpose: 'compress', stage: 'pdfjs_import', by: 'silence' });
  // The network facts are about pdf.js itself, the file waited on, not its worker.
  expect(codeLoadFacts).toHaveBeenCalledWith('pdfjs');
  expect(reportError).toHaveBeenCalledTimes(1);
  expect(vi.mocked(reportError).mock.calls[0]!.slice(0, 3)).toEqual(['pdf_render', error, 'deadline_pdfjs_import']);
});

it('hands back pdf.js itself when the import arrives in time, and reports nothing', async () => {
  const lib = { getDocument: () => {} };
  await expect(pdfjsWithinLimit(Promise.resolve(lib), { purpose: 'to_image', bytes: 10 })).resolves.toBe(lib);
  await vi.advanceTimersByTimeAsync(PDFJS_IMPORT_LIMIT_MS * 2);
  expect(reportError).not.toHaveBeenCalled();
});

it('passes a failed import on unchanged, for the caller to tell a missing chunk from a hang', async () => {
  const failed = Object.assign(new Error('Failed to fetch dynamically imported module'), { name: 'TypeError' });
  await expect(pdfjsWithinLimit(Promise.reject(failed), { purpose: 'scan_sheets', bytes: 10 })).rejects.toBe(failed);
  expect(reportError).not.toHaveBeenCalled();
});

// A tool whose next step needs pdf.js can fail at once instead of waiting a second limit on the same stuck download.
it('names the timed-out import as stuck until that import settles, and only then', async () => {
  let arrive!: (lib: object) => void;
  const importing = new Promise<object>((resolve) => { arrive = resolve; });
  expect(stuckPdfjsImport()).toBeNull();

  const opened = pdfjsWithinLimit(importing, { purpose: 'encryption_check', bytes: 10 }).then(() => 'resolved', (error: unknown) => error);
  await vi.advanceTimersByTimeAsync(PDFJS_IMPORT_LIMIT_MS - 1);
  expect(stuckPdfjsImport()).toBeNull();
  await vi.advanceTimersByTimeAsync(1);
  const timedOut = await opened;
  expect(timedOut).toBeInstanceOf(PdfOpenTimedOut);
  expect(stuckPdfjsImport()).toBe(timedOut);

  arrive({});
  await vi.advanceTimersByTimeAsync(0);
  expect(stuckPdfjsImport()).toBeNull();
});

it('clears the stuck import when it fails instead, so the next try asks again', async () => {
  let fail!: (error: Error) => void;
  const importing = new Promise<object>((_resolve, reject) => { fail = reject; });
  const opened = pdfjsWithinLimit(importing, { purpose: 'thumbnails', bytes: 10 }).then(() => 'resolved', (error: unknown) => error);
  await vi.advanceTimersByTimeAsync(PDFJS_IMPORT_LIMIT_MS);
  expect(stuckPdfjsImport()).toBe(await opened);

  fail(new TypeError('Failed to fetch dynamically imported module'));
  await vi.advanceTimersByTimeAsync(0);
  expect(stuckPdfjsImport()).toBeNull();
});
