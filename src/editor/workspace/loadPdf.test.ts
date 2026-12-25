import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadPdf } from './loadPdf.ts';
import { getPdfjs } from '#lib/pdf/loadPdfjs.js';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { recentSteps, resetStepsForTest } from '#lib/telemetry/stepDiary.ts';
import { buildPdf } from '../../test/support/redactCheckPdfs.test-helper.ts';
import { getDocument, type PDFDocumentLoadingTask } from 'pdfjs-dist';
import '../../test/support/realPdfjs.ts';
import { drainPromises } from '../../test/support/drainPromises.ts';

// The shipped pdf.js runs for real; the spies only read which loading tasks it opened.
vi.mock('#lib/pdf/loadPdfjs.js', { spy: true });
vi.mock('#lib/telemetry/errorReport.ts', { spy: true });
vi.mock('pdfjs-dist', { spy: true });

/** The loading task of every getDocument call so far, in order. */
const openedTasks = (): PDFDocumentLoadingTask[] => vi.mocked(getDocument).mock.results.map((r) => r.value as PDFDocumentLoadingTask);

// Real PDFs: built with pdf-lib, and the repo's encrypted fixtures.
const fixture = (name: string) => new Uint8Array(readFileSync(`${process.cwd()}/src/lib/__fixtures__/encrypted/${name}.pdf`));
const toBuffer = (bytes: Uint8Array) => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
const page = (lines: string[]) => ({ lines });

beforeEach(() => {
  resetStepsForTest();
  vi.mocked(getPdfjs).mockClear();
  vi.mocked(getDocument).mockClear();
});

afterEach(() => {
  // Whatever a test left open is released, so no loading task outlives it.
  for (const task of openedTasks()) void task.destroy();
});

let plainBytes: Uint8Array;
beforeAll(async () => { plainBytes = await buildPdf([page(['one'])]); });

function options(overrides: Record<string, unknown> = {}) {
  return {
    file: new File(['%PDF-1.4'], 'document.pdf', { type: 'application/pdf' }),
    bytes: toBuffer(plainBytes),
    loadIdRef: { current: 0 },
    loadControllerRef: { current: null as { cancel: () => void } | null },
    initialize: vi.fn(),
    onDocument: vi.fn(),
    setStatus: vi.fn(),
    setAnnouncement: vi.fn(),
    setSlowOpen: vi.fn(),
    ...overrides,
  };
}

const stepCodes = (diary: string) => diary.split(' ').filter(Boolean).map((token) => token.slice(0, -2));

describe('an open that runs out of memory (PDK-163)', () => {
  it('says so with the file size, does not blame the file, and is reported by name', async () => {
    vi.spyOn(console, 'error');
    vi.mocked(reportError).mockClear();
    const setLoadFailure = vi.fn();
    const config = options({ setLoadFailure, onDocument: async () => { throw new RangeError('Array buffer allocation failed'); } });
    await loadPdf(config);
    expect(config.setAnnouncement).toHaveBeenLastCalledWith(expect.stringContaining('ran out of memory. Your file is 8 B'));
    expect(setLoadFailure).toHaveBeenLastCalledWith('out-of-memory');
    expect(vi.mocked(reportError).mock.calls[0]![1].name).toMatch(/OpenOutOfMemory$/);
  });
});

describe('loadPdf writes its steps to the diary (PDK-146)', () => {
  const only = (codes: string[], keep: string[]) => codes.filter((c) => keep.includes(c));

  it('a fresh open leaves open_new, doc_req, doc_ok, open_ok in order', async () => {
    await loadPdf(options());
    expect(only(stepCodes(recentSteps()), ['open_new', 'open_saved', 'doc_req', 'doc_ok', 'open_ok'])).toEqual(['open_new', 'doc_req', 'doc_ok', 'open_ok']);
  });

  it('a restored open starts with open_saved', async () => {
    await loadPdf(options({ restored: true }));
    expect(stepCodes(recentSteps())[0]).toBe('open_saved');
  });

  const stalled = async (importHangs: boolean) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
    try {
      let seen = '';
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: reads the diary at the moment of the report, which the spy alone cannot show.
      vi.mocked(reportError).mockImplementationOnce(() => { seen = recentSteps(); });
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the engine import never settling is a network hang jsdom cannot show.
      if (importHangs) vi.mocked(getPdfjs).mockImplementationOnce(() => new Promise(() => {}));
      const loading = loadPdf(options());
      if (!importHangs) await vi.mocked(getPdfjs).mock.results[0].value;
      vi.advanceTimersByTime(20_001);
      if (!importHangs) await loading; // a hung import never settles
      return stepCodes(seen);
    } finally {
      vi.useRealTimers();
    }
  };

  it('an import that hangs reports a diary ending open_stall with no doc_req', async () => {
    const codes = await stalled(true);
    expect(codes.at(-1)).toBe('open_stall');
    expect(codes).not.toContain('doc_req');
  });

  it('a parse that hangs reports a diary with doc_req, ending open_stall', async () => {
    const codes = await stalled(false);
    expect(codes).toContain('doc_req');
    expect(codes.at(-1)).toBe('open_stall');
  });
});

