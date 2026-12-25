import { render } from 'preact';
import { act } from 'preact/test-utils';
import { readFileSync } from 'node:fs';
import { PDFDocument } from '@cantoo/pdf-lib';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { loadPdfWithPages } from '#lib/pdf/loadPdfPages.ts';
import { probeEncryption } from '#lib/pdf/pdfEncryption.ts';
import { CHUNK_FAILURE_EVENT } from '#lib/app/chunkFailureHandoff.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { recentActions, resetActionTrailForTests } from '#lib/telemetry/actionTrail.ts';
import { repairedPdfLoader, useOpenPageDocument, type OpenPageDocument, type OpenPageDocumentOptions } from './useOpenPageDocument.ts';
import { waitUntil } from '../../test/support/waitUntil.ts';
import { drainPromises } from '../../test/support/drainPromises.ts';
import { noPagesKey } from '../../test/support/pdfPageTreeFixtures.ts';
import { HeldFile } from '../../test/support/heldFile.ts';
import '../../test/support/realPdfjs.ts';

vi.mock('#lib/telemetry/errorReport.ts', { spy: true });
// The probe and the page loader run for real, on real PDFs; the spies only let a test see a call. The one
// race that cannot be held by a file's bytes holds the page loader (forced, in that test).
vi.mock('#lib/pdf/pdfEncryption.ts', { spy: true });
vi.mock('#lib/pdf/loadPdfPages.ts', { spy: true });

const fixture = (name: string) => new File([readFileSync(`src/lib/__fixtures__/encrypted/${name}.pdf`)], `${name}.pdf`, { type: 'application/pdf' });
async function pdfOfPages(name: string, pages: number): Promise<File> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i += 1) doc.addPage([200, 200]);
  return new File([await doc.save()], name, { type: 'application/pdf' });
}

const messages = { needsPassword: 'needs password', restricted: 'restricted', loaded: '{name} {count}', loadFailed: 'failed' };

let host: HTMLDivElement;
let current: OpenPageDocument;
let onPick: Mock<OpenPageDocumentOptions['onPick']>;
let onLoaded: Mock<OpenPageDocumentOptions['onLoaded']>;
let announce: Mock<OpenPageDocumentOptions['announce']>;

function mount(extra: Partial<OpenPageDocumentOptions> = {}) {
  function Probe() {
    current = useOpenPageDocument({ tool: 'split', loader: repairedPdfLoader, unlockKinds: ['needs-password', 'owner-restricted'], messages, announce, onPick, onLoaded, ...extra });
    return null;
  }
  act(() => render(<Probe />, host));
}
const flush = () => act(async () => { await drainPromises(); });

beforeEach(() => {
  host = document.createElement('div');
  onPick = vi.fn();
  onLoaded = vi.fn();
  announce = vi.fn();
  vi.mocked(probeEncryption).mockReset();
  vi.mocked(loadPdfWithPages).mockReset();
  vi.mocked(reportError).mockClear();
  resetActionTrailForTests();
});
afterEach(() => act(() => render(null, host)));

