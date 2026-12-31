import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { readFileSync } from 'node:fs';
import { render } from 'preact';
import { useState } from 'preact/hooks';
import { PDFArray, PDFDocument, PDFName } from '@cantoo/pdf-lib';
import { act } from 'preact/test-utils';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../test/support/realPdfjs.ts';
import { useEditorFileSession, type EditorFileSessionOptions } from './useEditorFileSession.ts';
import { loadPdf as loadEditorPdf } from '#editor/workspace/loadPdf.ts';
import { useEditorDraftPersistence } from '#editor/workspace/useEditorDraftPersistence.ts';
import { cacheRecentFile, loadDraft, peekHandoff, readRecentFiles, saveDraft } from '#lib/drafts/draftStore.ts';
import { getPdfjs } from '#lib/pdf/loadPdfjs.js';
import { flushBeforeUpdateReload, setReloadPending } from '#lib/appUpdate/updateHolds.ts';
import { saveCarried, unparking } from '#lib/handoff/carryOnReload.ts';
import { imageToPdfBytes } from '#lib/images/imageToPdfBytes.ts';
import * as errorReport from '#lib/telemetry/errorReport.ts';
import { uniqueId } from '#editor/model/ids.ts';
import { buildPdf } from '../../test/support/redactCheckPdfs.test-helper.ts';
import { waitUntil } from '../../test/support/waitUntil.ts';
import { readBackAnnotations } from '#editor/comments/readBack.ts';
import { isEditorElement, DRAFT_SCHEMA_VERSION } from '#editor/registry/draftValidation.ts';
import { buildHighlightedPdf } from '../../test/support/highlightedPdf.js';

vi.mock('#lib/telemetry/errorReport.ts', { spy: true });
// Spy-through: the real loader, draft persistence and recents store run (on fake-indexeddb, the shipped pdf.js);
// the spies show what they were handed.
vi.mock('#editor/workspace/loadPdf.ts', { spy: true });
vi.mock('#editor/workspace/useEditorDraftPersistence.ts', { spy: true });
vi.mock('#lib/drafts/draftStore.ts', { spy: true });
vi.mock('#lib/pdf/loadPdfjs.js', { spy: true });
vi.mock('#lib/images/imageToPdfBytes.ts', { spy: true });
vi.mock('#lib/handoff/carryOnReload.ts', { spy: true });

declare const process: { cwd(): string };

const mockedLoad = vi.mocked(loadEditorPdf);
const mockedDraft = vi.mocked(useEditorDraftPersistence);
const mockedConvert = vi.mocked(imageToPdfBytes);

type Session = ReturnType<typeof useEditorFileSession>;

let host: HTMLElement | null = null;
afterEach(() => {
  if (host) act(() => render(null, host!));
  host?.remove();
  host = null;
  delete (window as any).launchQueue;
});
let plainBytes: Uint8Array;
beforeAll(async () => {
  // jsdom's Blob has no arrayBuffer(); the picture conversion reads its PDF Blob with it.
  Blob.prototype.arrayBuffer ??= function (this: Blob) {
    return new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(this);
    });
  };
  plainBytes = await buildPdf([{ lines: ['hello'] }]);
});
beforeEach(() => {
  indexedDB = new IDBFactory();
  localStorage.clear();
  vi.clearAllMocks();
});

/** jsdom's File has no arrayBuffer(); this reads the file's real bytes the way the browser's does. */
function pdf(name = 'a.pdf', bytes: Uint8Array = plainBytes) {
  const file = new File([bytes as BlobPart], name, { type: 'application/pdf' });
  (file as any).arrayBuffer = () => new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });
  return file;
}
const protectedFile = (name: string) => pdf(`${name}.pdf`, new Uint8Array(readFileSync(`${process.cwd()}/src/lib/__fixtures__/encrypted/${name}.pdf`)));

function mount(overrides: Partial<EditorFileSessionOptions<any>> = {}) {
  const spies = {
    setLoadStatus: vi.fn(),
    setAnnouncement: vi.fn(),
    onNeedsUnlock: vi.fn(),
    initialize: vi.fn(),
    onDocument: vi.fn(),
    reloadPage: vi.fn(),
  };
  const ref = { current: null as Session | null };
  function Probe() {
    ref.current = useEditorFileSession<any>({
      tool: 'redact',
      file: null,
      pdfDocument: null,
      status: 'idle',
      messages: {
        invalidPdf: 'Choose a PDF file.',
        needsPassword: 'This PDF has a password. Unlock opens it.',
        ownerRestricted: 'This PDF is protected. Unlock takes the protection off.',
      },
      draft: { elements: [], actionHistory: [], isDirty: false, isElement: (_v: unknown): _v is any => true },
      ...spies,
      ...overrides,
    });
    return null;
  }
  host = document.createElement('div');
  document.body.appendChild(host);
  act(() => render(<Probe />, host!));
  return { spies, session: () => ref.current! };
}

