import { beforeEach, describe, expect, it, vi } from 'vitest';
import { diagnosisOf } from '../telemetry/diagnosedError.ts';
import { reportError } from '../telemetry/errorReport.ts';
import { MERGE_DRAFT_MAX_BYTES } from './draftStore.ts';
import { noteDraftTooLarge, resetDraftTooLargeForTest } from './draftTooLarge.ts';

vi.mock('../telemetry/errorReport.ts', { spy: true });

const MB = 1024 * 1024;

describe('noteDraftTooLarge (PDK-168)', () => {
  beforeEach(() => {
    vi.mocked(reportError).mockClear();
    resetDraftTooLargeForTest();
  });

  it('reports files over the draft limit once per tool, with their size and count as bands', () => {
    noteDraftTooLarge('merge', [150 * MB, 60 * MB]);
    noteDraftTooLarge('merge', [150 * MB, 70 * MB]);
    expect(reportError).toHaveBeenCalledTimes(1);
    const [area, error, step] = vi.mocked(reportError).mock.calls[0];
    expect([area, step]).toEqual(['drafts', 'draft_too_large']);
    expect(error).toMatchObject({ name: 'DraftTooLarge' });
    expect(diagnosisOf(error)).toMatchObject({ pillar: 'work', facts: { bytes: 'under_250mb', files: '2_10', limit_mb: 200, tool: 'merge' } });
    noteDraftTooLarge('scan', [MERGE_DRAFT_MAX_BYTES + 1]);
    expect(reportError).toHaveBeenCalledTimes(2);
  });

  it('says nothing at or under the limit, which is draftStore's own', () => {
    noteDraftTooLarge('scan', [MERGE_DRAFT_MAX_BYTES]);
    expect(reportError).not.toHaveBeenCalled();
  });
});
