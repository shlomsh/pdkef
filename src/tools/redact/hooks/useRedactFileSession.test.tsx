import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../../test/support/realPdfjs.ts';
import useRedactFileSession from './useRedactFileSession.ts';
import { initialRedactStateFromPreferences } from '../lib/initialRedactState.ts';
import type { RedactState } from '../state/redactState.ts';
import { sendToSink } from '#lib/telemetry/analyticsSink.ts';
import { reportToolLifecycleEvent, resetUsageEventsForTests } from '#lib/telemetry/productAnalytics.ts';
import { resetTrailForTests } from '../lib/documentTrail.ts';
import { setReportingEnabledForTests } from '#lib/telemetry/errorReport.ts';
import { sinkCaptures } from '../../../test/support/sinkEvents.ts';
import { installBeaconRecorder } from '../../../test/support/beaconRecorder.ts';
import { markArrival } from '#lib/handoff/fileArrival.ts';
import { waitUntil } from '../../../test/support/waitUntil.ts';
import { buildPdf } from '../../../test/support/redactCheckPdfs.test-helper.ts';

// Spy-through: the real session, loader and report run; the sink shows what was handed to it.
vi.mock('#lib/telemetry/analyticsSink.ts', { spy: true });

describe('useRedactFileSession file size report (PDK-165)', () => {
  let root: HTMLElement;
  let session: ReturnType<typeof useRedactFileSession>;
  let bytes: Uint8Array;
  let state: RedactState;
  let draw: () => void;
  beforeAll(async () => {
    bytes = await buildPdf([{ lines: ['one'] }, { lines: ['two'] }]);
  });
  beforeEach(() => {
    indexedDB = new IDBFactory();
    resetTrailForTests();
    localStorage.clear();
    vi.stubEnv('PUBLIC_ANALYTICS_HOST', 'https://e.example.test');
    vi.stubEnv('PUBLIC_ANALYTICS_KEY', 'k');
    resetUsageEventsForTests();
    vi.mocked(sendToSink).mockClear();
    root = document.createElement('div');
    document.body.appendChild(root);
    state = initialRedactStateFromPreferences();
    function Probe() {
      session = useRedactFileSession({
        state, dispatch: vi.fn(), setAnnouncement: vi.fn(), setNeedsUnlock: vi.fn(),
        resetForNewFile: vi.fn(), shellLines: { offlineNotReady: '', readerNotLoaded: '', outOfMemory: { file: 'no memory for {size}', files: '', memory: '', memoryUnknown: 'shared' }, unknownProtection: '', replacementGone: '', stillOpen: '', replacedKept: '' },
      });
      return null;
    }
    draw = () => act(() => render(<Probe />, root));
    draw();
  });
  afterEach(() => {
    act(() => render(null, root));
    root.remove();
    vi.unstubAllEnvs();
  });

  it('reports the opened file as size and page bands once, never the exact numbers', async () => {
    const file = new File([bytes as BlobPart], 'secret-name.pdf', { type: 'application/pdf' });
    (file as any).arrayBuffer = () => Promise.resolve(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    await act(async () => { await session.handleFilesAdded([file]); });
    const events = vi.mocked(sendToSink).mock.calls.map(([e]) => e as { name: string; properties: Record<string, unknown> });
    const sizes = events.filter((e) => e.name === 'tool_file_size');
    expect(sizes).toHaveLength(1);
    expect(sizes[0].properties).toMatchObject({ tool: 'redact', size: 'under_1mb', pages: '2_10' });
    expect(JSON.stringify(sizes)).not.toContain('secret-name');
  });

  it('says where the work stood when the page is hidden (PDK-280)', () => {
    state = { ...state, document: { ...state.document, file: new File([], 'secret-name.pdf'), status: 'editing' } };
    draw();
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom's tab is always visible.
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    hidden.mockRestore();
    const left = vi.mocked(sendToSink).mock.calls.map(([e]) => e).filter(({ name }) => name === 'tool_left');
    expect(left).toMatchObject([{ properties: { tool: 'redact', reached: 'opened', marks: '0', stay: 'le10s' } }]);
  });

  it('follows a document over two visits under one id, from its opening to its saved copy (PDK-281)', async () => {
    const trail = () => vi.mocked(sendToSink).mock.calls.map(([e, , as]) => ({ ...(e as { name: string; properties: Record<string, unknown> }), as }))
      .filter(({ name }) => name === 'tool_document' || name === 'tool_browser');
    const document_ = () => trail().filter(({ name }) => name === 'tool_document');
    const open = async (bytes: Uint8Array) => {
      const file = new File([bytes as BlobPart], 'secret-name.pdf', { type: 'application/pdf' });
      (file as any).arrayBuffer = () => Promise.resolve(bytes.slice().buffer);
      markArrival('pick');
      reportToolLifecycleEvent('tool_file_accepted', 'redact');
      state = { ...state, document: { ...state.document, file, status: 'editing' }, save: { at: 'idle' } };
      draw();
      await act(async () => { await session.handleFilesAdded([file]); });
    };
    const mark = (id: string, more = {}) => ({ id, pageIndex: 0, type: 'whiteout', left: 1, top: 1, width: 5, height: 5, ...more }) as never;
    const change = (next: Partial<RedactState>) => { state = { ...state, ...next }; draw(); };

    const recorder = installBeaconRecorder();
    setReportingEnabledForTests(true);
    await open(bytes);
    await waitUntil(() => document_().length === 1);
    change({ edits: { ...state.edits, elements: [mark('a')] } });
    change({ edits: { ...state.edits, elements: [mark('a'), mark('b')] } });
    change({ edits: { ...state.edits, elements: [mark('a'), mark('c', { repeatGroupId: 'a', pageIndex: 1 })] } });
    change({ edits: { ...state.edits, elements: [mark('a'), mark('s', { type: 'whiteoutStroke' })] } });
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom's tab is always visible.
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    const before = recorder.calls.length;
    document.dispatchEvent(new Event('visibilitychange'));
    hidden.mockRestore();
    // Both reports of the moment go in one request: a second one is often lost on Chrome on Android.
    expect(sinkCaptures((await recorder.bodies()).slice(before)).map(({ event }) => event)).toEqual(['tool_left', 'tool_document']);
    expect(recorder.calls).toHaveLength(before + 1);
    act(() => render(null, root)); // the next page load
    state = { ...state, edits: { ...state.edits, elements: [] } };
    await open(bytes);
    await waitUntil(() => document_().length === 6);
    change({ save: { at: 'saved', copy: { blob: new Blob([]), name: 'copy.pdf' }, anyway: null } });
    change({ save: { at: 'idle' } });
    change({ save: { at: 'saved', copy: { blob: new Blob([]), name: 'copy.pdf' }, anyway: null } });

    expect(document_().map(({ properties: { stage, kind, way, repeated, marks } }) => ({ stage, kind, way, repeated, marks }))).toEqual([
      { stage: 'opened' },
      { stage: 'used', kind: 'whiteout', way: 'box', repeated: false },
      { stage: 'used', kind: 'whiteout', way: 'box', repeated: true },
      { stage: 'used', kind: 'whiteout', way: 'brush', repeated: false },
      { stage: 'left', marks: '2_5' },
      { stage: 'opened' },
      { stage: 'pressed' },
      { stage: 'finished' },
    ]);
    expect(new Set(document_().map(({ as }) => as)).size).toBe(1);
    const browser = trail().filter(({ name }) => name === 'tool_browser');
    expect(browser.map(({ properties }) => properties.stage)).toEqual(['opened', 'opened', 'finished']);
    expect(new Set(browser.map(({ as }) => as)).size).toBe(1);
    expect(browser[0].properties).toMatchObject({ source: 'pick', document: document_()[0].as });
    expect(JSON.stringify(trail())).not.toMatch(/secret-name|sha256/);

    // Another file takes this one's place unfinished, and then the first comes back: nothing is said of it twice.
    state = { ...state, edits: { ...state.edits, elements: [] } };
    await open(await buildPdf([{ lines: ['three'] }]));
    await waitUntil(() => document_().length === 9);
    change({ edits: { ...state.edits, elements: [mark('d')] } });
    state = { ...state, edits: { ...state.edits, elements: [] } };
    await open(bytes);
    await waitUntil(() => document_().length === 11);
    await open(await buildPdf([{ lines: ['four'] }]));
    await waitUntil(() => document_().length === 12);
    expect(document_().slice(8).map(({ properties: { stage, marks }, as }) => [stage, marks, as === document_()[0].as])).toEqual([
      ['opened', undefined, false], ['used', undefined, false], ['left', '1', false], ['opened', undefined, false],
    ]);
    setReportingEnabledForTests(false);
    recorder.restore();
  });

  it('a document left with every mark taken back says how the last one went, the most there were and the time since', async () => {
    const lefts = () => vi.mocked(sendToSink).mock.calls.map(([e]) => e as { name: string; properties: Record<string, unknown> })
      .filter(({ name, properties }) => name === 'tool_document' && properties.stage === 'left').map(({ properties: { marks, emptied, had, empty_for } }) => ({ marks, emptied, had, empty_for }));
    const opened = () => vi.mocked(sendToSink).mock.calls.filter(([e]) => e.name === 'tool_document' && e.properties.stage === 'opened').length;
    const recorder = installBeaconRecorder();
    setReportingEnabledForTests(true);
    vi.useFakeTimers({ toFake: ['performance'] });
    const show = (value: 'hidden' | 'visible') => {
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom's tab is always visible.
      const tab = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(value);
      document.dispatchEvent(new Event('visibilitychange'));
      if (value === 'visible') tab.mockRestore();
    };
    const mark = (id: string) => ({ id, pageIndex: 0, type: 'blackout', left: 1, top: 1, width: 5, height: 5 }) as never;
    const step = (id: string, type: string) => ({ id, type }) as never;
    const edit = (elements: never[], past: never[]) => { state = { ...state, edits: { ...state.edits, elements, history: { past, future: [] } } }; draw(); };
    const open = async (more: Uint8Array) => {
      const file = new File([more as BlobPart], 'secret-name.pdf', { type: 'application/pdf' });
      (file as any).arrayBuffer = () => Promise.resolve(more.slice().buffer);
      state = { ...state, document: { ...state.document, file, status: 'editing' }, edits: { ...state.edits, elements: [], history: { past: [], future: [] } } };
      draw();
      const before = opened();
      await act(async () => { await session.handleFilesAdded([file]); });
      await waitUntil(() => opened() === before + 1);
    };
    await open(bytes);
    edit([mark('a'), mark('b')], [step('1', 'ADD_ELEMENT')]);
    vi.advanceTimersByTime(20_000);
    edit([], [step('2', 'CLEAR_PAGE'), step('1', 'ADD_ELEMENT')]);
    vi.advanceTimersByTime(5_000);
    show('hidden');
    vi.advanceTimersByTime(3_600_000);
    show('visible');
    // The undo chip going away changes the edits, not how or when they were emptied.
    state = { ...state, edits: { ...state.edits, undoAction: null } };
    draw();
    vi.advanceTimersByTime(20_000);
    show('hidden');
    show('visible');
    edit([mark('c')], [step('3', 'ADD_ELEMENT')]);
    show('hidden');
    show('visible');
    await open(await buildPdf([{ lines: ['another'] }]));
    show('hidden');
    expect(lefts()).toEqual([
      { marks: '0', emptied: 'clear_page', had: '2_5', empty_for: 'le10s' },
      { marks: '0', emptied: 'clear_page', had: '2_5', empty_for: 'le30s' },
      { marks: '1' },
      { marks: '1' },
      { marks: '0' },
    ]);
    show('visible');
    vi.useRealTimers();
    setReportingEnabledForTests(false);
    recorder.restore();
  });

  it('says once whether the open document has words, also when they were read before its ids were made (PDK-281)', async () => {
    const reads = () => vi.mocked(sendToSink).mock.calls.map(([e]) => e as { properties: Record<string, unknown> }).filter(({ properties }) => properties.stage === 'read');
    const recorder = installBeaconRecorder();
    setReportingEnabledForTests(true);
    const file = new File([bytes as BlobPart], 'secret-name.pdf', { type: 'application/pdf' });
    (file as any).arrayBuffer = () => Promise.resolve(bytes.slice().buffer);
    state = { ...state, document: { ...state.document, file, status: 'editing' } };
    draw();
    act(() => session.onRead('some_pages'));
    expect(reads()).toEqual([]);
    await act(async () => { await session.handleFilesAdded([file]); });
    await waitUntil(() => reads().length === 1);
    act(() => session.onRead('some_pages'));
    expect(reads()).toMatchObject([{ name: 'tool_document', properties: { tool: 'redact', words: 'some_pages' } }]);

    // The next file has not been read yet: it is not given the last one's words.
    const next = await buildPdf([{ lines: ['three'] }]);
    const opened = () => vi.mocked(sendToSink).mock.calls.filter(([e]) => e.name === 'tool_document' && (e.properties as { stage?: string }).stage === 'opened').length;
    const second = new File([next as BlobPart], 'second.pdf', { type: 'application/pdf' });
    (second as any).arrayBuffer = () => Promise.resolve(next.slice().buffer);
    state = { ...state, document: { ...state.document, file: second } };
    draw();
    await act(async () => { await session.handleFilesAdded([second]); });
    await waitUntil(() => opened() === 2);
    expect(reads()).toHaveLength(1);
    setReportingEnabledForTests(false);
    recorder.restore();
  });
});
