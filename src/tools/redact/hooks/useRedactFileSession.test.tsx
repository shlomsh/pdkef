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
import { resetUsageEventsForTests } from '#lib/telemetry/productAnalytics.ts';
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
});
