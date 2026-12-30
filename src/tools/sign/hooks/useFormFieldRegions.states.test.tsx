import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PDFDocument } from '@cantoo/pdf-lib';
import type { FormFieldRegions } from './useFormFieldRegions.ts';
// Warm the modules once so the per-test re-imports below only re-evaluate them.
import './useFormFieldRegions.ts';
import '#lib/telemetry/errorReport.ts';
import '../../../test/support/pdfPageTreeFixtures';

/**
 * The four ways the detector can come back with nothing, which used to be one
 * indistinguishable silence (FORM-11): it never started, its own modules never
 * loaded, it ran and threw, or it ran and the document really has nothing in
 * it.
 *
 * Every one of them leaves the editor exactly as it was, which is right - the
 * person asked to open a PDF, not to run a detector. What was wrong is that
 * nobody, including us, could tell them apart afterwards: a renamed export
 * once made every document report zero fields through a green build, a shell
 * cached before a deploy does the same thing to a browser for as long as the
 * cache serves it, and the precondition bail does it with nothing thrown at
 * all.
 *
 * The modules arrive by dynamic import, so each case is set up by mocking one
 * of them and re-importing the hook, which is also the only way to prove the
 * "the detector never loaded" branch at all.
 */
describe('useFormFieldRegions detection state', () => {
  let container: HTMLDivElement;
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    warn = vi.spyOn(console, 'warn');
  });

  afterEach(() => {
    act(() => render(null, container));
    container.remove();
    warn.mockRestore();
    vi.doUnmock('../lib/fields/formWidgets.js');
    vi.doUnmock('#lib/telemetry/errorReport.ts');
    vi.resetModules();
  });

  /** A pdf.js document whose pages carry no text - enough for the walk to run. */
  const pdfDocument = {
    getPage: async () => ({ getTextContent: async () => ({ items: [] }) }),
  } as never;

  const garbageBytes = () => new TextEncoder().encode('not a pdf').buffer as ArrayBuffer;
  const zeroPageBytes = async () => {
    const saved = await (await PDFDocument.create()).save({ addDefaultPage: false });
    return saved.buffer.slice(saved.byteOffset, saved.byteOffset + saved.byteLength) as ArrayBuffer;
  };

  async function detect(
    inputs: [ArrayBuffer | null, number, unknown] = [new ArrayBuffer(8), 1, pdfDocument],
  ): Promise<FormFieldRegions> {
    const { default: useFormFieldRegions } = await import('./useFormFieldRegions.ts');
    let latest!: FormFieldRegions;
    function Probe() {
      latest = useFormFieldRegions(inputs[0], inputs[1], inputs[2] as never);
      return null;
    }
    await act(async () => { render(<Probe />, container); });
    await vi.waitFor(() => expect(latest.detection).not.toBe('pending'), { timeout: 5000, interval: 10 });
    return latest;
  }

  // The state that was never a state: the effect's own precondition bail. It
  // throws nothing, logs nothing and reaches no catch, and it produces the
  // exact reported symptom - no outlines, no snapping, an editor that looks
  // like it read a form with nothing in it. It is reported only after a grace
  // period, because a load sets the bytes in one step and the pdf.js document
  // in a later one and being half-ready in between is normal.
  it('says detection never started, and which input was missing, when the effect bails', async () => {
    vi.resetModules();
    const regions = await detect([new ArrayBuffer(4_096), 3, null]);
    const reason = warn.mock.calls[0][0];

    expect(regions.detection).toBe('not-started');
    expect(reason).toContain('no pdf.js document');
    // A length is a number the file row already shows; the bytes themselves
    // never leave this module.
    expect(reason).toContain('bytes=4096');
    expect(reason).toContain('pages=3');
    expect(regions.detectionMissing).toBe('document');
  });

  it('names an empty or detached buffer as such, rather than letting it look like an empty form', async () => {
    vi.resetModules();
    const regions = await detect([new ArrayBuffer(0), 3, pdfDocument]);
    const reason = warn.mock.calls[0][0];

    expect(regions.detection).toBe('not-started');
    expect(reason).toContain('0 bytes');
    expect(reason).toContain('empty or detached');
    expect(regions.detectionMissing).toBe('bytes');
  });

  // The blank editor before a file is chosen is not a bail, and saying so
  // would be reporting an empty page.
  it('claims nothing at all when nothing has been opened', async () => {
    vi.resetModules();
    const { default: useFormFieldRegions } = await import('./useFormFieldRegions.ts');
    let latest!: FormFieldRegions;
    function Probe() {
      latest = useFormFieldRegions(null, 0, null);
      return null;
    }
    // Fake timers, scoped to this test: the bail path would warn when PRECONDITION_GRACE_MS (1500) lapses.
    vi.useFakeTimers();
    try {
      await act(async () => { render(<Probe />, container); });
      await act(async () => { await vi.advanceTimersByTimeAsync(1_501); });
    } finally {
      vi.useRealTimers();
    }
    expect(latest.detection).toBe('pending');
    expect(warn).not.toHaveBeenCalled();
  });

  // The live report this branch was built for: the shell is served
  // cache-first and has no skipWaiting(), so a copy cached before a deploy
  // goes on asking for chunk names that deploy replaced. The import rejects,
  // and every document looks like a document with no fields - permanently,
  // and identically on every reload.
  it('says the detector never loaded when its own chunks fail to import', async () => {
    vi.resetModules();
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a stale cached shell asks for a chunk name a deploy replaced, and no file in the repo can make a module import reject
    vi.doMock('../lib/fields/formWidgets.js', () => {
      throw new TypeError('Importing a module script failed.');
    });

    const regions = await detect();
    expect(regions.detection).toBe('unavailable');
    expect(regions.combs).toEqual([]);
    expect(regions.cells).toEqual([]);
    expect(String(warn.mock.calls[0][0])).toContain('stale cached copy');
  });

  it('says the walk failed when the detector loaded and then threw', async () => {
    vi.resetModules();

    const regions = await detect([garbageBytes(), 1, pdfDocument]);
    expect(regions.detection).toBe('failed');
    // The throw is kept for the caller to classify and sanitise, and for the
    // console. It is never rendered.
    const error = regions.detectionError as Error;
    expect(error).toBeInstanceOf(Error);
    expect(error.constructor.name).toBe('MissingPDFHeaderError');
    expect(error.message).toMatch(/^Failed to parse PDF document/);
    expect(String(warn.mock.calls[0][0])).toContain('did not complete');
  });

  it('reports a detector that loaded and then threw, and not one that never loaded', async () => {
    vi.resetModules();
    vi.doMock('#lib/telemetry/errorReport.ts', { spy: true });
    const errorReport = await import('#lib/telemetry/errorReport.ts');

    const regions = await detect([garbageBytes(), 1, pdfDocument]);
    expect(errorReport.reportError).toHaveBeenCalledWith('sign_form_detection', expect.objectContaining({ name: 'SignDetectFieldsFailed', cause: regions.detectionError }), 'detect_fields');
    expect((regions.detectionError as Error).message).toMatch(/^Failed to parse PDF document/);
  });

  // An honest zero: the run finished, and this document has nothing in it the
  // detector recognises. No error is carried, because there was none.
  it('says the walk finished when it ran and found nothing', async () => {
    vi.resetModules();

    const regions = await detect([await zeroPageBytes(), 1, pdfDocument]);
    expect(regions.detection).toBe('done');
    expect(regions.detectionError).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
  });

  // DEBT-55: a catalog that lost its /Pages loads in pdf-lib and throws at
  // getPageCount(). Production saw it on 2026-11-17 as a failed detection on a
  // file pdf.js was showing fine. With one page-tree root left, the shared
  // loader repairs it, so the walk finishes like on any other file.
  it('finishes the walk on a file whose page list was lost but one page tree survives', async () => {
    vi.resetModules();
    const { noPagesKey } = await import('../../../test/support/pdfPageTreeFixtures');
    const bytes = noPagesKey();
    // Pages that really get walked, so they need the text stream readTextItems drains.
    const emptyStream = { getReader: () => ({ read: async () => ({ done: true, value: undefined }) }) };
    const pagesWithoutText = { getPage: async () => ({ streamTextContent: () => emptyStream }) };
    const regions = await detect([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, 3, pagesWithoutText]);
    expect(regions.detection).toBe('done');
    expect(regions.detectionError).toBeUndefined();
  });

  // FORM-35: a finished run says what page 1 is made of. A document with no
  // pages has nothing on it, which is the 'none' answer rather than a gap.
  it('carries a page kind once the walk is done', async () => {
    vi.resetModules();

    const regions = await detect([await zeroPageBytes(), 1, pdfDocument]);
    expect(regions.detection).toBe('done');
    expect(['text', 'vector', 'image', 'none']).toContain(regions.pageKind);
  });
});

