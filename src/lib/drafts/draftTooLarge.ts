import { WorkError } from '../telemetry/diagnosedError.ts';
import { reportError } from '../telemetry/errorReport.ts';

// draftStore.ts's MERGE_DRAFT_MAX_BYTES, copied: importing it makes the UI file every page loads export it, which /open/'s
// precache budget pays for. draftTooLarge.test.ts holds the two equal.
const MERGE_DRAFT_MAX_BYTES = 200 * 1024 * 1024;

/** Merge or Scan files over the size a multi-file draft may keep: saveDraft refuses them, so the work is not kept. */
class DraftTooLarge extends WorkError {
  constructor(facts: { bytes: number; files: number; limit_mb: number; tool: string }) {
    super('DraftTooLarge', 'the files are over the size a multi-file draft may keep, so it is not saved', { op: 'write', ...facts });
  }
}

const reported = new Set<string>();

/**
 * Reports, once per tool and page, files over MERGE_DRAFT_MAX_BYTES (PDK-168: a limit we set is never quiet in our
 * reports). Called beside saveDraft by its multi-file callers; it lives apart from draftStore.ts, which every page
 * that keeps a file loads.
 */
export function noteDraftTooLarge(tool: string, sizes: number[]): void {
  const bytes = sizes.reduce((sum, size) => sum + size, 0);
  if (bytes <= MERGE_DRAFT_MAX_BYTES || reported.has(tool)) return;
  reported.add(tool);
  reportError('drafts', new DraftTooLarge({ bytes, files: sizes.length, limit_mb: MERGE_DRAFT_MAX_BYTES / (1024 * 1024), tool }), 'draft_too_large');
}

/** @testSeam */
export function resetDraftTooLargeForTest(): void {
  reported.clear();
}
