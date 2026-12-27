import type { FileSource, Visit } from '../telemetry/usageEventSchema';
import { reportStoreError, withStore } from './draftIdb.ts';
import { readWork } from './draftWork.ts';

/**
 * PDK-281: one document is one job for a tool, however many tabs, reloads and visits it takes. It is kept in the entry's
 * own work record, found by the file's contents, so the same file picked again is the same job and removing the file
 * removes this too. It stays on the device: only bands made from it are ever reported.
 */
export interface DocumentJob {
  startedAt: number;
  /** Page loads that opened the document, the first included. */
  opens: number;
  finished?: true;
  /** How the document came in the first time, and how new the browser was to PDkef then. */
  source?: FileSource;
  visit?: Visit;
}

/** The entries this page load already counted, as `tool id`. */
const counted = new Set<string>();

/** Puts what `change` makes of the job beside the stored work, in one transaction, so two tabs never both do it. Null when nothing changed; never rejects. */
async function changeJob(tool: string, id: string, change: (job: DocumentJob | undefined) => DocumentJob | null): Promise<DocumentJob | null> {
  try {
    return await withStore('readwrite', async (store) => {
      const { record } = await readWork(store, id);
      const next = record && change(record.jobs?.[tool]);
      if (next) store.put({ ...record, jobs: { ...record.jobs, [tool]: next } });
      return next;
    });
  } catch (e) {
    reportStoreError('drafts', e, 'document_job', 'DocumentJob', { op: 'write', bytes: 'unknown' });
    return null;
  }
}

/** Stored entry `id` was opened. The job as it is now, or null when it is finished, not stored, or counted before in this page load. */
export async function openJob(tool: string, id: string, start: Pick<DocumentJob, 'source' | 'visit'>): Promise<DocumentJob | null> {
  if (counted.has(`${tool} ${id}`)) return null;
  counted.add(`${tool} ${id}`);
  return changeJob(tool, id, (job) => (job?.finished ? null : { ...start, startedAt: Date.now(), ...job, opens: (job?.opens ?? 0) + 1 }));
}

/** A copy of the document was made and passed on. The job, the first time only; null after that, or when it was never opened as one. */
export async function finishJob(tool: string, id: string): Promise<DocumentJob | null> {
  return changeJob(tool, id, (job) => (!job || job.finished ? null : { ...job, finished: true }));
}

/** @testSeam */
export function forgetCountedJobs(): void {
  counted.clear();
}
