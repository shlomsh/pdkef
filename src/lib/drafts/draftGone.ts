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
 * Reports a listed entry the store no longer holds, with what tells the causes apart: `others_stored` (the other listed
 * files: `none` of them points at the browser clearing the store), `work_left` (our own deletes take both records) and
 * how long ago the entry was saved.
 */
export async function reportDraftGone(tool: string, id: string, step: string) {
  const error = new SavedDraftGone(tool);
  try {
    const rows = readIndexEntries();
    const keys = await withStore('readonly', (store) => reqToPromise(store.getAllKeys()));
    const others = rows.filter((row) => row.id !== id);
    const stored = others.filter((row) => keys.includes(recentFileKey(row.id))).length;
    const days = (Date.now() - (rows.find((row) => row.id === id)?.savedAt ?? NaN)) / 86_400_000;
    let found = stored ? 'some' : 'none';
    if (stored === others.length) found = others.length ? 'all' : 'no_others';
    let age = days < 7 ? 'under_7d' : 'older';
    if (days < 1) age = days < 1 / 24 ? 'under_1h' : 'under_1d';
    error.add({ others_stored: found, work_left: keys.includes(workRecordKey(id)), saved_age: age });
  } catch {
    // expected: a store that cannot be read again leaves the report without these facts
  }
  reportError('drafts', error, step);
}