describe('useEditorFileSession', () => {
  it('opens the first PDF: claims the slot at once, resets the tool, remembers the bytes and the recent', async () => {
    const { spies, session } = mount();
    const pending = session().handleFilesAdded([new File(['x'], 'notes.txt'), pdf('one.pdf'), pdf('two.pdf')]);
    expect(session().loadStartedRef.current).toBe(true);
    await act(async () => { await pending; });

    expect(mockedLoad).toHaveBeenCalledTimes(1);
    expect(mockedLoad.mock.calls[0][0].file.name).toBe('one.pdf');
    expect(spies.initialize).toHaveBeenCalledTimes(1);
    expect(session().fileBytesRef.current?.byteLength).toBe(plainBytes.byteLength);
    expect(cacheRecentFile).toHaveBeenCalledWith('redact', expect.objectContaining({ fileName: 'one.pdf', fileType: 'application/pdf' }));
    expect(spies.setLoadStatus).toHaveBeenLastCalledWith('editing');
  });

  it('holds the load failure the loader reports and clears it when the next load starts', async () => {
    const { session } = mount();
    expect(session().loadFailure).toBeNull();
    await act(async () => { await session().handleFilesAdded([pdf('one.pdf')]); });
    const report = mockedLoad.mock.calls[0][0].setLoadFailure!;
    act(() => report('offline-not-ready'));
    expect(session().loadFailure).toBe('offline-not-ready');
    await act(async () => { await session().handleFilesAdded([pdf('two.pdf')]); });
    expect(session().loadFailure).toBeNull();
  });

  it('gives the line for the failure, in the words the session was given (PDK-177)', async () => {
    const { session } = mount({ messages: { invalidPdf: '', needsPassword: '', ownerRestricted: '', load: { offlineNotReady: 'Offline.', readerNotLoaded: 'No reader.' } } });
    expect(session().loadFailureLine).toBeNull();
    await act(async () => { await session().handleFilesAdded([pdf('one.pdf')]); });
    const report = mockedLoad.mock.calls[0][0].setLoadFailure!;
    act(() => report('reader-not-loaded'));
    expect(session().loadFailureLine).toBe('No reader.');
    act(() => report('offline-not-ready'));
    expect(session().loadFailureLine).toBe('Offline.');
  });

  it('says so, and loads nothing, when no picked file is a PDF', async () => {
    const { spies, session } = mount();
    await act(async () => { await session().handleFilesAdded([new File(['x'], 'notes.txt')]); });
    expect(mockedLoad).not.toHaveBeenCalled();
    expect(spies.setAnnouncement).toHaveBeenCalledWith('Choose a PDF file.');
    expect(session().loadStartedRef.current).toBe(false);
  });

  it('lets a tool word the invalid-file and protected-file announcements', async () => {
    const { spies, session } = mount({ messages: { invalidPdf: 'Bad', needsPassword: 'Pw', ownerRestricted: 'Owner' } });
    await act(async () => { await session().handleFilesAdded([new File(['x'], 'n.txt')]); });
    expect(spies.setAnnouncement).toHaveBeenCalledWith('Bad');

    await act(async () => { await session().handleFilesAdded([protectedFile('needs-password')]); });
    expect(spies.onNeedsUnlock).toHaveBeenCalledWith('needs-password');
    expect(spies.setAnnouncement).toHaveBeenCalledWith('Pw');
    await act(async () => { await session().handleFilesAdded([protectedFile('owner-only')]); });
    expect(spies.setAnnouncement).toHaveBeenCalledWith('Owner');
  });

  it('lets the tool prepare a fresh file before anything sees it: its bytes and its first elements', async () => {
    // Another real PDF, as a tool that rewrites the file would hand back.
    const other = await buildPdf([{ lines: ['prepared'] }]);
    const prepared = other.buffer.slice(other.byteOffset, other.byteOffset + other.byteLength) as ArrayBuffer;
    let prepareCalls = 0;
    const prepareFile = async () => { prepareCalls += 1; return { bytes: prepared, elements: [{ id: 'imported-1' }] }; };
    const { spies, session } = mount({ prepareFile });
    await act(async () => { await session().handleFilesAdded([pdf()]); });
    expect(prepareCalls).toBe(1);
    expect(mockedLoad.mock.calls[0][0].bytes).toBe(prepared);
    expect(spies.initialize).toHaveBeenCalledWith(expect.objectContaining({ bytes: prepared, preset: { elements: [{ id: 'imported-1' }], actionHistory: [], saved: false, readBack: true } }));
    expect(session().editBytesRef.current).toBe(prepared);
    // The source stays the identity: what recents and the draft hold is the file as picked.
    expect(session().fileBytesRef.current).not.toBe(prepared);
    expect(session().fileBytesRef.current?.byteLength).toBe(plainBytes.byteLength);
    expect(cacheRecentFile).toHaveBeenCalledWith('redact', expect.objectContaining({ fileBytes: session().fileBytesRef.current }));
  });

  it('never prepares a file that comes with saved work', async () => {
    let prepareCalls = 0;
    const prepareFile = async () => { prepareCalls += 1; return { bytes: new ArrayBuffer(1), elements: [] }; };
    mount({ prepareFile });
    const options = mockedDraft.mock.calls[0][0];
    await act(async () => {
      await options.loadPdf(pdf(), plainBytes.slice().buffer, { elements: [{ id: 'el-1' }], actionHistory: [] } as any, true);
    });
    expect(prepareCalls).toBe(0);
  });

  it('a newer pick wins over an older one still being prepared', async () => {
    let releaseFirst: () => void = () => {};
    // Each pick's prepare is its own promise: the first is held, the second answers at once.
    let picks = 0;
    const prepareFile = (bytes: ArrayBuffer) => {
      picks += 1;
      if (picks > 1) return Promise.resolve({ bytes, elements: [] });
      return new Promise<{ bytes: ArrayBuffer; elements: never[] }>((resolve) => { releaseFirst = () => resolve({ bytes, elements: [] }); });
    };
    const { session } = mount({ prepareFile });
    const first = session().handleFilesAdded([pdf('old.pdf')]);
    await waitUntil(() => picks === 1);
    await act(async () => { await session().handleFilesAdded([pdf('new.pdf')]); });
    releaseFirst();
    await act(async () => { await first; });
    expect(mockedLoad).toHaveBeenCalledTimes(1);
    expect(mockedLoad.mock.calls[0][0].file.name).toBe('new.pdf');
  });

  it('says a picked file could not be read, names it, and gives the load slot back', async () => {
    const report = vi.spyOn(errorReport, 'reportError');
    const gone = pdf('gone.pdf');
    (gone as any).arrayBuffer = async () => { throw new RangeError('Array buffer allocation failed'); };
    const { spies, session } = mount({ tool: 'sign' });
    await act(async () => { await session().handleFilesAdded([gone]); });
    expect(mockedLoad).not.toHaveBeenCalled();
    expect(spies.setLoadStatus).toHaveBeenLastCalledWith('error');
    // PDK-163: a shortage of memory is not the file's fault, so the line says which it was.
    expect(session().loadFailureLine).toMatch(/ran out of memory\. Your file is \d+ B/);
    expect(spies.setAnnouncement).toHaveBeenCalledWith(session().loadFailureLine);
    expect(session().loadStartedRef.current).toBe(false);
    expect((report.mock.calls[0][1] as Error).name).toBe('SignFileReadOutOfMemory');
  });

  it('goes to the top of the page when a file replaces the open one, and leaves it for the first', async () => {
    const scrolled = vi.spyOn(window, 'scrollTo');
    const first = mount();
    await act(async () => { await first.session().handleFilesAdded([pdf('one.pdf')]); });
    expect(scrolled).not.toHaveBeenCalled();
    act(() => render(null, host!));
    const { session } = mount({ file: pdf('one.pdf'), status: 'editing' });
    await act(async () => { await session().handleFilesAdded([pdf('two.pdf')]); });
    expect(scrolled).toHaveBeenCalledWith({ top: 0, left: 0, behavior: 'instant' });
  });

  it('goes to the top for a picture that cannot be opened: the open file leaves, and the message is up there', async () => {
    const scrolled = vi.spyOn(window, 'scrollTo');
    const { spies, session } = mount({ file: pdf('one.pdf'), status: 'editing', opensImages: true });
    const broken = Object.assign(pdf('broken.png'), {});
    Object.defineProperty(broken, 'type', { value: 'image/png' });
    await act(async () => { await session().handleFilesAdded([broken]); });
    expect(spies.setLoadStatus).toHaveBeenLastCalledWith('error');
    expect(scrolled).toHaveBeenCalledWith({ top: 0, left: 0, behavior: 'instant' });
  });

  it('keeps the open document when its replacement cannot be read', async () => {
    const gone = pdf('gone.pdf');
    (gone as any).arrayBuffer = async () => { throw new RangeError('Array buffer allocation failed'); };
    const { spies, session } = mount({ file: pdf('open.pdf'), status: 'editing' });
    await act(async () => { await session().handleFilesAdded([gone]); });
    expect(spies.setLoadStatus).not.toHaveBeenCalled();
    expect(spies.setAnnouncement).toHaveBeenCalledWith(expect.stringMatching(/ran out of memory.*open\.pdf is still open\.$/));
    expect(session().loadFailure).toBeNull();
    expect(session().loadStartedRef.current).toBe(true);
  });

  it('says what happened to both files when the replacement is gone, until the next pick (PDK-253)', async () => {
    const gone = Object.assign(pdf('offer.pdf'), { arrayBuffer: async () => { throw new DOMException('gone', 'NotFoundError'); } });
    const { spies, session } = mount({ file: pdf('lease.pdf'), status: 'editing' });
    await act(async () => { await session().handleFilesAdded([gone]); });
    const line = 'offer.pdf didn’t open. It may have been moved or deleted since you picked it. lease.pdf is still open.';
    expect(session().stillOpenLine).toBe(line);
    expect(spies.setAnnouncement).toHaveBeenLastCalledWith(line);
    expect(spies.setLoadStatus).not.toHaveBeenCalled();
    await act(async () => { await session().handleFilesAdded([pdf('next.pdf')]); });
    expect(session().stillOpenLine).toBeNull();
  });

  describe('where the replaced document is, when the new file does not open (PDK-253)', () => {
    const damaged = () => pdf('damaged.pdf', new Uint8Array([1, 2, 3]));

    it('names it once it is in recents', async () => {
      const { session } = mount({ file: pdf('lease.pdf'), status: 'editing' });
      await act(async () => { await session().handleFilesAdded([pdf('lease.pdf')]); });
      await waitUntil(() => vi.mocked(cacheRecentFile).mock.settledResults.at(-1)?.value === true);
      expect(session().keptLine).toBeNull();
      await act(async () => { await session().handleFilesAdded([damaged()]); });
      expect(session().keptLine).toBe('lease.pdf is in your recent files on the home page, with everything you’ve done.');
    });

    it('claims nothing when this browser could not store it', async () => {
      indexedDB = undefined as unknown as IDBFactory;
      const { session } = mount({ file: pdf('lease.pdf'), status: 'editing' });
      await act(async () => { await session().handleFilesAdded([pdf('lease.pdf')]); });
      await act(async () => { await session().handleFilesAdded([damaged()]); });
      expect(session().keptLine).toBeNull();
    });

    it('claims nothing for a first file that does not open', async () => {
      const { session } = mount();
      await act(async () => { await session().handleFilesAdded([damaged()]); });
      expect(session().keptLine).toBeNull();
    });
  });

  it('a file that fails after one that ran out of memory does not keep its reason (PDK-163)', async () => {
    const failing = (name: string, error: Error) => Object.assign(pdf(name), { arrayBuffer: async () => { throw error; } });
    const { spies, session } = mount({ file: pdf('a.pdf'), status: 'error' });
    await act(async () => { await session().handleFilesAdded([failing('a.pdf', new RangeError('Array buffer allocation failed'))]); });
    expect(session().loadFailure).toBe('out-of-memory');
    await act(async () => { await session().handleFilesAdded([failing('b.pdf', new Error('no'))]); });
    expect(session().loadFailureLine).toBeNull();
    expect(spies.setAnnouncement).toHaveBeenLastCalledWith('Failed to load PDF file.');
  });

  it('ignores a slow read that fails after a newer file was picked', async () => {
    let fail!: (error: Error) => void;
    const slow = pdf('slow.pdf');
    (slow as any).arrayBuffer = () => new Promise((_, reject) => { fail = reject; });
    const { spies, session } = mount();
    const first = session().handleFilesAdded([slow]);
    await act(async () => { await session().handleFilesAdded([pdf('new.pdf')]); });
    fail(new RangeError('Array buffer allocation failed'));
    await act(async () => { await first; });
    expect(spies.setLoadStatus).not.toHaveBeenCalledWith('error');
    expect(session().loadStartedRef.current).toBe(true);
  });

  it('names a launched file whose handle cannot be opened', async () => {
    const report = vi.spyOn(errorReport, 'reportError');
    let consumer!: (params: { files?: any[] }) => Promise<void>;
    (window as any).launchQueue = { setConsumer: (fn: typeof consumer) => { consumer = fn; } };
    const { spies } = mount();
    await act(async () => { await consumer({ files: [{ getFile: async () => { throw Object.assign(new Error('no'), { name: 'NotFoundError' }); } }] }); });
    expect((report.mock.calls[0][1] as Error).name).toBe('RedactOpenLaunchedFileFileNotFound');
    expect(spies.setLoadStatus).toHaveBeenLastCalledWith('error');
  });

  it('reports a comment read-back that never answers', async () => {
    vi.useFakeTimers();
    const report = vi.spyOn(errorReport, 'reportError');
    const { session } = mount({ tool: 'sign', prepareFile: () => new Promise(() => {}) });
    void session().handleFilesAdded([pdf()]);
    await vi.advanceTimersByTimeAsync(21_000);
    vi.useRealTimers();
    expect(report.mock.calls.map((call) => (call[1] as Error).name)).toContain('SignReadCommentsStalled');
  });

  it('seeds the unique ids from a restored draft so a new mark never reuses one', async () => {
    const { session } = mount();
    const options = mockedDraft.mock.calls[0][0];
    await act(async () => {
      await options.loadPdf(pdf(), plainBytes.slice().buffer, { elements: [{ id: 'el-41' }], actionHistory: [] } as any, true);
    });
    expect(uniqueId()).toBe('el-42');
    expect(mockedLoad.mock.calls[0][0].restored).toBe(true);
    expect(session().fileBytesRef.current).not.toBeNull();
  });

  // The Undo chip reverts a step by its id: one shared with a restored step took the deleted box's own placing back too (PDK-298).
  it('seeds them from the restored steps too: the steps, what they captured and what they changed', async () => {
    mount();
    const options = mockedDraft.mock.calls[0][0];
    const next = () => Number(uniqueId().slice(3));
    const from = next() + 100;
    const base = { type: 'X', description: '', pageIndex: 0, timestamp: 0 };
    const box = (n: number, more = {}) => ({ id: `el-${n}`, pageIndex: 0, ...more });
    for (const [i, entry] of [
      { ...base, id: `el-${from}`, operation: 'add', elements: [{ element: box(1), index: 0 }] },
      { ...base, id: 'el-1', operation: 'delete', elements: [{ element: box(from + 100), index: 0 }] },
      { ...base, id: 'el-1', operation: 'update', updates: [{ id: 'el-1', before: {}, after: { repeatGroupId: `el-${from + 200}` } }] },
      { ...base, id: 'el-1', operation: 'update', updates: [{ id: 'el-1', before: { repeatGroupId: `el-${from + 300}` }, after: {} }] },
    ].entries()) {
      await act(async () => { await options.loadPdf(pdf(), plainBytes.slice().buffer, { elements: [box(0)], actionHistory: [entry] } as any, true); });
      expect(next()).toBe(from + i * 100 + 1);
    }
  });

  it('hands draft persistence the tool and the document state it saves', () => {
    const elements = [{ id: 'el-1' }];
    mount({
      tool: 'sign',
      status: 'editing',
      draft: { elements, actionHistory: [], carried: { color: '#000' } as any, details: { a: 1 } as any, isDirty: true, isElement: (_v: unknown): _v is any => true },
    });
    const options = mockedDraft.mock.calls.at(-1)![0];
    expect(options).toMatchObject({ tool: 'sign', status: 'editing', elements, isDirty: true, details: { a: 1 }, carried: { color: '#000' } });
  });

  it('lets a draft restore see that a manual pick has claimed the load slot', async () => {
    const { session } = mount();
    const slot = mockedDraft.mock.calls.at(-1)![0].loadStartedRef;
    expect(slot.current).toBe(false);
    const pending = session().handleFilesAdded([pdf()]);
    expect(slot.current).toBe(true);
    await act(async () => { await pending; });
  });

  it('opens a file the installed app was launched with (launchQueue)', async () => {
    let consumer!: (params: { files?: any[] }) => Promise<void>;
    (window as any).launchQueue = { setConsumer: (fn: typeof consumer) => { consumer = fn; } };
    mount();
    await act(async () => { await consumer({ files: [{ getFile: async () => pdf('launched.pdf') }] }); });
    expect(mockedLoad.mock.calls[0][0].file.name).toBe('launched.pdf');
  });

  it('ignores a launch once a file is already opening, and an empty one', async () => {
    let consumer!: (params: { files?: any[] }) => Promise<void>;
    (window as any).launchQueue = { setConsumer: (fn: typeof consumer) => { consumer = fn; } };
    const { session } = mount();
    await act(async () => { await consumer({ files: [] }); await consumer({}); });
    expect(mockedLoad).not.toHaveBeenCalled();
    session().loadStartedRef.current = true;
    await act(async () => { await consumer({ files: [{ getFile: async () => pdf() }] }); });
    expect(mockedLoad).not.toHaveBeenCalled();
  });

  describe('RED-77: a tool that opens pictures', () => {
    const pngBytes = () => new Uint8Array(readFileSync(`${process.cwd()}/src/lib/__fixtures__/photo-2.png`));
    const picture = (name = 'scan.png', type = 'image/png', bytes: Uint8Array = pngBytes()) => {
      const file = new File([bytes as BlobPart], name, { type });
      (file as any).arrayBuffer = async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      return file;
    };
    const magic = (bytes: ArrayBuffer) => new TextDecoder().decode(new Uint8Array(bytes, 0, 5));

    it('hands pdf.js the converted PDF while the picture stays the source', async () => {
      const { spies, session } = mount({ opensImages: true });
      await act(async () => { await session().handleFilesAdded([picture()]); });

      expect(mockedConvert).toHaveBeenCalledTimes(1);
      const loaded = mockedLoad.mock.calls[0][0];
      expect(magic(loaded.bytes)).toBe('%PDF-');
      expect(loaded.bytes).not.toBe(session().fileBytesRef.current);
      expect(spies.initialize).toHaveBeenCalledWith(expect.objectContaining({ bytes: expect.any(ArrayBuffer) }));
      const sourceBytes = new Uint8Array(session().fileBytesRef.current!);
      expect(Array.from(sourceBytes)).toEqual(Array.from(pngBytes()));
      expect(cacheRecentFile).toHaveBeenCalledWith('redact', expect.objectContaining({ fileName: 'scan.png', fileType: 'image/png', fileBytes: session().fileBytesRef.current }));
      expect(spies.setLoadStatus).toHaveBeenLastCalledWith('editing');
    });

    it('remembers a picture the browser gave no type as a picture, so its recent tile reopens it', async () => {
      const { session } = mount({ opensImages: true });
      await act(async () => { await session().handleFilesAdded([picture('drop.png', '')]); });
      expect(cacheRecentFile).toHaveBeenCalledWith('redact', expect.objectContaining({ fileName: 'drop.png', fileType: 'image/png' }));
    });

    it('announces the opening in the tool\'s picture words, not as a PDF', async () => {
      const { spies, session } = mount({
        opensImages: true,
        messages: { invalidPdf: 'x', needsPassword: 'x', ownerRestricted: 'x', pictureLoadedTemplate: 'Opened the picture "{name}".' },
      });
      await act(async () => { await session().handleFilesAdded([picture('scan.png')]); });
      expect(spies.setAnnouncement).toHaveBeenCalledWith('Opened the picture "scan.png".');
      expect(spies.setAnnouncement).not.toHaveBeenCalledWith(expect.stringContaining('Loaded PDF'));
    });

    it('refuses a picture when the tool does not open pictures (Sign)', async () => {
      const { spies, session } = mount();
      await act(async () => { await session().handleFilesAdded([picture()]); });
      expect(mockedLoad).not.toHaveBeenCalled();
      expect(spies.setAnnouncement).toHaveBeenCalledWith('Choose a PDF file.');
    });

    it('still opens a PDF first-come when pictures are accepted too', async () => {
      const { session } = mount({ opensImages: true });
      await act(async () => { await session().handleFilesAdded([new File(['x'], 'n.txt'), pdf('one.pdf'), picture()]); });
      expect(mockedConvert).not.toHaveBeenCalled();
      expect(mockedLoad.mock.calls[0][0].file.name).toBe('one.pdf');
    });

    it('announces invalidImage and errors when the picture cannot be converted', async () => {
      const unreadable = new Uint8Array([7, 1, 4, 2, 9]);
      const { spies, session } = mount({ opensImages: true, messages: { invalidPdf: 'Bad PDF', invalidImage: 'Bad picture', needsPassword: 'p', ownerRestricted: 'o' } });
      await act(async () => { await session().handleFilesAdded([picture('broken.png', 'image/png', unreadable)]); });
      expect(mockedLoad).not.toHaveBeenCalled();
      expect(spies.setLoadStatus).toHaveBeenLastCalledWith('error');
      expect(spies.setAnnouncement).toHaveBeenCalledWith('Bad picture');
    });

    it('says memory ran out, not that the picture is bad (PDK-163)', async () => {
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a real shortage of memory cannot be provoked in jsdom.
      mockedConvert.mockRejectedValueOnce(new RangeError('Array buffer allocation failed'));
      const { spies, session } = mount({ opensImages: true });
      await act(async () => { await session().handleFilesAdded([picture('huge.png')]); });
      expect(session().loadFailure).toBe('out-of-memory');
      expect(spies.setAnnouncement).toHaveBeenLastCalledWith(expect.stringContaining('ran out of memory'));
    });

    it('a newer pick wins over a picture still being converted', async () => {
      const real = await vi.importActual<typeof import('#lib/images/imageToPdfBytes.ts')>('#lib/images/imageToPdfBytes.ts');
      let release: () => void = () => {};
      const held = new Promise<void>((resolve) => { release = resolve; });
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: holds the picture's conversion open to prove a newer pick wins
      mockedConvert.mockImplementationOnce(async (file, bytes) => { await held; return real.imageToPdfBytes(file, bytes); });
      const { session } = mount({ opensImages: true });
      const first = session().handleFilesAdded([picture('old.png')]);
      await waitUntil(() => mockedConvert.mock.calls.length === 1);
      await act(async () => { await session().handleFilesAdded([picture('new.png')]); });
      release();
      await act(async () => { await first; });
      expect(mockedLoad).toHaveBeenCalledTimes(1);
      expect(mockedLoad.mock.calls[0][0].file.name).toBe('new.png');
    });

    it('restores a stored picture through the conversion', async () => {
      const { spies, session } = mount({ opensImages: true });
      const options = mockedDraft.mock.calls[0][0];
      const stored = new File([pngBytes() as BlobPart], 'kept.png', { type: 'image/png' });
      await act(async () => {
        await options.loadPdf(stored, pngBytes().buffer.slice(0) as ArrayBuffer, { elements: [{ id: 'el-1' }], actionHistory: [] } as any, true);
      });
      expect(mockedConvert).toHaveBeenCalledTimes(1);
      expect(mockedLoad.mock.calls[0][0].restored).toBe(true);
      expect(Array.from(new Uint8Array(session().fileBytesRef.current!))).toEqual(Array.from(pngBytes()));
      expect(spies.initialize).toHaveBeenCalledWith(expect.objectContaining({ restored: true }));
    });
  });

  // PDK-158: a code file that fails while a fresh pick opens reloads the page; the pick rides the reload.
  describe('PDK-158: a fresh pick survives a chunk-failure reload', () => {
    const chunkFailure = () => new TypeError('Failed to fetch dynamically imported module: https://pdkef.com/_astro/pdf.js');
    let reloadTaken: () => void;
    // As chunkReload.ts does: a failure it takes marks the reload pending until the page goes.
    const takeReload = (event: Event) => { event.preventDefault(); setReloadPending(true); };
    beforeEach(async () => {
      const real = await vi.importActual<typeof import('#lib/drafts/draftStore.ts')>('#lib/drafts/draftStore.ts');
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: fake-indexeddb clones with Node's structuredClone, so a restored hand-off's bytes are a Node-realm ArrayBuffer the shipped pdf.js refuses in jsdom; the real read runs and its bytes are copied into jsdom's realm. A browser has one realm.
      vi.mocked(peekHandoff).mockImplementation(async (...args) => {
        const record = await real.peekHandoff(...args);
        return record?.fileBytes ? { ...record, fileBytes: new Uint8Array(record.fileBytes as ArrayBuffer).slice().buffer } : record;
      });
      window.addEventListener('pdkef:chunk-failure', takeReload);
      reloadTaken = () => window.removeEventListener('pdkef:chunk-failure', takeReload); });
    afterEach(async () => { reloadTaken(); setReloadPending(false); await flushBeforeUpdateReload(); });

    it('a chunk failure on a fresh pick carries the file through the reload (PDK-158)', async () => {
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the engine chunk fails only when the build moved on, which jsdom cannot show.
      vi.mocked(getPdfjs).mockRejectedValueOnce(chunkFailure());
      const { session } = mount();
      await act(async () => { await session().handleFilesAdded([pdf('contract.pdf')]); });
      await flushBeforeUpdateReload();

      expect(readRecentFiles().filter((e) => e.fileName === 'contract.pdf')).toEqual([]);
      const carried = await peekHandoff('redact');
      expect(carried).toMatchObject({ fileName: 'contract.pdf', unopened: true });
      expect(Array.from(new Uint8Array(carried!.fileBytes as ArrayBuffer))).toEqual(Array.from(plainBytes));

      // The reloaded page: a fresh mount opens the carried file and only then lists it.
      act(() => render(null, host!));
      host!.remove();
      host = null;
      mockedLoad.mockClear();
      const reloaded = mount();
      await vi.waitFor(() => expect(readRecentFiles().filter((e) => e.fileName === 'contract.pdf')).toHaveLength(1));
      expect(mockedLoad.mock.calls[0][0].file.name).toBe('contract.pdf');
      expect(mockedLoad.mock.calls[0][0].bytes.byteLength).toBe(plainBytes.byteLength);
      await vi.waitFor(async () => expect(await peekHandoff('redact')).toBeNull());
      expect(reloaded.spies.initialize).toHaveBeenCalledTimes(1);
    });

    it('a normal fresh pick writes no hand-off', async () => {
      const { session } = mount();
      await act(async () => { await session().handleFilesAdded([pdf('contract.pdf')]); });
      await vi.waitFor(() => expect(readRecentFiles().filter((e) => e.fileName === 'contract.pdf')).toHaveLength(1));
      await flushBeforeUpdateReload();
      expect(await peekHandoff('redact')).toBeNull();
    });

    it('a newer pick replaces the carried file', async () => {
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the engine chunk fails only when the build moved on, which jsdom cannot show.
      vi.mocked(getPdfjs).mockRejectedValueOnce(chunkFailure());
      const { session } = mount();
      await act(async () => { await session().handleFilesAdded([pdf('first.pdf')]); });
      setReloadPending(false); // the first reload was called off
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the engine chunk fails only when the build moved on, which jsdom cannot show.
      vi.mocked(getPdfjs).mockRejectedValueOnce(chunkFailure());
      await act(async () => { await session().handleFilesAdded([pdf('second.pdf')]); });
      await flushBeforeUpdateReload();
      expect(await peekHandoff('redact')).toMatchObject({ fileName: 'second.pdf', unopened: true });
    });

    it('a pick pdf.js turns away is let go of, so no reload carries it', async () => {
      const { session } = mount();
      await act(async () => { await session().handleFilesAdded([pdf('broken.pdf', new TextEncoder().encode('%PDF-1.7\nnot really a pdf'))]); });
      await flushBeforeUpdateReload();
      expect(await peekHandoff('redact')).toBeNull();
    });
  });

  // The pre-paint script hides the tool while saved work reopens, until the editor is on screen (ToolStage.astro).
  describe('PDK-144: an open that ends without a document never leaves the page hidden', () => {
    const MARKERS = ['data-draft-hint', 'data-editor-restore'];
    const hidden = () => MARKERS.filter((name) => document.documentElement.hasAttribute(name));
    const damaged = new TextEncoder().encode('%PDF-1.7 broken');
    const hide = () => MARKERS.forEach((name) => document.documentElement.setAttribute(name, '1'));
    afterEach(() => {
      vi.useRealTimers();
      MARKERS.forEach((name) => document.documentElement.removeAttribute(name));
    });
    // The store is empty here, so the mount-time check finds nothing and lifts the markers. With work to reopen it
    // leaves them for the open to lift: put them back once the check is over.
    const mountHidden = async () => {
      hide();
      const mounted = mount();
      await waitUntil(() => hidden().length === 0);
      hide();
      return mounted;
    };
    const reopen = (file: File, bytes: Uint8Array) =>
      mockedDraft.mock.calls[0][0].loadPdf(file, bytes.slice().buffer, { elements: [], actionHistory: [] }, true) as unknown as Promise<void>;

    it('saved work whose open hangs', async () => {
      const { spies } = await mountHidden();
      vi.useFakeTimers();
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: an engine import that never settles cannot be made from a real one.
      vi.mocked(getPdfjs).mockReturnValueOnce(new Promise(() => {}));
      void reopen(pdf(), plainBytes); // reason: it never settles, that is the case under test
      await act(async () => { await vi.advanceTimersByTimeAsync(19_000); });
      expect(hidden()).toEqual(MARKERS);
      await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
      expect(spies.setLoadStatus).not.toHaveBeenCalledWith('error');
      expect(hidden()).toEqual([]);
    });

    const hang = async (open: () => Promise<void>) => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
      const hanging = Promise.withResolvers<void>();
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: an engine import that never settles cannot be made from a real one.
      vi.mocked(getPdfjs).mockImplementationOnce(() => { hanging.resolve(); return new Promise(() => {}); });
      void open(); // reason: it never settles, that is the case under test
      await hanging.promise;
      await act(async () => { vi.advanceTimersByTime(20_001); });
      vi.useRealTimers();
    };

    // Saved work comes from the store with `saved`; a hand-off (a file carried over a reload is one) does not.
    const reopenSaved = () => mockedDraft.mock.calls[0][0].loadPdf(pdf('saved.pdf'), plainBytes.slice().buffer, { elements: [], actionHistory: [], saved: true }, true) as unknown as Promise<void>;
    const reload = (session: () => ReturnType<typeof useEditorFileSession>) => act(async () => { await session().reloadToRetry(); });

    it('Reload after a hung fresh pick reopens that file by itself', async () => {
      const { session, spies } = mount({ status: 'loading' });
      await hang(() => session().handleFilesAdded([pdf('contract.pdf')]));
      expect(session().slowOpen).toBe('reader');
      await reload(session);
      expect(await peekHandoff('redact')).toMatchObject({ fileName: 'contract.pdf', unopened: true });
      expect(spies.reloadPage).toHaveBeenCalledTimes(1);
      expect(session().slowOpen).toBe('reader');
    });

    it('a file carried over a Reload that hangs again is carried again: its stored copy was used up', async () => {
      const { session } = mount({ status: 'loading' });
      await hang(() => reopen(pdf('contract.pdf'), plainBytes));
      await reload(session);
      expect(await peekHandoff('redact')).toMatchObject({ fileName: 'contract.pdf', unopened: true });
    });

    it('Reload after hung saved work carries nothing: it is on the device already', async () => {
      const { session, spies } = mount({ status: 'loading' });
      await hang(reopenSaved);
      await reload(session);
      expect(await peekHandoff('redact')).toBeNull();
      expect(spies.reloadPage).toHaveBeenCalledTimes(1);
    });

    it('Reload carries the newest pick', async () => {
      const { session } = mount({ status: 'loading' });
      await hang(() => session().handleFilesAdded([pdf('first.pdf')]));
      await hang(() => session().handleFilesAdded([pdf('second.pdf')]));
      await reload(session);
      expect(await peekHandoff('redact')).toMatchObject({ fileName: 'second.pdf' });
    });

    it('a pick that cannot be stored says so instead of reloading into another file', async () => {
      const { session, spies } = mount({ status: 'loading' });
      const gone = pdf('contract.pdf');
      await hang(() => session().handleFilesAdded([gone]));
      (gone as any).arrayBuffer = () => Promise.reject(new DOMException('moved since it was picked', 'NotFoundError'));
      await reload(session);
      expect(session().slowOpen).toBe('not-kept');
      expect(spies.reloadPage).toHaveBeenCalledTimes(0);
      vi.mocked(saveCarried).mockClear();
      await reload(session); // told, so this one just reloads
      expect(saveCarried).not.toHaveBeenCalled();
      expect(spies.reloadPage).toHaveBeenCalledTimes(1);
    });

    it('a file that opens while Reload is storing it is not reloaded away', async () => {
      const { session, spies } = mount({ status: 'loading' });
      const slow = pdf('contract.pdf');
      await hang(() => session().handleFilesAdded([slow]));
      const stored = Promise.withResolvers<ArrayBuffer>();
      (slow as any).arrayBuffer = () => stored.promise;
      const pressed = session().reloadToRetry();
      const end = mockedLoad.mock.calls.at(-1)![0].setSlowOpen!;
      act(() => end(null)); // what loadPdf says when an open ends
      stored.resolve(plainBytes.slice().buffer);
      await act(async () => { await pressed; });
      expect(session().slowOpen).toBeNull();
      expect(spies.reloadPage).toHaveBeenCalledTimes(0);
      await unparking();
      expect(await peekHandoff('redact')).toBeNull();
    });

    it('Reload pressed twice stores the file once', async () => {
      const { session, spies } = mount({ status: 'loading' });
      await hang(() => session().handleFilesAdded([pdf('contract.pdf')]));
      vi.mocked(saveCarried).mockClear();
      await act(async () => { await Promise.all([session().reloadToRetry(), session().reloadToRetry()]); });
      expect(saveCarried).toHaveBeenCalledOnce();
      expect(spies.reloadPage).toHaveBeenCalledOnce();
    });

    it('the card shows only while the file is opening', async () => {
      const { session } = mount({ status: 'editing' });
      await hang(() => session().handleFilesAdded([pdf('contract.pdf')]));
      expect(session().slowOpen).toBeNull();
    });

    it('a locked PDF that arrived over earlier work', async () => {
      const locked = new Uint8Array(readFileSync(`${process.cwd()}/src/lib/__fixtures__/encrypted/needs-password.pdf`));
      const { spies } = await mountHidden();
      await act(async () => { await reopen(pdf('locked.pdf', locked), locked); });
      expect(spies.onNeedsUnlock).toHaveBeenCalledWith('needs-password');
      expect(hidden()).toEqual([]);
    });

    it('a damaged file opened fresh, with the app\'s "Open with", over earlier work', async () => {
      vi.spyOn(console, 'error');
      const { spies, session } = await mountHidden();
      await act(async () => { await session().handleFilesAdded([pdf('damaged.pdf', damaged)]); });
      expect(spies.setLoadStatus).toHaveBeenLastCalledWith('error');
      expect(hidden()).toEqual([]);
    });
  });

  describe('PDK-144: saved marks outlive an open that fails', () => {
    const marks = [{ id: 'box-1', pageIndex: 0 }];
    const savedWork = async () => {
      await saveDraft('redact', { fileName: 'a.pdf', fileType: 'application/pdf', fileBytes: plainBytes.slice().buffer, elements: marks });
      vi.spyOn(console, 'error');
      const { spies, session } = mount();
      return { spies, open: (bytes: Uint8Array, elements: { id: string; pageIndex: number }[]) => act(async () => {
        await session().loadPdf(pdf('b.pdf', bytes), bytes.slice().buffer, { elements, actionHistory: [] }, true);
      }) };
    };

    it('reopening them on a device that is out of memory', async () => {
      const { spies, open } = await savedWork();
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a device out of memory, which jsdom cannot be.
      vi.mocked(getPdfjs).mockRejectedValueOnce(new RangeError('Array buffer allocation failed'));
      await open(plainBytes, marks);
      expect(spies.setLoadStatus).toHaveBeenLastCalledWith('error');
      expect((await loadDraft('redact'))?.elements).toEqual(marks);
    });

    it('a damaged file arriving from another tool', async () => {
      const { spies, open } = await savedWork();
      await open(new Uint8Array(new TextEncoder().encode('%PDF-1.7 broken')), []);
      expect(spies.setLoadStatus).toHaveBeenLastCalledWith('error');
      expect((await loadDraft('redact'))?.elements).toEqual(marks);
    });
  });

  it('is fine without a launchQueue', () => {
    expect(() => mount()).not.toThrow();
  });

  it('cancels the load in flight when the editor unmounts', async () => {
    const { session } = mount();
    const cancel = vi.fn();
    session().loadControllerRef.current = { cancel };
    const idBefore = session().loadIdRef.current;
    act(() => render(null, host!));
    expect(cancel).toHaveBeenCalled();
    expect(session().loadIdRef.current).toBe(idBefore + 1);
  });
});

