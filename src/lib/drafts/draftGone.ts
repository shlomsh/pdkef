import { reportError } from '../telemetry/errorReport.ts';
import { WorkError } from '../telemetry/diagnosedError.ts';
import { reqToPromise, withStore } from './draftIdb.ts';
import { readIndexEntries, recentFileKey, workRecordKey } from './draftRecentIndex.ts';

/** The recents list still names an entry the store no longer holds. */
class SavedDraftGone extends WorkError {
  constructor(tool: string) {
    super('SavedDraftGone', 'saved work is gone', { op: 'read', bytes: 'unknown', tool });
  }
}

/**
 * Reports a listed entry the store no longer holds, with what tells the causes apart: `others_listed` and `others_kept`
 * (other files listed and none still stored points at the browser clearing the store), `work_left` (our own deletes take
 * both records) and whether it was saved in the last day.
 */
export async function reportDraftGone(tool: string, id: string, step: string) {
  const error = new SavedDraftGone(tool);
  try {
    const rows = readIndexEntries();
    const keys = await withStore('readonly', (store) => reqToPromise(store.getAllKeys()));
    error.add({
      others_listed: rows.some((row) => row.id !== id),
      others_kept: rows.some((row) => row.id !== id && keys.includes(recentFileKey(row.id))),
      work_left: keys.includes(workRecordKey(id)),
      saved_today: rows.some((row) => row.id === id && Date.now() - row.savedAt < 86_400_000),
    });
  } catch {
    // expected: a store that cannot be read again leaves the report without these facts
  }
  reportError('drafts', error, step);
}
