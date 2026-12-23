import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { PDFDocument } from '@cantoo/pdf-lib';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { recentActions, resetActionTrailForTests } from '#lib/telemetry/actionTrail.ts';
import { CHUNK_FAILURE_EVENT } from '#lib/app/chunkFailureHandoff.ts';
import { flushBeforeUpdateReload, setReloadPending } from '#lib/appUpdate/updateHolds.ts';
import { peekHandoff, readRecentFiles } from '#lib/drafts/draftStore.ts';
import { repairedPdfLoader, type PageDocumentLoader } from './useOpenPageDocument.ts';
import { usePageToolSession, type PageToolSession } from './usePageToolSession.ts';
import { waitUntil } from '../../test/support/waitUntil.ts';
import { drainPromises } from '../../test/support/drainPromises.ts';
import { noPagesKey } from '../../test/support/pdfPageTreeFixtures.ts';
import '../../test/support/realPdfjs.ts';

// The probe, the page loader, pdf.js and the draft store run for real: real PDFs, and the store on fake-indexeddb.

const messages = {
  announceNeedsPassword: 'needs password', announceRestricted: 'restricted', loaded: '{name} {count}', loadFailed: 'failed',
  undoneAnnouncement: 'undone', redoneAnnouncement: 'redone', allIncluded: 'all in', allSkipped: 'all out', inverted: 'swapped',
};
// A real three-page PDF, built once.
let threePages: Uint8Array;
const pdf = (name: string) => new File([threePages as BlobPart], name, { type: 'application/pdf' });

let host: HTMLDivElement;
let current: PageToolSession;
let announce: Mock<(text: string) => void>;
let onPick: Mock<() => void>;
let onRejected: Mock<(names: string[]) => void>;

let loader: PageDocumentLoader = repairedPdfLoader;
function mount() {
  function Probe() {
    current = usePageToolSession({
      tool: 'split', loader, unlockKinds: ['needs-password', 'owner-restricted'],
      messages, announce, onPick, onRejected,
    });
    return null;
  }
  act(() => render(<Probe />, host));
}
const flush = () => act(async () => { await drainPromises(); });
async function openThree() {
  await act(async () => { current.handleFilesAdded([pdf('a.pdf')]); });
  await waitUntil(() => current.present.plan.length === 3);
  await flush();
}

beforeAll(async () => {
  const doc = await PDFDocument.create();
  for (let i = 0; i < 3; i += 1) doc.addPage([200, 200]);
  threePages = await doc.save();
});

beforeEach(() => {
  indexedDB = new IDBFactory();
  localStorage.clear();
  host = document.createElement('div');
  announce = vi.fn();
  onPick = vi.fn();
  onRejected = vi.fn();
  resetActionTrailForTests();
  document.documentElement.setAttribute('data-handoff-pending', '');
  loader = repairedPdfLoader;
  mount();
});
afterEach(async () => {
  setReloadPending(false);
  act(() => render(null, host));
  await waitUntil(() => !document.documentElement.hasAttribute('data-handoff-pending'));
});

describe('usePageToolSession', () => {
  it('hands the grid the same sources while only the page choices change', async () => {
    await openThree();
    const before = current.sources;
    act(() => current.onSkipAll());
    expect(current.sources).toBe(before);
  });

  it('hands the grid the repaired copy of a damaged file, not the picked one', async () => {
    const damaged = new File([noPagesKey() as BlobPart], 'a.pdf', { type: 'application/pdf' });
    await act(async () => { current.handleFilesAdded([damaged]); });
    await waitUntil(() => current.present.plan.length > 0);
    await flush();
    expect(current.sources).toHaveLength(1);
    expect(current.sources[0].file).not.toBe(damaged);
    expect(current.sources[0].file).toBe(current.workingFile);
    expect(current.sources[0].pageCount).toBe(current.present.plan.length);
  });

  it('a non-PDF is reported rejected and the first PDF opens', async () => {
    const first = pdf('a.pdf');
    await act(async () => { current.handleFilesAdded([new File(['x'], 'notes.txt', { type: 'text/plain' }), first, pdf('b.pdf')]); });
    await waitUntil(() => current.present.plan.length === 3);
    await flush();
    expect(onRejected).toHaveBeenCalledWith(['notes.txt']);
    expect(current.file).toBe(first);
    expect(onPick).toHaveBeenCalledWith(first);
    expect(current.present.plan).toHaveLength(3);
  });

  it('only non-PDFs open nothing', async () => {
    await act(async () => { current.handleFilesAdded([new File(['x'], 'notes.txt', { type: 'text/plain' })]); });
    await flush();
    expect(onRejected).toHaveBeenCalledWith(['notes.txt']);
    expect(current.file).toBeNull();
  });

  it('a bulk action that changes nothing records nothing and announces nothing', async () => {
    await openThree();
    announce.mockClear();
    resetActionTrailForTests();
    act(() => current.onIncludeAll());
    expect(current.canUndo).toBe(false);
    expect(announce).not.toHaveBeenCalled();
    expect(recentActions().some((a: string) => /select_pages/.test(a))).toBe(false);
  });

  it('a bulk action is one history step, recorded and announced', async () => {
    await openThree();
    announce.mockClear();
    act(() => current.onSkipAll());
    expect(current.present.plan.every((p) => p.skipped)).toBe(true);
    expect(current.canUndo).toBe(true);
    expect(announce).toHaveBeenCalledWith('all out');
    expect(recentActions().at(-1)).toMatch(/select_pages/);
    act(() => current.handleUndo());
    expect(current.canUndo).toBe(false);
  });

  describe('PDK-158: the open file rides a reload', () => {
    // What src/site-lib/chunkReload.ts does with the hand-off: take it and mark the reload pending.
    const onChunkFailure = (e: Event) => { e.preventDefault(); setReloadPending(true); };
    beforeEach(() => window.addEventListener(CHUNK_FAILURE_EVENT, onChunkFailure));
    afterEach(() => window.removeEventListener(CHUNK_FAILURE_EVENT, onChunkFailure));

    it('a chunk failure on a fresh pick carries the file through the reload (PDK-158)', async () => {
      loader = { area: 'pdf_tool_run', run: async () => { throw new TypeError('Failed to fetch dynamically imported module: /_astro/x.js'); } };
      act(() => render(null, host));
      mount();
      await act(async () => { current.handleFilesAdded([pdf('book.pdf')]); });
      await waitUntil(() => current.file === null && current.loadStatus === 'idle');
      await flush();
      await act(async () => { await flushBeforeUpdateReload(); });
      expect(await peekHandoff('split')).toMatchObject({ fileName: 'book.pdf', unopened: true });
      expect(readRecentFiles()).toEqual([]);

      setReloadPending(false);
      act(() => render(null, host));
      loader = repairedPdfLoader;
      mount();
      await waitUntil(() => current.present.plan.length === 3);
      expect(current.file?.name).toBe('book.pdf');
    });

    it('a file closed with no reload pending is not carried', async () => {
      await openThree();
      act(() => render(null, host));
      await act(async () => { await flushBeforeUpdateReload(); });
      expect(await peekHandoff('split')).toBeNull();
    });
  });
});
