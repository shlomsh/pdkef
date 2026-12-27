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
import { forgetCountedJobs } from '#lib/drafts/documentJob.ts';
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
    forgetCountedJobs();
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
        resetForNewFile: vi.fn(), shellLines: { offlineNotReady: '', readerNotLoaded: '', outOfMemory: 'no memory for {size}', unknownProtection: '', replacementGone: '', stillOpen: '', replacedKept: '' },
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

  it('counts a document once over two visits, from its start to its first saved copy (PDK-281)', async () => {
    const counts = () => vi.mocked(sendToSink).mock.calls.map(([e]) => e as { name: string; properties: Record<string, unknown> })
      .filter(({ name }) => name === 'tool_document').map(({ properties: { first: _first, ...rest } }) => rest);
    const open = async () => {
      const file = new File([bytes as BlobPart], 'secret-name.pdf', { type: 'application/pdf' });
      (file as any).arrayBuffer = () => Promise.resolve(bytes.slice().buffer);
      markArrival('pick');
      reportToolLifecycleEvent('tool_file_accepted', 'redact');
      state = { ...state, document: { ...state.document, file, status: 'editing' }, save: { at: 'idle' } };
      draw();
      await act(async () => { await session.handleFilesAdded([file]); });
    };
    const save = () => {
      state = { ...state, save: { at: 'saved', copy: { blob: new Blob([]), name: 'copy.pdf' }, anyway: null } };
      draw();
    };
    await open();
    await waitUntil(() => counts().length === 1);
    act(() => render(null, root));
    forgetCountedJobs(); // the next page load
    await open();
    await waitUntil(() => counts().length === 2);
    save();
    await waitUntil(() => counts().length === 3);
    expect(counts()).toEqual([
      { tool: 'redact', stage: 'started', source: 'pick', visit: 'new' },
      { tool: 'redact', stage: 'reopened', source: 'pick', visit: 'new', opens: '2', age: 'le30m' },
      { tool: 'redact', stage: 'finished', source: 'pick', visit: 'new', opens: '2', age: 'le30m' },
    ]);
    expect(JSON.stringify(counts())).not.toMatch(/secret-name|sha256/);
  });
});
