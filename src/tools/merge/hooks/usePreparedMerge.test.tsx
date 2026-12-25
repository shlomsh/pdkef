// @vitest-environment jsdom
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { diagnosisOf } from '#lib/telemetry/diagnosedError.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { planForFile } from '#lib/pages/pagePlan.ts';
import { waitUntil } from '../../../test/support/waitUntil.ts';
import { mergePdfs, MergeFileError } from '../lib/merge.js';
import { usePreparedMerge } from './usePreparedMerge.ts';
import '#editor/adapters/pdf/keptPages.ts'; // loaded here, not inside a test's faked clock

vi.mock('#lib/telemetry/errorReport.ts', { spy: true });
vi.mock('../lib/merge.js', { spy: true });

describe('usePreparedMerge', () => {
  let host: HTMLElement | null = null;
  afterEach(() => {
    if (host) { act(() => render(null, host!)); host.remove(); host = null; }
  });

  it('reports a failed build as MergeBuild with the size, file count and page count banded (PDK-168)', async () => {
    const boom = new Error('boom');
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the failure has to come from the merge itself.
    vi.mocked(mergePdfs).mockRejectedValue(new MergeFileError('x', { fileIndex: 1, reason: 'unreadable', cause: boom }));
    const files = [new File([new Uint8Array(10)], 'a.pdf'), new File([new Uint8Array(20)], 'b.pdf')];
    const plan = [...planForFile(1, 2), ...planForFile(2, 1)];
    function Host() {
      usePreparedMerge({ files, plan, fileIds: [1, 2], addPageNumbers: false, title: '', quietPolicy: { baseMs: 0, stepMs: 0, maxMs: 0, burstWindowMs: 0 } });
      return null;
    }
    host = document.createElement('div');
    act(() => render(<Host />, host!));
    await waitUntil(() => vi.mocked(reportError).mock.calls.length > 0);
    const reported = vi.mocked(reportError).mock.calls[0][1];
    expect((reported as Error).name).toMatch(/^MergeBuild/);
    expect(diagnosisOf(reported)?.facts).toMatchObject({ bytes: 'under_1mb', files: '2_10', pages: '2_10', file_index: 1, kind: 'pdf' });
  });
});
