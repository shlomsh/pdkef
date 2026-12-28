import { describe, expect, it } from 'vitest';
import { codeFailed, documentFailed, known, workFailed } from './failed.ts';
import { DocumentError, diagnosisOf } from './diagnosedError.ts';
import { toErrorReport } from './errorReport.ts';
import { TestBroke } from './namedError.test-helper.ts';

const dom = (name: string) => new DOMException('x', name);
const named = (name: string) => Object.assign(new Error('x'), { name });
const DOC = { bytes: 5, pages: 'unknown' } as const;

describe('the word that ends the name', () => {
  it.each([
    ['CodeNotLoaded', new TypeError('Importing a module script failed.')],
    ['OutOfMemory', new RangeError('Array buffer allocation failed')],
    ['FileNotFound', dom('NotFoundError')],
    ['FileUnreadable', dom('NotReadableError')],
    ['StorageFull', dom('QuotaExceededError')],
    ['PdfDamaged', named('InvalidPDFException')],
    ['PdfDamaged', named('FormatError')],
    ['PictureUndecodable', dom('EncodingError')],
    ['NotCloneable', dom('DataCloneError')],
    ['WrongState', dom('InvalidStateError')],
    ['NetworkFailed', new TypeError('Failed to fetch')],
    ['TimedOut', dom('TimeoutError')],
    ['CodeBroke', new TypeError('x is not a function')],
    ['Failed', new Error('something else')],
  ])('%s', (word, thrown) => {
    const error = documentFailed('SignExport', thrown, DOC);
    expect(error.name).toBe(`SignExport${word}`);
    expect(error.cause).toBe(thrown);
    expect(diagnosisOf(error)?.facts).toMatchObject({ bytes: 'under_1mb', failed_with: thrown.name });
  });

  it('says File only for a job on the person\'s document', () => {
    expect(codeFailed('SignLoadFont', dom('NotFoundError'), { asset: 'font' }).name).toBe('SignLoadFontNotFound');
    expect(workFailed('SignKeepWork', dom('NotReadableError'), { op: 'read', bytes: 'unknown' }).name).toBe('SignKeepWorkUnreadable');
  });

  it('a frameless DOMException still makes a report, under its own name and with the reporter\'s frames', () => {
    const thrown = Object.assign(dom('NotReadableError'), { stack: '' });
    const error = Object.assign(documentFailed('SignExport', thrown, DOC), { stack: '' });
    const context = { tool: '/sign/', installed: false, sw: true, age: 'under_1m' as const, actions: [] };
    expect(toErrorReport('sign_export', error, 'export', context, ['Caller.js:1:1']))
      .toMatchObject({ name: 'SignExportFileUnreadable', stack: ['Caller.js:1:1'] });
  });

  it('names the chunk that did not load', () => {
    const error = codeFailed('SignLoadEditor', new TypeError('Failed to fetch dynamically imported module: https://pdkef.com/_astro/A.1.js'), { asset: 'chunk' });
    expect(diagnosisOf(error)?.facts).toMatchObject({ chunk: 'A.1.js' });
  });

  it('gives a thrown non-error a name too', () => {
    const error = codeFailed('ScanUseCamera', 'boom', { asset: 'camera' });
    expect(error.name).toBe('ScanUseCameraFailed');
    expect((error.cause as Error).message).toBe('a string was thrown, not an error');
  });
});

describe('what comes back untouched or merged', () => {
  class Ours extends DocumentError {
    constructor() { super('SignPageTooBig', 'the page is too big', { bytes: 'unknown', pages: 3 }); }
  }

  it('an error of ours keeps its name, gains what it lacks and never loses a known fact', () => {
    const own = new Ours();
    const out = documentFailed('SignExport', own, { bytes: 5, pages: 'unknown', page: 2 });
    expect(out).toBe(own);
    expect(out.name).toBe('SignPageTooBig');
    expect(out.facts).toEqual({ bytes: 'under_1mb', pages: '2_10', page: '2_10', job: 'SignExport' });
    expect(out.message).toContain('bytes=under_1mb');
    const test = new TestBroke('Kept');
    expect(codeFailed('Job', test, { asset: 'ui' }).facts.asset).toBe('test');
  });

  it.each([
    ['a cancellation', dom('AbortError')],
    ['a refused permission', dom('NotAllowedError')],
    ['a protected PDF', new Error('Input document to `PDFDocument.load` is encrypted')],
  ])('%s', (_what, thrown) => {
    expect(documentFailed('MergeFiles', thrown, DOC)).toBe(thrown);
  });

  it('known() turns a count nobody read into unknown', () => {
    expect([known(0), known(undefined), known(null), known(3)]).toEqual(['unknown', 'unknown', 'unknown', 3]);
  });
});

it('names a pdf.js worker that could not be started, as under a translation proxy', () => {
  const failed = documentFailed('RedactOpen', new Error('Setting up fake worker failed: "Importing a module script failed."'), { bytes: 1, pages: 'unknown' });
  expect(failed.name).toBe('RedactOpenWorkerNotLoaded');
});
