import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { EMPTY_MODEL, toEntry } from '../lib/mergeModel.ts';
import { drainPromises } from '../../../test/support/drainPromises.ts';
import { waitUntil } from '../../../test/support/waitUntil.ts';
import { useMergeFiles } from './useMergeFiles.ts';

vi.mock('#lib/telemetry/errorReport.ts', { spy: true });

describe('useMergeFiles', () => {
  let host: HTMLElement | null = null;
  afterEach(() => {
    if (host) { act(() => render(null, host!)); host.remove(); host = null; }
  });

  it('keeps inspectEntry (and so onDraftRestore) the same function across renders when no isOnline is passed', () => {
    const seen: unknown[] = [];
    const props = { model: EMPTY_MODEL, commitModel: vi.fn(), amendModel: vi.fn(), dispatch: vi.fn(), announce: vi.fn(), takeDropPosition: () => ({ fileIndex: 0, planIndex: 0 }), t: {} as never };
    function Host() {
      seen.push(useMergeFiles(props).inspectEntry);
      return null;
    }
    host = document.createElement('div');
    act(() => render(<Host />, host!));
    act(() => render(<Host />, host!));
    expect(seen.length).toBeGreaterThanOrEqual(2);
    expect(new Set(seen).size).toBe(1);
  });

  it('reports a moved file once however many paths find it gone (inspection, build, autosave)', async () => {
    vi.mocked(reportError).mockClear();
    const entry = toEntry(new File(['x'], 'gone.pdf', { type: 'application/pdf' }));
    const props = { model: { ...EMPTY_MODEL, entries: [entry] }, commitModel: vi.fn(), amendModel: vi.fn(), dispatch: vi.fn(), announce: vi.fn(), takeDropPosition: () => ({ fileIndex: 0, planIndex: 0 }), t: {} as never };
    let api!: ReturnType<typeof useMergeFiles>;
    function Host() {
      api = useMergeFiles(props);
      return null;
    }
    host = document.createElement('div');
    act(() => render(<Host />, host!));
    api.flagEntryMoved(entry.id, new DOMException('x', 'NotFoundError'), 'inspect');
    api.flagEntryMoved(entry.id, new DOMException('x', 'NotFoundError'), 'build');
    await waitUntil(() => vi.mocked(reportError).mock.calls.length > 0);
    await drainPromises();
    expect(vi.mocked(reportError)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(reportError).mock.calls[0][2]).toBe('merge_source_gone');
  });
});