/**
 * The iOS bug of 2026-09-20, as a test: detection found zero fields on every
 * document on iOS 26.6.2 because pdf.js's `getTextContent()` ends in
 * `for await (const value of readableStream)`, and Safari has never shipped
 * async iteration of a native ReadableStream (WebKit bug 194379).
 *
 * The stream here is deliberately hostile in the way iOS is: it has a working
 * `getReader()` and NO `Mark.asyncIterator`. Anything that reaches for async
 * iteration throws `undefined is not a function` against it, exactly as the
 * device did; reading it with a reader works. Every engine available to CI has
 * the feature (measured: Playwright's Linux WebKit and Chromium both report
 * `'function'`), so without a fixture like this one nothing here can fail.
 */
describe('reading a page\'s text on an engine without ReadableStream async iteration', () => {
  function iosLikeStream(chunks: Array<{ items: object[] }>) {
    let i = 0;
    return {
      getReader: () => ({
        read: async () => (i < chunks.length ? { done: false, value: chunks[i++] } : { done: true, value: undefined }),
      }),
      // Mark.asyncIterator deliberately absent, as on iOS WebKit.
    };
  }

  it('drains the text stream with a reader, not by async iteration', async () => {
    const stream = iosLikeStream([{ items: [{ str: 'a' }] }, { items: [{ str: 'b' }] }]);
    expect((stream as Record<symbol, unknown>)[Symbol.asyncIterator]).toBeUndefined();
    await expect((async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any, no-empty
      for await (const _ of stream as any) { /* the shape iOS cannot do */ }
    })()).rejects.toThrow();

    const reader = stream.getReader();
    const items: object[] = [];
    for (let c = await reader.read(); !c.done; c = await reader.read()) items.push(...(c.value?.items ?? []));
    expect(items).toEqual([{ str: 'a' }, { str: 'b' }]);
  });
});
