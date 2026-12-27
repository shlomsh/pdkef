// PDK-167: a stored file is two records. `recent:<id>` holds the PDF and is written once; `work:<id>`
// holds what every tool did to it and is all a save writes, so a save costs the same for any file size.
//
// The version before kept the work inside `recent:<id>`, and a tab still running it goes on doing so.
// Those records are read as they are and never rewritten: `mergeEntry` takes, per tool, the newer of the
// two. Both records are always written and deleted in one transaction, so a work record without its file
// is left over from a file that version removed, and counts for nothing.
import { reqToPromise } from './draftIdb.ts';
import { recentFileKey, workRecordKey } from './draftRecentIndex.ts';
import { hasFileBytes, isObject, parseStoredEntry } from './draftRecords.ts';
import type { DocumentJob } from './documentJob.ts';
import type { DraftFile, StoredEntry, ToolWork } from './draftRecords.ts';

export interface WorkRecord {
  tool: string;
  id: string;
  fileName: string;
  fileType: string;
  /** A set of files can come back renamed, so their names are kept here too, in order. */
  files?: Omit<DraftFile, 'fileBytes'>[];
  savedAt: number;
  work: Record<string, ToolWork>;
  /** When a tool's work was cleared: an older copy of it inside `recent:<id>` stays cleared. */
  cleared?: Record<string, number>;
  /** The stored PDF turned out empty or missing: the next open or save stores it again. */
  fileLost?: boolean;
  /** Per tool, how far this document has come across visits (documentJob.ts). */
  jobs?: Record<string, DocumentJob>;
}

function parseWorkRecord(raw: unknown): WorkRecord | null {
  return isObject(raw) && isObject(raw.work) && Number.isFinite(raw.savedAt) ? (raw as unknown as WorkRecord) : null;
}

/** The file record and its work record as one entry. Pure. */
function mergeEntry(file: unknown, stored: unknown): StoredEntry | null {
  const entry = parseStoredEntry(file);
  const record = parseWorkRecord(stored);
  if (!entry || !record) return entry;
  const work = { ...record.work };
  for (const [tool, inside] of Object.entries(entry.work ?? {})) {
    const ours = Math.max(record.work[tool]?.updatedAt ?? -1, record.cleared?.[tool] ?? -1);
    if ((inside?.updatedAt ?? 0) > ours) work[tool] = inside;
  }
  return {
    ...entry,
    fileName: record.fileName,
    fileType: record.fileType,
    ...(entry.files ? { files: entry.files.map((each, i) => ({ ...each, ...record.files?.[i] })) } : {}),
    savedAt: Math.max(entry.savedAt, record.savedAt),
    work,
  };
}

/** Read a whole entry, the PDF included. Null when its file is not stored. */
export async function readEntry(store: IDBObjectStore, id: string): Promise<StoredEntry | null> {
  const [file, record] = await Promise.all([reqToPromise(store.get(recentFileKey(id))), reqToPromise(store.get(workRecordKey(id)))]);
  // Stored but not an object: no usable `savedAt`, so every caller treats it as expired and deletes it.
  return mergeEntry(file, record) ?? (file ? ({} as StoredEntry) : null);
}

/**
 * The work on an entry, without reading its PDF, and whether the PDF is stored. Only an entry the version
 * before wrote has no work record yet: that one is read whole, once, to carry its work over.
 */
export async function readWork(store: IDBObjectStore, id: string): Promise<{ hasFile: boolean; record: WorkRecord | null }> {
  const key = recentFileKey(id);
  const [storedKey, raw] = await Promise.all([reqToPromise(store.getKey(key)), reqToPromise(store.get(workRecordKey(id)))]);
  if (storedKey === undefined) return { hasFile: false, record: null };
  const record = parseWorkRecord(raw);
  if (record) return { hasFile: !record.fileLost, record };
  const entry = parseStoredEntry(await reqToPromise(store.get(key)));
  if (!entry) return { hasFile: false, record: null };
  const { fileName, fileType, savedAt, work = {} } = entry;
  return { hasFile: hasFileBytes(entry), record: { tool: workRecordKey(id), id, fileName, fileType, savedAt, work } };
}

/** Put the work record, and the PDF beside it only when it is not stored yet. */
export function writeEntry(
  store: IDBObjectStore, record: WorkRecord, file: Pick<StoredEntry, 'fileBytes' | 'files'>, hasFile: boolean,
) {
  const { id, fileName, fileType, savedAt } = record;
  if (!hasFile) store.put({ tool: recentFileKey(id), id, fileName, fileType, ...file, savedAt, work: {} } satisfies StoredEntry);
  const { fileLost: _stored, ...kept } = record;
  store.put(kept);
}

/**
 * The PDF of an entry could not be read back: keep the work, and have the file stored again next time. Looks again
 * first, since another tab may have stored it since.
 */
export async function noteFileLost(store: IDBObjectStore, id: string) {
  const [file, raw] = await Promise.all([reqToPromise(store.get(recentFileKey(id))), reqToPromise(store.get(workRecordKey(id)))]);
  const entry = parseStoredEntry(file);
  const record = parseWorkRecord(raw);
  if (record && !(entry && hasFileBytes(entry))) store.put({ ...record, fileLost: true });
}

/** Delete an entry: its PDF and its work. */
export function deleteEntry(store: IDBObjectStore, id: string) {
  store.delete(recentFileKey(id));
  store.delete(workRecordKey(id));
}
