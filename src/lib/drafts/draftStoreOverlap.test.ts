import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import * as errorReport from '../telemetry/errorReport.ts';
import { reqToPromise, withStore } from './draftIdb.ts';
import { MAX_RECENT_FILES, pruneOrphans, recentFileKey, workRecordKey } from './draftRecentIndex.ts';
import { cacheRecentFile, loadDraft, loadRecentFile, readCurrentEntryId, readRecentFiles, saveDraft } from './draftStore.ts';
import { writeEntry } from './draftWork.ts';

const bytes = (text: string) => new TextEncoder().encode(text).buffer;

const merge = (names: string[]) => ({
  files: names.map((name, i) => ({ fileId: i, fileName: name, fileType: 'application/pdf', fileBytes: bytes(name) })),
  plan: [],
  options: {},
  fileName: names[0]!,
  schemaVersion: 1,
});

const single = (name: string) => ({ fileName: name, fileType: 'application/pdf', fileBytes: bytes(name), schemaVersion: 1 });

/** A file and its work as a write leaves them, with no row in the list. */
const store = (id: string, savedAt: number) => withStore('readwrite', (objects) => {
  writeEntry(objects, { tool: workRecordKey(id), id, fileName: `${id}.pdf`, fileType: 'application/pdf', savedAt, work: {} }, { fileBytes: bytes(id) }, false);
});

const stored = async (id: string) => (await withStore('readonly', (objects) => reqToPromise(objects.getKey(recentFileKey(id))))) !== undefined;

describe('saves of different files that overlap (PDK-275)', () => {
  beforeEach(() => {
    globalThis.indexedDB = new IDBFactory();
    localStorage.clear();
  });
  afterEach(() => vi.restoreAllMocks());

  it('keeps the entry the pointer names', async () => {
    const report = vi.spyOn(errorReport, 'reportError');

    expect(await Promise.all([saveDraft('merge', merge(['a.pdf'])), saveDraft('merge', merge(['a.pdf', 'b.pdf']))])).toEqual([true, true]);
    expect(readCurrentEntryId('merge')).not.toBeNull();

    expect(await loadDraft('merge')).not.toBeNull();
    expect(report).not.toHaveBeenCalled();
  });

  it('keeps a file cached while another tool saves', async () => {
    await Promise.all([cacheRecentFile('sign', single('one.pdf')), saveDraft('redact', single('two.pdf'))]);

    expect(await loadDraft('sign')).not.toBeNull();
    expect(await loadDraft('redact')).not.toBeNull();
  });

  // A recent tile whose file is gone reports that before it tidies up, and the file may be opened again meanwhile.
  it('keeps a file opened again while its loss is being reported', async () => {
    await cacheRecentFile('sign', single('one.pdf'));
    const id = readCurrentEntryId('sign')!;
    await withStore('readwrite', (objects) => {
      objects.delete(recentFileKey(id));
      objects.delete(workRecordKey(id));
    });

    await Promise.all([loadRecentFile(id), cacheRecentFile('sign', single('one.pdf'))]);

    expect(await stored(id)).toBe(true);
    expect(readRecentFiles().map((row) => row.id)).toEqual([id]);
  });

  it('keeps a file another tab has just stored and not yet listed', async () => {
    await store('theirs', Date.now());

    await saveDraft('merge', merge(['a.pdf']));

    expect(await stored('theirs')).toBe(true);
  });

  // Not after the grace: the list holds six, and the seventh save takes the first off the device.
  it('deletes the file a save pushes off the list at once', async () => {
    const ids: string[] = [];
    for (let i = 0; i <= MAX_RECENT_FILES; i += 1) {
      await saveDraft('merge', merge([`${i}.pdf`]));
      ids.push(readCurrentEntryId('merge')!);
    }

    expect(await stored(ids[0]!)).toBe(false);
    expect(await stored(ids[1]!)).toBe(true);
  });

  it('deletes a file that has stayed unlisted', async () => {
    await store('left-behind', Date.now() - 60 * 60 * 1000);

    await saveDraft('merge', merge(['a.pdf']));

    expect(await stored('left-behind')).toBe(false);
  });

  it('keeps an entry stored again after the row that fell out of the list', async () => {
    const listedAt = Date.now() - 1000;
    await store('again', listedAt + 500);
    await store('gone', listedAt);
    const row = (id: string) => ({ id, tool: 'sign', fileName: `${id}.pdf`, savedAt: listedAt });

    await pruneOrphans([row('again'), row('gone')]); // the two rows listed before this save

    expect(await stored('again')).toBe(true);
    expect(await stored('gone')).toBe(false);
  });
});