describe('annotations read back out of a file, across reopens', () => {
  const toLocal = (bytes: ArrayBuffer | Uint8Array) => Uint8Array.from(new Uint8Array(bytes as ArrayBuffer)).buffer;
  const annotCount = async (bytes: ArrayBuffer) => (await PDFDocument.load(toLocal(bytes))).getPage(0).node.lookupMaybe(PDFName.of('Annots'), PDFArray)?.size() ?? 0;

  let marked: Uint8Array;
  let realLoadDraft: typeof loadDraft;
  beforeAll(async () => {
    marked = new Uint8Array(await buildHighlightedPdf({ lines: [{ text: 'hello' }], highlights: [{ line: 'hello' }] }));
    ({ loadDraft: realLoadDraft } = await vi.importActual<typeof import('#lib/drafts/draftStore.ts')>('#lib/drafts/draftStore.ts'));
  });
  beforeEach(() => {
    // fake-indexeddb hands bytes back from Node's realm, which pdf.js and pdf-lib refuse under jsdom (a browser has one realm).
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the stored bytes are copied into jsdom's realm
    vi.mocked(loadDraft).mockImplementation(async (tool) => {
      const record = await realLoadDraft(tool);
      return record?.fileBytes ? { ...record, fileBytes: toLocal(record.fileBytes) } : record;
    });
  });
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: puts the real store back
  afterEach(() => { vi.mocked(loadDraft).mockImplementation(realLoadDraft); });

  const noHistory: never[] = []; // one identity: a new array each render reads as a new edit
  function mountEditor(prepareFile: NonNullable<EditorFileSessionOptions<any>['prepareFile']> = readBackAnnotations) {
    const api = { elements: [] as any[], session: null as Session | null, status: '', savedWork: null as boolean | null, edit: (_next: any[]) => {} };
    function Probe() {
      const [file, setFile] = useState<File | null>(null);
      const [status, setStatus] = useState('idle');
      const [elements, setElements] = useState<any[]>([]);
      const [dirty, setDirty] = useState(false);
      api.elements = elements;
      api.status = status;
      api.edit = (next) => { setElements(next); setDirty(true); };
      api.session = useEditorFileSession<any>({
        tool: 'highlight-pdf', file, pdfDocument: null, status,
        setLoadStatus: setStatus, setAnnouncement: () => {}, onNeedsUnlock: () => {}, onDocument: () => {},
        messages: { invalidPdf: '', needsPassword: '', ownerRestricted: '' },
        prepareFile,
        initialize: ({ file: selected, preset }) => { setFile(selected); setElements(preset.elements); setDirty(false); api.savedWork = !!preset.saved; },
        draft: { elements, actionHistory: noHistory, isDirty: dirty, isElement: isEditorElement },
      });
      return null;
    }
    host = document.createElement('div');
    document.body.appendChild(host);
    act(() => render(<Probe />, host!));
    return api;
  }
  const unmount = () => { act(() => render(null, host!)); host!.remove(); host = null; };
  const opened = () => waitUntil(() => mockedLoad.mock.calls.length > 0 && mockedLoad.mock.settledResults.at(-1)?.type === 'fulfilled', { timeout: 4000 });
  const stored = () => waitUntil(() => vi.mocked(cacheRecentFile).mock.settledResults.at(-1)?.value === true, { timeout: 4000 });
  const saved = (api: ReturnType<typeof mountEditor>) => waitUntil(() => api.session!.draftSaveState === 'saved', { timeout: 4000 });
  const shownBytes = () => mockedLoad.mock.calls.at(-1)![0].bytes;

  async function pick(api: ReturnType<typeof mountEditor>) {
    await act(async () => { await api.session!.handleFilesAdded([pdf('marked.pdf', marked)]); });
    await stored();
  }
  async function reopen(prepareFile?: NonNullable<EditorFileSessionOptions<any>['prepareFile']>) {
    unmount();
    mockedLoad.mockClear();
    const api = mountEditor(prepareFile);
    await opened();
    return api;
  }

  it('brings the mark back after a reload with no edit, and stores the file as it was', async () => {
    const first = mountEditor();
    await pick(first);
    expect(first.elements).toHaveLength(1);
    const api = await reopen();
    await waitUntil(() => api.elements.length === 1);
    expect(await annotCount((await realLoadDraft('highlight-pdf'))!.fileBytes as ArrayBuffer)).toBe(1);
    expect(await annotCount(shownBytes())).toBe(0);
  });

  it('shows each mark once after an edit is saved and reopened', async () => {
    const first = mountEditor();
    await pick(first);
    await act(async () => { first.edit([{ ...first.elements[0], color: '#FF0000' }]); });
    await saved(first);
    const api = await reopen();
    await waitUntil(() => api.elements.length > 0);
    expect(api.elements).toHaveLength(1);
    expect(api.elements[0].color).toBe('#FF0000');
    expect(await annotCount(shownBytes())).toBe(0);
    expect(await annotCount(api.session!.editBytesRef.current!)).toBe(0);
    expect(await annotCount(api.session!.fileBytesRef.current!)).toBe(1);
  });

  it('keeps a deleted imported mark deleted', async () => {
    const first = mountEditor();
    await pick(first);
    await act(async () => { first.edit([]); });
    await saved(first);
    const api = await reopen();
    expect(api.elements).toEqual([]);
    expect(await annotCount(shownBytes())).toBe(0);
  });

  it('opens saved work from before the flag with its bytes untouched', async () => {
    const element = { id: 'h1', type: 'highlight', pageIndex: 0, left: 1, top: 1, width: 10, height: 2, color: '#FFF34D', bands: [{ left: 0, top: 0, width: 100, height: 100 }] };
    expect(await saveDraft('highlight-pdf', { fileName: 'marked.pdf', fileType: 'application/pdf', fileBytes: toLocal(marked), elements: [element], extra: {}, schemaVersion: 3 })).toBe(true);
    const api = mountEditor();
    await opened();
    await waitUntil(() => api.elements.length > 0);
    expect(api.elements).toEqual([element]);
    expect(await annotCount(shownBytes())).toBe(1);
    expect(api.session!.editBytesRef.current).toBe(api.session!.fileBytesRef.current);
  });

  it('does not open saved work when the reader cannot take its marks out of the file, and keeps the work', async () => {
    const element = { id: 'h1', type: 'highlight', pageIndex: 0, left: 1, top: 1, width: 10, height: 2, color: '#FFF34D', bands: [{ left: 0, top: 0, width: 100, height: 100 }] };
    const record = { fileName: 'marked.pdf', fileType: 'application/pdf', fileBytes: toLocal(marked), elements: [element], extra: { readBack: true }, schemaVersion: DRAFT_SCHEMA_VERSION };
    expect(await saveDraft('highlight-pdf', record)).toBe(true);
    // Opened, the marks would show twice, deleted ones again, and a download would hold both.
    const api = mountEditor(async (bytes) => ({ bytes, elements: [] }));
    await waitUntil(() => api.status === 'error');
    expect(mockedLoad).not.toHaveBeenCalled();
    expect((await realLoadDraft('highlight-pdf'))!.elements).toEqual([element]);
    unmount();
    const again = mountEditor();
    await waitUntil(() => again.elements.length === 1);
    expect(await annotCount(shownBytes())).toBe(0);
  });

  it('tells the tool whether the file came with work of its own', async () => {
    const first = mountEditor();
    await pick(first);
    expect(first.savedWork).toBe(false);
    const unedited = await reopen();
    await waitUntil(() => unedited.elements.length === 1);
    expect(unedited.savedWork).toBe(false);
    await act(async () => { unedited.edit([{ ...unedited.elements[0], color: '#FF0000' }]); });
    await saved(unedited);
    const edited = await reopen();
    await waitUntil(() => edited.elements[0]?.color === '#FF0000');
    expect(edited.savedWork).toBe(true);
  });
});