describe('loadPdf lifecycle', () => {
  it('cancels a superseded loading task and only lets the replacement write state', async () => {
    const firstBytes = await buildPdf([page(['first']), page(['second'])]);
    const shared = options({ bytes: toBuffer(firstBytes) });
    const first = loadPdf(shared);
    // loadPdf awaits this same promise before it opens its task, so by the time this resumes the first task exists
    // and no pdf.js work (a macrotask) has run: the replacement lands while the first is still loading.
    await vi.mocked(getPdfjs).mock.results[0].value;
    expect(openedTasks()).toHaveLength(1);
    const firstTask = openedTasks()[0];
    const destroyFirst = vi.spyOn(firstTask, 'destroy');
    const second = loadPdf({ ...shared, bytes: toBuffer(plainBytes), file: new File(['%PDF-1.4'], 'replacement.pdf', { type: 'application/pdf' }) });
    await second;

    expect(destroyFirst).toHaveBeenCalledOnce();
    expect(firstTask.destroyed).toBe(true);
    expect(shared.onDocument).toHaveBeenCalledTimes(1);
    const [secondDocument, isCurrent] = shared.onDocument.mock.calls[0];
    expect(secondDocument).toBe(await openedTasks()[1].promise);
    expect(secondDocument.numPages).toBe(1);
    expect(isCurrent).toEqual(expect.any(Function));
    expect(shared.setStatus).toHaveBeenLastCalledWith('editing');

    // The superseded load settles too (destroying a pending task rejects it) and cannot write after replacement.
    await first;
    await drainPromises();
    expect(shared.onDocument).toHaveBeenCalledTimes(1);
    expect(shared.setStatus).toHaveBeenLastCalledWith('editing');
  });

  it('drops and releases a superseded load whose document arrives after the replacement', async () => {
    const gate = Promise.withResolvers<void>();
    let parsed: Promise<unknown> | undefined;
    // A real loading task whose parsed document is handed over only once `gate` opens, as a load that settles late does.
    const holdOpen = (task: PDFDocumentLoadingTask) => {
      parsed = task.promise;
      Object.defineProperty(task, 'promise', { value: task.promise.then((doc) => gate.promise.then(() => doc)) });
      return task;
    };
    const { getDocument: realGetDocument } = await vi.importActual<typeof import('pdfjs-dist')>('pdfjs-dist');
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the first load's document arrives late (a held real task); pdf.js has no way to be slow on demand
    vi.mocked(getDocument).mockImplementationOnce((params) => holdOpen(realGetDocument(params as never)));
    const shared = options({ bytes: toBuffer(await buildPdf([page(['first']), page(['second'])])) });
    const first = loadPdf(shared);
    await vi.waitUntil(() => parsed !== undefined);
    await parsed; // pdf.js has really parsed the first file; only its hand-over to loadPdf is still held
    const second = loadPdf({ ...shared, bytes: toBuffer(plainBytes), file: new File(['%PDF-1.4'], 'replacement.pdf', { type: 'application/pdf' }) });
    await second;
    expect(shared.onDocument).toHaveBeenCalledTimes(1);
    const [secondDocument] = shared.onDocument.mock.calls[0];
    expect(secondDocument.numPages).toBe(1);

    gate.resolve();
    await first;
    await drainPromises();

    expect(shared.onDocument).toHaveBeenCalledTimes(1);
    expect(shared.onDocument.mock.calls[0][0]).toBe(secondDocument);
    expect(openedTasks()[0].destroyed).toBe(true);
    expect(openedTasks()[1].destroyed).toBe(false);
    expect(shared.setStatus).toHaveBeenLastCalledWith('editing');
  });

  it('a superseded load writes no doc_ok, only the replacement does (PDK-146)', async () => {
    const gate = Promise.withResolvers<void>();
    let parsed: Promise<unknown> | undefined;
    const holdOpen = (task: PDFDocumentLoadingTask) => {
      parsed = task.promise;
      Object.defineProperty(task, 'promise', { value: task.promise.then((doc) => gate.promise.then(() => doc)) });
      return task;
    };
    const { getDocument: realGetDocument } = await vi.importActual<typeof import('pdfjs-dist')>('pdfjs-dist');
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the first load's document arrives late (a held real task); pdf.js has no way to be slow on demand
    vi.mocked(getDocument).mockImplementationOnce((params) => holdOpen(realGetDocument(params as never)));
    const shared = options();
    const first = loadPdf(shared);
    await vi.waitUntil(() => parsed !== undefined);
    await parsed;
    await loadPdf({ ...shared, file: new File(['%PDF-1.4'], 'replacement.pdf', { type: 'application/pdf' }) });
    gate.resolve();
    await first;
    await drainPromises();

    const codes = stepCodes(recentSteps());
    expect(codes.filter((c) => c === 'doc_ok')).toHaveLength(1);
    expect(codes.lastIndexOf('doc_ok')).toBeGreaterThan(codes.lastIndexOf('open_new'));
  });

  it('an open document no longer points back at its load, so a file that was replaced can be freed (PDK-165)', async () => {
    await loadPdf(options());
    expect(openedTasks()[0].destroyed).toBe(false);
    expect(openedTasks()[0].onProgress).toBeNull();
  });

  it('destroys the active document when its owner unmounts', async () => {
    const config = options();

    await loadPdf(config);
    const [document] = config.onDocument.mock.calls[0];
    // pdf.js's document has no destroy of its own: it is released through the loading task it belongs to.
    expect(document.loadingTask).toBe(openedTasks()[0]);
    expect(document.loadingTask.destroyed).toBe(false);
    config.loadControllerRef.current?.cancel();

    expect(document.loadingTask.destroyed).toBe(true);
  });

  // PDK-144: a slow open is not a failed one. The card says why it is slow, and the file opens when it is ready.
  describe('an open that passes 20s', () => {
    const FAKED = { toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] } as const; // pdf.js hangs under full fake timers
    /** Opens, lets `during` run once pdf.js's task exists, and passes the limit with the load still under way. */
    const slow = async (overrides: Record<string, unknown> = {}, during: () => void = () => {}) => {
      vi.useFakeTimers({ toFake: [...FAKED.toFake] });
      const config = options(overrides);
      const loading = loadPdf(config);
      await vi.mocked(getPdfjs).mock.results[0].value;
      during();
      vi.advanceTimersByTime(20_001);
      vi.useRealTimers();
      return { config, loading, why: () => config.setSlowOpen.mock.calls.map(([w]: unknown[]) => w) };
    };
    const received = () => openedTasks()[0].onProgress?.({ loaded: 1, total: 1 });
    afterEach(() => { vi.useRealTimers(); });

    it.each([[false], [true]])('says why, keeps going and opens the file by itself (restored: %s)', async (restored) => {
      const { config, loading, why } = await slow({ restored });
      expect(why()).toEqual([null, 'reader']);
      expect(config.setStatus.mock.calls).toEqual([['loading']]);
      // The tiny known-good PDF tried meanwhile is released once the report has its answer; the file's own task goes on.
      expect(openedTasks().map((task) => task.destroyed)).toEqual([false, true]);
      await loading;
      expect(config.onDocument).toHaveBeenCalledOnce();
      expect(config.setStatus.mock.calls).toEqual([['loading'], ['editing']]);
      // The reader took the file late, so the card moved on to the file, then left.
      expect(why()).toEqual([null, 'reader', 'file', null]);
    });

    it('names the file, not the reader, once the reader has it', async () => {
      const { why, loading } = await slow({}, received);
      expect(why()).toEqual([null, 'file']);
      await loading;
    });

    it('a newer pick takes over, and the slow one leaves its card alone', async () => {
      const { config, loading, why } = await slow();
      await loadPdf({ ...config, file: new File(['%PDF-1.4'], 'next.pdf', { type: 'application/pdf' }) });
      await loading;
      expect(config.onDocument).toHaveBeenCalledOnce();
      expect(why()).toEqual([null, 'reader', null, null]);
    });

    it('a slow open that then fails says so, and the slow card leaves', async () => {
      vi.spyOn(console, 'error');
      const { config, loading, why } = await slow({ bytes: toBuffer(plainBytes.slice(0, 40)) }, received);
      await loading;
      expect(config.setStatus).toHaveBeenLastCalledWith('error');
      expect(why().at(-1)).toBeNull();
    });

    it('an open within the limit never shows the card', async () => {
      const config = options();
      await loadPdf(config);
      expect(config.setSlowOpen.mock.calls.filter(([w]: unknown[]) => w !== null)).toEqual([]);
    });
  });

  // A person on another tab or with a closed laptop is never failed or reported for it.
  describe('the open limit counts only visible, awake time', () => {
    const showAs = (state: 'visible' | 'hidden') => {
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no way to hide a tab.
      Object.defineProperty(globalThis.document, 'visibilityState', { configurable: true, get: () => state });
      globalThis.document.dispatchEvent(new Event('visibilitychange'));
    };
    afterEach(() => {
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: undoes the visibility stub above.
      Reflect.deleteProperty(globalThis.document, 'visibilityState');
    });

    it('a page hidden for longer than the limit does not time out, and times out after the limit of visible time', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
      try {
        vi.mocked(reportError).mockClear();
        const config = options();
        const loading = loadPdf(config);
        await vi.mocked(getPdfjs).mock.results[0].value;
        vi.advanceTimersByTime(5_000);
        showAs('hidden');
        vi.advanceTimersByTime(60_000);
        expect(config.setSlowOpen).not.toHaveBeenCalledWith('reader');
        expect(reportError).not.toHaveBeenCalled();
        showAs('visible');
        vi.advanceTimersByTime(14_000);
        expect(config.setSlowOpen).not.toHaveBeenCalledWith('reader');
        vi.advanceTimersByTime(1_001);
        expect(config.setSlowOpen).toHaveBeenLastCalledWith('reader');
        vi.useRealTimers();
        await loading;
        expect(vi.mocked(reportError).mock.calls[0][2]).toBe('load_timeout_parse');
      } finally {
        vi.useRealTimers();
      }
    });
  });

  // A hung open used to be invisible to us: the timeout told the person but reported nothing.
  describe('a timed-out open is reported with the stage it stuck at', () => {
    it('stuck parsing: one report, step load_timeout_parse, named PdfOpenTimedOut', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
      try {
        vi.mocked(reportError).mockClear();
        const loading = loadPdf(options());
        await vi.mocked(getPdfjs).mock.results[0].value;
        vi.advanceTimersByTime(20_001);
        await loading;

        expect(reportError).toHaveBeenCalledOnce();
        const [kind, error, step] = vi.mocked(reportError).mock.calls[0];
        expect(kind).toBe('pdf_render');
        expect((error as Error).name).toBe('PdfOpenTimedOut');
        expect(step).toBe('load_timeout_parse');
      } finally {
        vi.useRealTimers();
      }
    });

    it('stuck importing pdf.js: step load_timeout_pdfjs_import', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
      try {
        vi.mocked(reportError).mockClear();
        // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the engine import never settling is a network hang jsdom cannot show.
        vi.mocked(getPdfjs).mockImplementationOnce(() => new Promise(() => {}));
        const config = options();
        void loadPdf(config);
        vi.advanceTimersByTime(20_001);

        expect(config.setSlowOpen).toHaveBeenLastCalledWith('reader');
        expect(reportError).toHaveBeenCalledOnce();
        const [kind, error, step] = vi.mocked(reportError).mock.calls[0];
        expect(kind).toBe('pdf_render');
        expect((error as Error).name).toBe('PdfOpenTimedOut');
        expect(step).toBe('load_timeout_pdfjs_import');
      } finally {
        vi.useRealTimers();
      }
    });

    describe('what the reader and the device were doing (PDK-144)', () => {
      const stalledFacts = () => (vi.mocked(reportError).mock.calls[0][1] as unknown as { facts: Record<string, unknown> }).facts;
      /** A worker that never replies: pdf.js's task stays pending however long the open waits. */
      const stuckTask = () => {
        const never = new Promise(() => {});
        return { promise: never, _worker: { promise: never, port: null }, destroy: async () => {} } as unknown as PDFDocumentLoadingTask;
      };

      it('the file hangs but the tiny known-good PDF opens: the reader works here', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
        try {
          vi.mocked(reportError).mockClear();
          // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a worker that never replies cannot be made from a real one.
          vi.mocked(getDocument).mockImplementationOnce(stuckTask);
          void loadPdf(options()); // reason: it never settles, that is the case under test
          await vi.mocked(getPdfjs).mock.results[0].value;
          await drainPromises();
          expect(openedTasks()).toHaveLength(1);
          vi.advanceTimersByTime(10_001);
          expect(openedTasks()).toHaveLength(2);
          await openedTasks()[1].promise;
          await drainPromises();
          vi.advanceTimersByTime(10_000);
          expect(stalledFacts()).toMatchObject({
            stage: 'parse', worker: 'silent', probe: 'opened', probe_ms: expect.any(Number), elapsed_ms: expect.any(Number), away_ms: expect.any(Number),
          });
        } finally {
          vi.useRealTimers();
        }
      });

      it('a hung open that was left for another file never tries the tiny PDF', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
        try {
          // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a worker that never replies cannot be made from a real one.
          vi.mocked(getDocument).mockImplementationOnce(stuckTask);
          const config = options();
          void loadPdf(config); // reason: it never settles, that is the case under test
          await vi.mocked(getPdfjs).mock.results[0].value;
          await drainPromises();
          config.loadControllerRef.current!.cancel();
          vi.advanceTimersByTime(30_000);
          expect(openedTasks()).toHaveLength(1);
        } finally {
          vi.useRealTimers();
        }
      });

      it('stuck importing pdf.js: there is no reader to try, and the report says so', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
        try {
          vi.mocked(reportError).mockClear();
          // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the engine import never settling is a network hang jsdom cannot show.
          vi.mocked(getPdfjs).mockImplementationOnce(() => new Promise(() => {}));
          void loadPdf(options());
          vi.advanceTimersByTime(20_001);
          expect(stalledFacts()).toMatchObject({ stage: 'pdfjs_import', worker: 'none', probe: 'not_run' });
        } finally {
          vi.useRealTimers();
        }
      });

      // PDK-170: a Redact open stuck here could not say whether the network was why.
      it('stuck importing pdf.js: the report says pdf.js had not arrived, and what the connection and the offline copy were doing', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
        try {
          vi.mocked(reportError).mockClear();
          // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the engine import never settling is a network hang jsdom cannot show.
          vi.mocked(getPdfjs).mockImplementationOnce(() => new Promise(() => {}));
          void loadPdf(options());
          vi.advanceTimersByTime(20_001);
          expect(stalledFacts()).toMatchObject({ stage: 'pdfjs_import', code_wait: 'pending', code_from: expect.any(String), sw_copy: expect.any(String) });
        } finally {
          vi.useRealTimers();
        }
      });

      it('an open that finishes never tries the tiny PDF', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
        try {
          await loadPdf(options());
          vi.advanceTimersByTime(30_000);
          expect(openedTasks()).toHaveLength(1);
        } finally {
          vi.useRealTimers();
        }
      });
    });

    describe('closed-list facts about the open (PDK-144)', () => {
      const reportedOpen = () => vi.mocked(reportError).mock.calls[0][3]?.open;
      const stubVisibility = (state: 'visible' | 'hidden') =>
        // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no way to hide a tab.
        Object.defineProperty(globalThis.document, 'visibilityState', { configurable: true, get: () => state });
      afterEach(() => {
        // oxlint-disable-next-line landmines/no-test-doubles -- Forced: undoes the visibility stub above.
        Reflect.deleteProperty(globalThis.document, 'visibilityState');
      });

      /** Opens, lets `during` run once pdf.js's task exists, passes 20s, and returns the reported facts. */
      async function timedOut(overrides: Record<string, unknown> = {}, during: () => void = () => {}) {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
        try {
          vi.mocked(reportError).mockClear();
          const loading = loadPdf(options(overrides));
          await vi.mocked(getPdfjs).mock.results[0].value;
          during();
          vi.advanceTimersByTime(20_001);
          await loading;
          return reportedOpen();
        } finally {
          vi.useRealTimers();
        }
      }

      it('stuck importing pdf.js: bytes were not sent to the worker', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
        try {
          vi.mocked(reportError).mockClear();
          // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the engine import never settling is a network hang jsdom cannot show.
          vi.mocked(getPdfjs).mockImplementationOnce(() => new Promise(() => {}));
          void loadPdf(options());
          vi.advanceTimersByTime(20_001);
          expect(reportedOpen()).toEqual({ size: 'under_1mb', bytes: 'not_sent', hidden: 'no', online: 'yes' });
        } finally {
          vi.useRealTimers();
        }
      });

      it('stuck parsing with no progress from the worker: not_received', async () => {
        expect(await timedOut()).toMatchObject({ bytes: 'not_received' });
      });

      it('stuck parsing after the worker reported the data loaded: received', async () => {
        const open = await timedOut({}, () => openedTasks()[0].onProgress?.({ loaded: 1, total: 1 }));
        expect(open).toMatchObject({ bytes: 'received' });
        // On the error too: an open that stalls on the file itself says the device is struggling (PDK-165).
        expect((vi.mocked(reportError).mock.calls[0][1] as unknown as { facts: object }).facts).toMatchObject({ received: true });
      });

      it('size is bucketed from the input bytes', async () => {
        const open = await timedOut({ bytes: new ArrayBuffer(2 * 1024 * 1024) });
        expect(open).toMatchObject({ size: 'under_10mb' });
      });

      it('a tab hidden when the open starts is hidden', async () => {
        stubVisibility('hidden');
        // The open limit waits while hidden, so the tab must show again for the limit to run out.
        const open = await timedOut({}, () => {
          vi.advanceTimersByTime(30_000);
          stubVisibility('visible');
          globalThis.document.dispatchEvent(new Event('visibilitychange'));
        });
        expect(open).toMatchObject({ hidden: 'yes' });
      });

      it('a tab hidden mid-open is hidden, even if it came back', async () => {
        const open = await timedOut({}, () => {
          stubVisibility('hidden');
          globalThis.document.dispatchEvent(new Event('visibilitychange'));
          stubVisibility('visible');
          globalThis.document.dispatchEvent(new Event('visibilitychange'));
        });
        expect(open).toMatchObject({ hidden: 'yes' });
      });

      it('a tab that stays visible is not hidden', async () => {
        expect(await timedOut()).toMatchObject({ hidden: 'no' });
      });

      it('offline at the moment of the timeout is online: no', async () => {
        expect(await timedOut({ isOnline: () => false })).toMatchObject({ online: 'no' });
      });

      it('stops listening for visibility once the open ends', async () => {
        const add = vi.spyOn(globalThis.document, 'addEventListener');
        const remove = vi.spyOn(globalThis.document, 'removeEventListener');
        try {
          await loadPdf(options());
          const added = add.mock.calls.filter(([type]) => type === 'visibilitychange');
          // The open's own facts and the open limit's clock each listen, and each stops.
          expect(added).toHaveLength(2);
          for (const [, listener] of added) expect(remove).toHaveBeenCalledWith('visibilitychange', listener);
        } finally {
          add.mockRestore();
          remove.mockRestore();
        }
      });

      it('stops listening for visibility when the engine import never settles', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
        const add = vi.spyOn(globalThis.document, 'addEventListener');
        const remove = vi.spyOn(globalThis.document, 'removeEventListener');
        try {
          // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the engine import never settling is a network hang jsdom cannot show.
          vi.mocked(getPdfjs).mockImplementationOnce(() => new Promise(() => {}));
          void loadPdf(options());
          vi.advanceTimersByTime(20_001);
          const added = add.mock.calls.filter(([type]) => type === 'visibilitychange');
          // The open's own facts and the open limit's clock each listen, and each stops.
          expect(added).toHaveLength(2);
          for (const [, listener] of added) expect(remove).toHaveBeenCalledWith('visibilitychange', listener);
        } finally {
          add.mockRestore();
          remove.mockRestore();
          vi.useRealTimers();
        }
      });

      it('a successful open reports no open facts', async () => {
        vi.mocked(reportError).mockClear();
        await loadPdf(options());
        expect(vi.mocked(reportError).mock.calls.filter((c) => c[3]?.open)).toEqual([]);
      });
    });

    it('a load that completes reports nothing', async () => {
      vi.mocked(reportError).mockClear();
      const config = options();
      await loadPdf(config);
      expect(config.setStatus).toHaveBeenLastCalledWith('editing');
      expect(reportError).not.toHaveBeenCalled();
    });
  });

  describe('onNeedsUnlock', () => {
    it('a password-protected file reaches the callback and nothing else', async () => {
      const onNeedsUnlock = vi.fn();
      const config = options({ bytes: toBuffer(fixture('needs-password')), restored: true, onNeedsUnlock });

      await loadPdf(config);

      expect(onNeedsUnlock).toHaveBeenCalledExactlyOnceWith('needs-password');
      expect(config.onDocument).not.toHaveBeenCalled();
      expect(config.setStatus).not.toHaveBeenCalledWith('error');
      expect(config.setStatus).not.toHaveBeenCalledWith('editing');
      expect(openedTasks()[0].destroyed).toBe(true);
    });

    it('a file that opens but carries permissions is owner-restricted, and its document is released', async () => {
      const onNeedsUnlock = vi.fn();
      const config = options({ bytes: toBuffer(fixture('owner-only')), onNeedsUnlock });

      await loadPdf(config);

      expect(onNeedsUnlock).toHaveBeenCalledExactlyOnceWith('owner-restricted');
      expect(config.onDocument).not.toHaveBeenCalled();
      expect(config.setStatus).not.toHaveBeenCalledWith('editing');
      expect(openedTasks()[0].destroyed).toBe(true);
    });

    it('an unprotected file loads as always, callback or not', async () => {
      const onNeedsUnlock = vi.fn();
      const config = options({ bytes: toBuffer(fixture('plain')), onNeedsUnlock });

      await loadPdf(config);

      expect(onNeedsUnlock).not.toHaveBeenCalled();
      expect(config.onDocument).toHaveBeenCalledOnce();
      expect(config.setStatus).toHaveBeenLastCalledWith('editing');
      expect(openedTasks()[0].destroyed).toBe(false);
    });

    it('without a callback a password file still fails exactly as before', async () => {
      vi.spyOn(console, 'error');
      const config = options({ bytes: toBuffer(fixture('needs-password')), restored: true });

      await loadPdf(config);

      expect(config.setStatus).toHaveBeenLastCalledWith('error');
    });

    it('an error that is not a password stays a failure even with a callback', async () => {
      vi.spyOn(console, 'error');
      const onNeedsUnlock = vi.fn();
      const config = options({ bytes: toBuffer(fixture('truncated')), onNeedsUnlock });

      await loadPdf(config);

      expect(onNeedsUnlock).not.toHaveBeenCalled();
      expect(config.setStatus).toHaveBeenLastCalledWith('error');
    });
  });

  // MEM-44: the engine chunk failing to load with no connection is not a bad file.
  describe('the PDF engine could not be fetched', () => {
    const OFFLINE_LINE = "You're offline, and this tool hadn't finished getting ready to work offline. Connect once more, then open the file again.";
    const chunkFailure = () => new TypeError('Failed to fetch dynamically imported module: https://pdkef.com/_astro/pdf.js');

    it('offline: announces the offline line and reports nothing', async () => {
      vi.spyOn(console, 'error');
      vi.mocked(reportError).mockClear();
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the engine chunk fails only when the network is gone, which jsdom cannot show.
      vi.mocked(getPdfjs).mockRejectedValueOnce(chunkFailure());
      const config = options({ isOnline: () => false });

      await loadPdf(config);

      expect(config.setStatus).toHaveBeenLastCalledWith('error');
      expect(config.setAnnouncement).toHaveBeenLastCalledWith(OFFLINE_LINE);
      expect(reportError).not.toHaveBeenCalled();
    });

    it('offline: tells setLoadFailure, after clearing it at the start', async () => {
      vi.spyOn(console, 'error');
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the engine chunk fails only when the network is gone, which jsdom cannot show.
      vi.mocked(getPdfjs).mockRejectedValueOnce(chunkFailure());
      const setLoadFailure = vi.fn();
      await loadPdf(options({ isOnline: () => false, setLoadFailure }));
      expect(setLoadFailure.mock.calls).toEqual([[null], ['offline-not-ready']]);
    });

    it('online: the same failure never sets the offline value', async () => {
      vi.spyOn(console, 'error');
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the engine chunk fails only when the network is gone, which jsdom cannot show.
      vi.mocked(getPdfjs).mockRejectedValueOnce(chunkFailure());
      const setLoadFailure = vi.fn();
      await loadPdf(options({ isOnline: () => true, setLoadFailure }));
      expect(setLoadFailure).not.toHaveBeenCalledWith('offline-not-ready');
    });

    it('a file that fails to open reports its size and the stage', async () => {
      vi.spyOn(console, 'error');
      vi.mocked(reportError).mockClear();
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a device out of memory, which jsdom cannot be.
      vi.mocked(getPdfjs).mockRejectedValueOnce(new RangeError('Array buffer allocation failed'));
      await loadPdf(options());
      expect(vi.mocked(reportError).mock.calls[0]).toMatchObject(['pdf_render', {
        name: 'EditorOpenOutOfMemory', facts: { failed_with: 'RangeError', bytes: 'under_1mb', stage: 'pdfjs_import', restored: false },
      }, 'load_document']);
    });

    it('online, with no reload to take it: the reader line, and reported (PDK-177)', async () => {
      vi.spyOn(console, 'error');
      vi.mocked(reportError).mockClear();
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the engine chunk fails only when the network is gone, which jsdom cannot show.
      vi.mocked(getPdfjs).mockRejectedValueOnce(chunkFailure());
      const config = options({ isOnline: () => true });

      await loadPdf(config);

      expect(config.setAnnouncement).toHaveBeenLastCalledWith(expect.stringContaining("couldn't load the part that reads PDFs"));
      expect(reportError).toHaveBeenCalledOnce();
    });

    // PDK-134: online, a stale-build chunk failure is handed to the reload path, which owns the outcome.
    describe('a stale-build engine chunk, online', () => {
      const listen = (preventDefault: boolean) => {
        const target = new EventTarget();
        const heard: unknown[] = [];
        target.addEventListener('pdkef:chunk-failure', (event) => {
          heard.push(event);
          if (preventDefault) event.preventDefault();
        });
        return { target, heard };
      };

      it('a reload that takes it: no error, nothing reported, load failure never set', async () => {
        vi.spyOn(console, 'error');
        vi.mocked(reportError).mockClear();
        // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the engine chunk fails only when the build moved on, which jsdom cannot show.
        vi.mocked(getPdfjs).mockRejectedValueOnce(chunkFailure());
        const { target, heard } = listen(true);
        const setLoadFailure = vi.fn();
        const config = options({ isOnline: () => true, chunkFailureTarget: target, setLoadFailure });

        await loadPdf(config);

        expect(heard).toHaveLength(1);
        expect(config.setStatus).not.toHaveBeenCalledWith('error');
        expect(config.setAnnouncement).not.toHaveBeenCalled();
        expect(reportError).not.toHaveBeenCalled();
        expect(console.error).not.toHaveBeenCalled();
        expect(setLoadFailure.mock.calls).toEqual([[null]]);
      });

      // PDK-177: the reader is what failed, not the file, so the line says so (wording approved by Shlomi, 2026-12-21).
      it('a reload that declines: says the reader did not load, and reports it', async () => {
        vi.spyOn(console, 'error');
        vi.mocked(reportError).mockClear();
        // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the engine chunk fails only when the build moved on, which jsdom cannot show.
        vi.mocked(getPdfjs).mockRejectedValueOnce(chunkFailure());
        const { target, heard } = listen(false);
        const setLoadFailure = vi.fn();
        const config = options({ isOnline: () => true, chunkFailureTarget: target, setLoadFailure });

        await loadPdf(config);

        expect(heard).toHaveLength(1);
        expect(config.setStatus).toHaveBeenLastCalledWith('error');
        expect(config.setAnnouncement).toHaveBeenLastCalledWith("PDkef couldn't load the part that reads PDFs. Your file is fine and stays on your device. Check your connection, then reload to try again.");
        expect(setLoadFailure.mock.calls).toEqual([[null], ['reader-not-loaded']]);
        expect(reportError).toHaveBeenCalledOnce();
      });

      it('a reload that declines speaks the island language', async () => {
        vi.spyOn(console, 'error');
        // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the engine chunk fails only when the build moved on, which jsdom cannot show.
        vi.mocked(getPdfjs).mockRejectedValueOnce(chunkFailure());
        const { target } = listen(false);
        const config = options({ isOnline: () => true, chunkFailureTarget: target, messages: { readerNotLoaded: 'Pembaca tidak dimuat.' } });

        await loadPdf(config);

        expect(config.setAnnouncement).toHaveBeenLastCalledWith('Pembaca tidak dimuat.');
      });

      // PDK-177: a declined one was only a drop count, with nothing to say it was pdf.js, how long it took, or the network.
      it('a reload that declines: the report names the pdf.js import, how long it waited, and the connection', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
        const connection = Object.getOwnPropertyDescriptor(navigator, 'connection');
        Object.defineProperty(navigator, 'connection', { value: { effectiveType: '3g' }, configurable: true });
        try {
          vi.spyOn(console, 'error');
          vi.mocked(reportError).mockClear();
          let fail!: (error: unknown) => void;
          // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the engine chunk fails only when the build moved on, which jsdom cannot show.
          vi.mocked(getPdfjs).mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
          const { target } = listen(false);
          const opened = loadPdf(options({ isOnline: () => true, chunkFailureTarget: target }));
          vi.advanceTimersByTime(3_000);
          fail(chunkFailure());
          await opened;

          expect(reportError).toHaveBeenCalledOnce();
          const [area, error, step] = vi.mocked(reportError).mock.calls[0];
          expect([area, step]).toEqual(['pdf_render', 'load_document']);
          expect(error).toMatchObject({
            name: 'PdfjsImportFailed',
            facts: { failed_with: 'TypeError', stage: 'pdfjs_import', elapsed_ms: 3_000, slow_shown: false, code_wait: 'pending', net_type: '3g' },
          });
          expect((error as Error).cause).toMatchObject({ name: 'TypeError' });
        } finally {
          if (connection) Object.defineProperty(navigator, 'connection', connection);
          else Reflect.deleteProperty(navigator, 'connection');
          vi.useRealTimers();
        }
      });

      it('a damaged file is never handed over', async () => {
        vi.spyOn(console, 'error');
        // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a parse failure with a known message, without a fixture for it.
        vi.mocked(getPdfjs).mockRejectedValueOnce(new Error('Invalid PDF structure'));
        const { target, heard } = listen(true);
        const config = options({ isOnline: () => true, chunkFailureTarget: target });

        await loadPdf(config);

        expect(heard).toHaveLength(0);
        expect(config.setAnnouncement).toHaveBeenLastCalledWith('Failed to load PDF file.');
      });

      it('offline is never handed over', async () => {
        vi.spyOn(console, 'error');
        // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the engine chunk fails only when the network is gone, which jsdom cannot show.
        vi.mocked(getPdfjs).mockRejectedValueOnce(chunkFailure());
        const { target, heard } = listen(true);
        const config = options({ isOnline: () => false, chunkFailureTarget: target });

        await loadPdf(config);

        expect(heard).toHaveLength(0);
        expect(config.setStatus).toHaveBeenLastCalledWith('error');
      });
    });

    it('offline: a damaged file is still the generic failure', async () => {
      vi.spyOn(console, 'error');
      const config = options({ bytes: toBuffer(fixture('truncated')), isOnline: () => false });

      await loadPdf(config);

      expect(config.setAnnouncement).toHaveBeenLastCalledWith('Failed to load PDF file.');
    });

    it('a protection pdf.js does not know is named as that, not as damage (PDK-253)', async () => {
      vi.spyOn(console, 'error');
      const bytes = new Uint8Array(fixture('needs-password'));
      const at = new TextDecoder('latin1').decode(bytes).indexOf('/Standard');
      bytes.set(new TextEncoder().encode('/Unheard0'), at);
      const setLoadFailure = vi.fn();
      const config = options({ bytes: toBuffer(bytes), onNeedsUnlock: vi.fn(), setLoadFailure });
      await loadPdf(config);
      expect(setLoadFailure).toHaveBeenLastCalledWith('unknown-protection');
      expect(config.setAnnouncement).toHaveBeenLastCalledWith(expect.stringContaining('a kind of protection'));
    });

    it('offline: a password file still reaches the unlock callback', async () => {
      const onNeedsUnlock = vi.fn();
      const config = options({ bytes: toBuffer(fixture('needs-password')), onNeedsUnlock, isOnline: () => false });
      await loadPdf(config);
      expect(onNeedsUnlock).toHaveBeenCalledExactlyOnceWith('needs-password');
    });

    it('uses a supplied message', async () => {
      vi.spyOn(console, 'error');
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the engine chunk fails only when the network is gone, which jsdom cannot show.
      vi.mocked(getPdfjs).mockRejectedValueOnce(chunkFailure());
      const config = options({ isOnline: () => false, messages: { offlineNotReady: 'שלום' } });
      await loadPdf(config);
      expect(config.setAnnouncement).toHaveBeenLastCalledWith('שלום');
    });
  });
});