describe('useOpenPageDocument', () => {
  it('opens an ordinary PDF', async () => {
    mount();
    const f = await pdfOfPages('a.pdf', 3);
    await act(async () => { current.open(f); });
    await waitUntil(() => current.loadStatus === 'idle' && current.pageCount === 3);
    await flush();
    expect(current.file).toBe(f);
    expect(current.workingFile).toBe(f);
    expect(current.pageCount).toBe(3);
    expect(current.loadStatus).toBe('idle');
    expect(current.needsUnlock).toBeNull();
    expect(onPick).toHaveBeenCalledWith(f);
    expect(onLoaded).toHaveBeenCalledWith({ pageCount: 3, file: f });
    expect(announce).toHaveBeenLastCalledWith('a.pdf 3');
    expect(recentActions().at(-1)).toMatch(/add_files/);
  });

  it('hands back a repaired copy as the working file', async () => {
    mount();
    // A file whose catalog lost its page list: the real loader repairs it and says so.
    const f = new File([noPagesKey() as BlobPart], 'a.pdf', { type: 'application/pdf' });
    await act(async () => { current.open(f); });
    await waitUntil(() => current.loadStatus === 'idle' && current.pageCount > 0);
    await flush();
    expect((await vi.mocked(loadPdfWithPages).mock.results[0].value).repaired).toBe(true);
    expect(current.workingFile).not.toBe(f);
    expect(current.workingFile?.name).toBe('a.pdf');
    expect(current.file).toBe(f);
  });

  it('lands an encrypted file in the unlock state without opening it', async () => {
    mount();
    await act(async () => { current.open(fixture('needs-password')); });
    await waitUntil(() => current.needsUnlock !== null);
    await flush();
    expect(current.needsUnlock?.kind).toBe('needs-password');
    expect(current.loadStatus).toBe('idle');
    expect(loadPdfWithPages).not.toHaveBeenCalled();
    expect(onLoaded).not.toHaveBeenCalled();
    expect(announce).toHaveBeenLastCalledWith('needs password');
  });

  it('lets an owner-restricted file through when the tool does not gate on it', async () => {
    mount({ unlockKinds: ['needs-password'] });
    await act(async () => { current.open(fixture('owner-only')); });
    await waitUntil(() => current.loadStatus === 'idle' && current.pageCount > 0);
    await flush();
    await expect(vi.mocked(probeEncryption).mock.results[0].value).resolves.toBe('owner-restricted');
    expect(current.needsUnlock).toBeNull();
    expect(onLoaded).toHaveBeenCalledTimes(1);
  });

  it('drops a stale pick that resolves after a newer one', async () => {
    let releaseOld: (v: never) => void = () => {};
    let oldReachedLoad: () => void = () => {};
    const oldLoadStarted = new Promise<void>((r) => { oldReachedLoad = r; });
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the page loader takes bytes, not a file, so only its answer can wait; the newer pick loads for real.
    vi.mocked(loadPdfWithPages).mockImplementationOnce(() => new Promise((r) => { releaseOld = r; oldReachedLoad(); }));
    mount();
    const older = await pdfOfPages('old.pdf', 2);
    const newer = await pdfOfPages('new.pdf', 5);
    await act(async () => { current.open(older); });
    await oldLoadStarted;
    await act(async () => { current.open(newer); });
    await waitUntil(() => current.file === newer && current.loadStatus === 'idle' && current.pageCount === 5);
    await act(async () => { releaseOld({ pageCount: 99, bytes: new ArrayBuffer(1), repaired: false } as never); });
    await flush();
    expect(current.file).toBe(newer);
    expect(current.pageCount).toBe(5);
    expect(onLoaded).toHaveBeenCalledTimes(1);
    expect(onLoaded).toHaveBeenCalledWith({ pageCount: 5, file: newer });
  });

  it('drops a probe result that lands after a newer pick', async () => {
    // The older pick is an encrypted file whose bytes are held, so its probe lands after the newer pick has finished.
    const encrypted = fixture('needs-password');
    const older = new HeldFile(new Uint8Array(await encrypted.arrayBuffer()), 'old.pdf');
    mount();
    const newer = await pdfOfPages('new.pdf', 2);
    await act(async () => { current.open(older); });
    await older.started;
    await act(async () => { current.open(newer); });
    await waitUntil(() => current.file === newer && current.loadStatus === 'idle' && current.pageCount === 2);
    await act(async () => { older.release(); await drainPromises(); });
    // The older probe really ran and found a password.
    expect(probeEncryption).toHaveBeenCalledTimes(2);
    const probed = await Promise.all(vi.mocked(probeEncryption).mock.results.map((r) => r.value));
    expect(probed).toContain('needs-password');
    await flush();
    expect(current.file).toBe(newer);
    expect(current.needsUnlock).toBeNull();
    expect(announce).not.toHaveBeenCalledWith(messages.needsPassword);
    expect(onLoaded).toHaveBeenCalledTimes(1);
  });

  it('reports a damaged PDF and shows the error state', async () => {
    const logged = vi.spyOn(console, 'error');
    mount();
    await act(async () => { current.open(new File(['this is not a pdf'], 'x.pdf', { type: 'application/pdf' })); });
    await waitUntil(() => current.loadStatus === 'error');
    await flush();
    // The literal message pdf.js raises for a file with no header, captured once from the real run.
    expect(logged).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('No PDF header found') }));
    expect(vi.mocked(reportError)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(reportError)).toHaveBeenCalledWith(
      'pdf_tool_run',
      // pdf-lib's errors carry their real names since the launch fixes (2026-12-15); this one arrived as "Error".
      expect.objectContaining({
        name: 'SplitOpenFailed',
        facts: { failed_with: 'MissingPDFHeaderError', bytes: 'under_1mb', pages: 'unknown', stage: 'parse' },
        cause: expect.objectContaining({ name: 'MissingPDFHeaderError', message: 'Failed to parse PDF document (line:0 col:34 offset=17): No PDF header found' }),
      }),
      'load_document',
    );
    expect(current.loadStatus).toBe('error');
    expect(announce).toHaveBeenLastCalledWith('failed');
  });

  it('settles a file with no pages to the failed state and says so', async () => {
    vi.spyOn(console, 'error');
    mount({ loader: { area: 'pdf_tool_run', run: async () => ({ pageCount: 0 }) } });
    await act(async () => { current.open(await pdfOfPages('a.pdf', 1)); });
    await waitUntil(() => current.loadStatus === 'error');
    expect(announce).toHaveBeenLastCalledWith('failed');
    expect(onLoaded).not.toHaveBeenCalled();
    expect(reportError).toHaveBeenCalledWith('pdf_tool_run', expect.objectContaining({ name: 'SplitOpenNoPages' }), 'load_document');
  });

  it('reports a picked file that can no longer be read, by name', async () => {
    vi.spyOn(console, 'error');
    const gone = new File(['x'], 'a.pdf', { type: 'application/pdf' });
    gone.arrayBuffer = () => Promise.reject(new DOMException('gone', 'NotFoundError'));
    mount();
    await act(async () => { current.open(gone); });
    await waitUntil(() => current.loadStatus === 'error');
    expect(announce).toHaveBeenLastCalledWith('failed');
    expect(probeEncryption).not.toHaveBeenCalled();
  });

  it('reports an open still loading after half a minute, with where it was', async () => {
    vi.useFakeTimers();
    try {
      mount({ loader: { area: 'pdf_tool_run', run: () => new Promise(() => {}) } });
      const f = await pdfOfPages('a.pdf', 1);
      await act(async () => { current.open(f); });
      await act(async () => { await vi.advanceTimersByTimeAsync(31_000); });
      expect(reportError).toHaveBeenCalledWith(
        'pdf_tool_run',
        expect.objectContaining({ name: 'PageDocumentOpenStalled', facts: expect.objectContaining({ stage: 'parse', tool: 'Split' }) }),
        'stall_open_document',
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('records a replacement when a file is already open', async () => {
    mount();
    await act(async () => { current.open(await pdfOfPages('a.pdf', 1)); });
    await waitUntil(() => current.file?.name === 'a.pdf' && current.loadStatus === 'idle' && current.pageCount === 1);
    await act(async () => { current.open(await pdfOfPages('b.pdf', 1)); });
    await waitUntil(() => current.file?.name === 'b.pdf' && current.loadStatus === 'idle' && current.pageCount === 1);
    await flush();
    expect(recentActions().at(-1)).toMatch(/replace_file/);
  });

  // MEM-44: the PDF engine chunk failing to load with no connection is not a bad file.
  describe('the PDF engine could not be fetched', () => {
    const chunkFailure = () => new TypeError('Failed to fetch dynamically imported module: https://pdkef.com/_astro/pdf.js');
    const offlineMessages = { ...messages, offlineNotReady: 'offline, not ready' };

    it('offline: announces the offline line and reports nothing', async () => {
      vi.spyOn(console, 'error');
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the engine chunk fails only when the network is gone, which jsdom cannot show.
      vi.mocked(loadPdfWithPages).mockRejectedValueOnce(chunkFailure());
      mount({ messages: offlineMessages, isOnline: () => false });
      await act(async () => { current.open(await pdfOfPages('a.pdf', 1)); });
      await waitUntil(() => current.loadStatus === 'error');
      expect(announce).toHaveBeenLastCalledWith('offline, not ready');
      expect(reportError).not.toHaveBeenCalledWith('pdf_tool_run', expect.anything(), 'load_document');
      expect(current.loadFailure).toBe('offline-not-ready');
    });

    it('a later successful open clears the offline failure', async () => {
      vi.spyOn(console, 'error');
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the engine chunk fails only when the network is gone, which jsdom cannot show.
      vi.mocked(loadPdfWithPages).mockRejectedValueOnce(chunkFailure());
      mount({ messages: offlineMessages, isOnline: () => false });
      await act(async () => { current.open(await pdfOfPages('a.pdf', 1)); });
      await waitUntil(() => current.loadFailure === 'offline-not-ready');
      await act(async () => { current.open(await pdfOfPages('b.pdf', 2)); });
      await waitUntil(() => current.loadStatus === 'idle' && current.pageCount === 2);
      expect(current.loadFailure).toBeNull();
    });

    it('online: the same failure is the generic one and is reported', async () => {
      vi.spyOn(console, 'error');
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the engine chunk fails only when the network is gone, which jsdom cannot show.
      vi.mocked(loadPdfWithPages).mockRejectedValueOnce(chunkFailure());
      mount({ messages: offlineMessages, isOnline: () => true });
      await act(async () => { current.open(await pdfOfPages('a.pdf', 1)); });
      await waitUntil(() => current.loadStatus === 'error');
      expect(announce).toHaveBeenLastCalledWith('failed');
      expect(current.loadFailure).toBeNull();
      expect(reportError).toHaveBeenCalledWith('pdf_tool_run', expect.anything(), 'load_document');
    });
  });

  // PDK-134: a stale-build chunk failure is handed to the reload path; when it takes it, the page is reloading.
  describe('a stale-build chunk failure', () => {
    const chunkFailure = () => new TypeError('Failed to fetch dynamically imported module: https://pdkef.com/_astro/pdf.js');
    const offlineMessages = { ...messages, offlineNotReady: 'offline, not ready' };

    it('online, reload taken: no error, no report, back to the empty state', async () => {
      vi.spyOn(console, 'error');
      const target = new EventTarget();
      const seen = vi.fn();
      target.addEventListener(CHUNK_FAILURE_EVENT, (e) => { seen(); e.preventDefault(); });
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the engine chunk fails only when the build changed under the page, which jsdom cannot show.
      vi.mocked(loadPdfWithPages).mockRejectedValueOnce(chunkFailure());
      mount({ messages: offlineMessages, isOnline: () => true, chunkFailureTarget: target });
      await act(async () => { current.open(await pdfOfPages('a.pdf', 1)); });
      await waitUntil(() => seen.mock.calls.length > 0);
      await flush();
      expect(reportError).not.toHaveBeenCalledWith('pdf_tool_run', expect.anything(), 'load_document');
      expect(current.loadStatus).toBe('idle');
      expect(current.loadFailure).toBeNull();
      expect(current.file).toBeNull();
      expect(current.workingFile).toBeNull();
      expect(current.pageCount).toBe(0);
      expect(announce).not.toHaveBeenCalled();
    });

    it('a stale pick that fails with a chunk error after a newer pick loaded asks for no reload', async () => {
      const target = new EventTarget();
      const seen = vi.fn();
      target.addEventListener(CHUNK_FAILURE_EVENT, (e) => { seen(); e.preventDefault(); });
      let failOld: (e: unknown) => void = () => {};
      let oldReachedLoad: () => void = () => {};
      const oldLoadStarted = new Promise<void>((r) => { oldReachedLoad = r; });
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the engine chunk fails only when the build changed under the page, which jsdom cannot show; the newer pick loads for real.
      vi.mocked(loadPdfWithPages).mockImplementationOnce(() => new Promise((_, reject) => { failOld = reject; oldReachedLoad(); }));
      mount({ isOnline: () => true, chunkFailureTarget: target });
      const older = await pdfOfPages('old.pdf', 2);
      const newer = await pdfOfPages('new.pdf', 5);
      await act(async () => { current.open(older); });
      await oldLoadStarted;
      await act(async () => { current.open(newer); });
      await waitUntil(() => current.file === newer && current.pageCount === 5);
      await act(async () => { failOld(chunkFailure()); });
      await flush();
      expect(seen).not.toHaveBeenCalled();
      expect(current.file).toBe(newer);
      expect(current.pageCount).toBe(5);
    });

    it('online, reload declined: the error is handled as before', async () => {
      vi.spyOn(console, 'error');
      const target = new EventTarget();
      target.addEventListener(CHUNK_FAILURE_EVENT, () => {});
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the engine chunk fails only when the build changed under the page, which jsdom cannot show.
      vi.mocked(loadPdfWithPages).mockRejectedValueOnce(chunkFailure());
      mount({ messages: offlineMessages, isOnline: () => true, chunkFailureTarget: target });
      await act(async () => { current.open(await pdfOfPages('a.pdf', 1)); });
      await waitUntil(() => current.loadStatus === 'error');
      expect(announce).toHaveBeenLastCalledWith('failed');
      expect(current.loadFailure).toBeNull();
      expect(reportError).toHaveBeenCalledWith('pdf_tool_run', expect.anything(), 'load_document');
    });

    it('online damaged file: the error shows and the listener is never called', async () => {
      vi.spyOn(console, 'error');
      const target = new EventTarget();
      const seen = vi.fn();
      target.addEventListener(CHUNK_FAILURE_EVENT, (e) => { seen(); e.preventDefault(); });
      mount({ isOnline: () => true, chunkFailureTarget: target });
      await act(async () => { current.open(new File(['this is not a pdf'], 'x.pdf', { type: 'application/pdf' })); });
      await waitUntil(() => current.loadStatus === 'error');
      expect(seen).not.toHaveBeenCalled();
      expect(announce).toHaveBeenLastCalledWith('failed');
      expect(reportError).toHaveBeenCalledWith('pdf_tool_run', expect.anything(), 'load_document');
    });

    it('offline: the offline line, and the listener is never called', async () => {
      vi.spyOn(console, 'error');
      const target = new EventTarget();
      const seen = vi.fn();
      target.addEventListener(CHUNK_FAILURE_EVENT, (e) => { seen(); e.preventDefault(); });
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the engine chunk fails only when the network is gone, which jsdom cannot show.
      vi.mocked(loadPdfWithPages).mockRejectedValueOnce(chunkFailure());
      mount({ messages: offlineMessages, isOnline: () => false, chunkFailureTarget: target });
      await act(async () => { current.open(await pdfOfPages('a.pdf', 1)); });
      await waitUntil(() => current.loadStatus === 'error');
      expect(seen).not.toHaveBeenCalled();
      expect(current.loadFailure).toBe('offline-not-ready');
    });
  });
});
