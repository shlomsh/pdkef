import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
// Installs a global `indexedDB` (and IDBFactory/IDBKeyRange/...) for jsdom,
// which implements everything else this file needs but not IndexedDB itself.
// Only the IndexedDB-backed describe blocks below touch it; every other
// describe block in this file is pure localStorage and does not need this
// import, but it is a global side-effecting install either way.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import * as errorReport from '../telemetry/errorReport.ts';
import {
  HANDOFF_MAX_AGE_MS, MAX_AGE_MS, MAX_RECENT_FILES, MERGE_DRAFT_MAX_BYTES,
  attachDraftPreview, cacheRecentFile, deleteDraft, hasDraftHint, isStoragePersisted, loadDraft, loadRecentFile,
  readCurrentEntryId, readDraftMeta, readRecentFiles, saveDraft, setCurrentEntry,
  sourceIdForBytes, sourceIdForFiles, subscribeToDraftChanges, saveHandoff, takeHandoff, peekHandoff, commitHandoff,
} from './draftStore.ts';
import { withStore } from './draftIdb.ts';

// Structured clone (what a real IndexedDB put/get round-trips through, and
// what fake-indexeddb faithfully emulates) copies an ArrayBuffer rather than
// preserving its identity, so a loaded record's fileBytes is never `===` the
// one that was saved - compare decoded content instead.
const text = (buffer) => new TextDecoder().decode(buffer);
const bytesOf = (value) => new TextEncoder().encode(value).buffer;

// Writes directly against the same database/store/keyPath draftStore.js
// itself opens, bypassing every one of its own writers. Used to seed shapes
// draftStore's public API can no longer produce on its own: a raw corrupt
// entry, or the pre-MEM-01 per-tool record shape a legacy browser profile
// would still have lying around. Those three literals are deliberately not
// imported: draftStoreServiceWorkerSync.test.js already guards
// DB_NAME/STORE_NAME/DB_VERSION against drifting out of sync with sw.js, and
// this lane's brief holds them fixed, so re-typing them here carries no real
// drift risk.
function putRawRecord(record) {
  return new Promise((resolve, reject) => {
    const openRequest = indexedDB.open('pdf-toolkit-workspace', 1);
    openRequest.onupgradeneeded = () => {
      const db = openRequest.result;
      if (!db.objectStoreNames.contains('workspace')) db.createObjectStore('workspace', { keyPath: 'tool' });
    };
    openRequest.onsuccess = () => {
      const db = openRequest.result;
      const tx = db.transaction('workspace', 'readwrite');
      tx.objectStore('workspace').put(record);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    };
    openRequest.onerror = () => reject(openRequest.error);
  });
}

function getRawRecord(key) {
  return new Promise((resolve, reject) => {
    const openRequest = indexedDB.open('pdf-toolkit-workspace', 1);
    openRequest.onupgradeneeded = () => {
      const db = openRequest.result;
      if (!db.objectStoreNames.contains('workspace')) db.createObjectStore('workspace', { keyPath: 'tool' });
    };
    openRequest.onsuccess = () => {
      const db = openRequest.result;
      const tx = db.transaction('workspace', 'readonly');
      const request = tx.objectStore('workspace').get(key);
      request.onsuccess = () => { db.close(); resolve(request.result); };
      request.onerror = () => { db.close(); reject(request.error); };
    };
    openRequest.onerror = () => reject(openRequest.error);
  });
}

describe('hasDraftHint and readDraftMeta (pointer + recency index, no IndexedDB)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  function seedIndexRow(row) {
    localStorage.setItem('pdf-toolkit:workspace:recent-files', JSON.stringify([row]));
  }

  it('hasDraftHint is false with no pointer', () => {
    expect(hasDraftHint('sign')).toBe(false);
  });

  it('hasDraftHint is false when the pointer\'s entry has fallen out of the index', () => {
    setCurrentEntry('sign', 'sha256:gone');
    expect(hasDraftHint('sign')).toBe(false);
  });

  it('hasDraftHint is true once the pointer\'s entry is in the index, regardless of hasWork', () => {
    setCurrentEntry('sign', 'sha256:a');
    seedIndexRow({ id: 'sha256:a', tool: 'sign', fileName: 'contract.pdf', savedAt: Date.now() });
    expect(hasDraftHint('sign')).toBe(true);
  });

  it('hasDraftHint agrees with the head script on a corrupt index: a pointer keeps the hint', () => {
    // ToolPageLayout's pre-paint script keeps its restore marker when the
    // index cannot be parsed; the island must not contradict it and release
    // the marker before IndexedDB has answered (QUAL-10).
    setCurrentEntry('merge', 'sha256:a');
    localStorage.setItem('pdf-toolkit:workspace:recent-files', '{not valid json');
    expect(hasDraftHint('merge')).toBe(true);
    expect(hasDraftHint('sign')).toBe(false);
  });

  it('readDraftMeta returns null with no pointer', () => {
    expect(readDraftMeta('sign')).toBeNull();
  });

  it('readDraftMeta returns the pointed entry\'s index row', () => {
    setCurrentEntry('sign', 'sha256:a');
    seedIndexRow({
      id: 'sha256:a', tool: 'sign', fileName: 'contract.pdf', savedAt: Date.now(),
      preview: 'data:image/jpeg;base64,x', pageCount: 3,
    });
    expect(readDraftMeta('sign')).toEqual({
      fileName: 'contract.pdf', savedAt: expect.any(Number), preview: 'data:image/jpeg;base64,x',
      pageCount: 3, fileCount: undefined,
    });
  });

  it('readDraftMeta is scoped per tool: a redact pointer never reads sign\'s entry', () => {
    setCurrentEntry('redact', 'sha256:b');
    seedIndexRow({ id: 'sha256:b', tool: 'redact', fileName: 'scan.pdf', savedAt: Date.now() });
    expect(readDraftMeta('sign')).toBeNull();
    expect(readDraftMeta('redact').fileName).toBe('scan.pdf');
  });

  it('hides metadata once the entry has aged out, using the shared retention policy', () => {
    setCurrentEntry('sign', 'sha256:old');
    seedIndexRow({ id: 'sha256:old', tool: 'sign', fileName: 'old-contract.pdf', savedAt: Date.now() - MAX_AGE_MS });
    expect(readDraftMeta('sign')).toBeNull();
    expect(hasDraftHint('sign')).toBe(false);
  });
});

describe('readRecentFiles', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('removes expired entries without disturbing valid recent files', () => {
    const now = Date.now();
    localStorage.setItem('pdf-toolkit:workspace:recent-files', JSON.stringify([
      { id: 'current', tool: 'redact', fileName: 'current.pdf', savedAt: now },
      { id: 'old', tool: 'sign', fileName: 'old.pdf', savedAt: now - MAX_AGE_MS },
    ]));

    expect(readRecentFiles().map((file) => file.fileName)).toEqual(['current.pdf']);
    expect(JSON.parse(localStorage.getItem('pdf-toolkit:workspace:recent-files'))).toHaveLength(1);
  });

  it('keeps files with different content hashes even when their names match', () => {
    const now = Date.now();
    localStorage.setItem('pdf-toolkit:workspace:recent-files', JSON.stringify([
      { id: 'sha256:older-version', tool: 'sign', fileName: 'תעודת זהות.pdf', savedAt: now - 1_000 },
      { id: 'sha256:ios-copy', tool: 'sign', fileName: 'תעודת זהות.pdf', savedAt: now },
      { id: 'sha256:another-file', tool: 'sign', fileName: 'approval.pdf', savedAt: now - 2_000 },
    ]));

    expect(readRecentFiles().map((file) => file.id)).toEqual([
      'sha256:ios-copy',
      'sha256:older-version',
      'sha256:another-file',
    ]);
  });

  it('keeps one newest entry when the same content was opened in another tool', () => {
    const now = Date.now();
    localStorage.setItem('pdf-toolkit:workspace:recent-files', JSON.stringify([
      { id: 'sha256:same-file', tool: 'sign', fileName: 'identity.pdf', savedAt: now - 1_000 },
      { id: 'sha256:same-file', tool: 'redact', fileName: 'identity.pdf', savedAt: now },
    ]));

    expect(readRecentFiles()).toEqual([
      { id: 'sha256:same-file', tool: 'redact', fileName: 'identity.pdf', savedAt: now },
    ]);
    expect(JSON.parse(localStorage.getItem('pdf-toolkit:workspace:recent-files'))).toHaveLength(1);
  });
});

// attachDraftPreview closes the window where an entry exists with no thumbnail.
// The page-1 preview renders behind a dynamic pdf.js import, so it cannot sit in
// front of the first autosave, and it used to reach storage only as a side
// effect of the *next* save - which never comes if the visitor opens a document
// and then changes nothing. See useDraftPersistence.js.
describe('attachDraftPreview', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  function seedEntry(id, tool, overrides = {}) {
    setCurrentEntry(tool, id);
    localStorage.setItem('pdf-toolkit:workspace:recent-files', JSON.stringify([
      { id, tool, fileName: 'contract.pdf', savedAt: Date.now(), ...overrides },
    ]));
  }

  it('adds a preview to an entry that has none', () => {
    seedEntry('sha256:a', 'sign');

    expect(attachDraftPreview('sign', 'data:image/jpeg;base64,x')).toBe(true);
    expect(readDraftMeta('sign')).toEqual({
      fileName: 'contract.pdf', savedAt: expect.any(Number), preview: 'data:image/jpeg;base64,x',
      pageCount: undefined, fileCount: undefined,
    });
  });

  it('leaves the rest of the entry alone', () => {
    // Recent, not a fixed epoch literal: readDraftMeta applies the 28-day
    // retention on read, so a hardcoded timestamp makes this assert nothing
    // once it ages past MAX_AGE_MS - it just reads back null.
    const savedAt = Date.now() - 60_000;
    seedEntry('sha256:a', 'sign', { fileName: 'lease.pdf', savedAt });

    attachDraftPreview('sign', 'data:image/jpeg;base64,y');
    expect(readDraftMeta('sign')).toEqual({
      fileName: 'lease.pdf', savedAt, preview: 'data:image/jpeg;base64,y',
      pageCount: undefined, fileCount: undefined,
    });
  });

  // The guard that matters most. A preview resolving after the pointer moved
  // on - Replace file, or expiry - must not resurrect metadata for a
  // document the tool is no longer on.
  it('does not resurrect metadata when there is no current entry', () => {
    expect(attachDraftPreview('sign', 'data:image/jpeg;base64,x')).toBe(false);
    expect(readDraftMeta('sign')).toBeNull();
  });

  it('does not write to an entry that has aged out', () => {
    seedEntry('sha256:a', 'sign', { fileName: 'old.pdf', savedAt: Date.now() - MAX_AGE_MS });

    expect(attachDraftPreview('sign', 'data:image/jpeg;base64,x')).toBe(false);
    expect(readDraftMeta('sign')).toBeNull();
  });

  it('is scoped per tool', () => {
    seedEntry('sha256:b', 'redact', { fileName: 'scan.pdf' });

    expect(attachDraftPreview('sign', 'data:image/jpeg;base64,x')).toBe(false);
    expect(attachDraftPreview('redact', 'data:image/jpeg;base64,x')).toBe(true);
    expect(readDraftMeta('redact').preview).toBe('data:image/jpeg;base64,x');
  });

  it('ignores an empty preview rather than clearing an existing one', () => {
    seedEntry('sha256:a', 'sign', { preview: 'data:image/jpeg;base64,keep' });

    expect(attachDraftPreview('sign', '')).toBe(false);
    expect(readDraftMeta('sign').preview).toBe('data:image/jpeg;base64,keep');
  });
});

describe('draft source and cross-tab coordination boundaries', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    // This describe's own "binary storage unavailable" case means to exercise
    // hasIndexedDB() being false, which was simply true for jsdom by default
    // before this file also imported fake-indexeddb/auto (for the IndexedDB
    // describes further down) - that import makes a global `indexedDB` exist
    // for every describe in this module. Clearing it back out here restores
    // the "no IndexedDB in this environment" precondition that test still
    // means to cover; the IndexedDB describes below reinstate their own
    // fresh instance in their own beforeEach.
    globalThis.indexedDB = undefined;
  });

  it('uses a content address instead of a filename or document id for source bytes', async () => {
    const one = new TextEncoder().encode('same PDF bytes').buffer;
    const two = new TextEncoder().encode('same PDF bytes').buffer;
    const id = await sourceIdForBytes(one);

    expect(id).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(await sourceIdForBytes(two)).toBe(id);
    expect(await sourceIdForBytes(new TextEncoder().encode('different PDF').buffer)).not.toBe(id);
  });

  it('does not persist when binary storage is unavailable', async () => {
    expect(await saveDraft('sign', { fileBytes: new ArrayBuffer(1) })).toBe(false);
  });

  it('reports only a revision and policy for another tab, never draft data', () => {
    const changes = [];
    const stop = subscribeToDraftChanges('sign', (change) => changes.push(change));
    window.dispatchEvent(new StorageEvent('storage', {
      key: 'pdf-toolkit:workspace:draft-change:sign',
      newValue: JSON.stringify({
        kind: 'saved', revision: 7, updatedAt: 123, writerId: 'another-tab',
        fileName: 'private.pdf', sourceId: 'document-123', elements: [{ text: 'secret' }],
      }),
    }));
    stop();

    expect(changes).toEqual([{ revision: 7, kind: 'saved', conflictPolicy: 'last-writer-wins' }]);
    expect(JSON.stringify(changes)).not.toContain('private.pdf');
    expect(JSON.stringify(changes)).not.toContain('secret');
  });
});

// fake-indexeddb backed: exercises saveDraft/loadDraft/deleteDraft/cacheRecentFile
// against a real (in-memory) IndexedDB implementation instead of a mock,
// covering both record shapes the module writes into `work[tool]` -
// Sign/Redact's single `fileBytes` and Merge's multi-file `files` array
// (MERGE-13), and the one-entry-many-tools model MEM-01 introduced.
describe('saveDraft / loadDraft / deleteDraft / cacheRecentFile (IndexedDB, fake-indexeddb)', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    // A fresh backing store per test: draftStore.ts's database has no upgrade
    // path by design (see its header comment), so a record left behind by an
    // earlier test would otherwise leak into the next one's "fresh database"
    // assumptions - revision 1, no prior work to bump past.
    indexedDB = new IDBFactory();
  });

  it('reports a saveDraft failure to the error reporter under "drafts"', async () => {
    // The database moves to version 2 first, so the product's open at version 1 fails with a real VersionError.
    await new Promise((resolve, reject) => {
      const request = indexedDB.open('pdf-toolkit-workspace', 2);
      request.onupgradeneeded = () => { request.result.createObjectStore('workspace', { keyPath: 'tool' }); };
      request.onsuccess = () => { request.result.close(); resolve(); };
      request.onerror = () => reject(request.error);
    });
    const report = vi.spyOn(errorReport, 'reportError');
    const quiet = vi.spyOn(console, 'error');
    expect(await saveDraft('sign', { fileBytes: bytesOf('%PDF-1.4 x') })).toBe(false);
    expect(report).toHaveBeenCalledWith('drafts', expect.objectContaining({ name: 'DraftSaveFailed' }), 'save_draft');
    report.mockRestore();
    quiet.mockRestore();
  });

  it('round-trips a single-file (Sign) entry and bumps the revision on a second autosave of the same document', async () => {
    // The entry is content-addressed, so the bytes stay identical across
    // both saves - exactly like two autosaves of the same open PDF, where
    // only `elements` changes between them. Saving different bytes would
    // address a different entry entirely (see the multi-entry tests below),
    // not bump a revision on this one.
    const fileBytes = bytesOf('%PDF-1.4 sign draft');
    expect(await saveDraft('sign', {
      fileName: 'contract.pdf', fileType: 'application/pdf', fileBytes, elements: [],
    })).toBe(true);

    const first = await loadDraft('sign');
    expect(text(first.fileBytes)).toBe('%PDF-1.4 sign draft');
    expect(first.sourceId).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(first.revision).toBe(1);

    expect(await saveDraft('sign', {
      fileName: 'contract.pdf', fileType: 'application/pdf', fileBytes, elements: [{ id: 'sig-1' }],
    })).toBe(true);
    const second = await loadDraft('sign');
    expect(second.revision).toBe(2);
    expect(second.elements).toEqual([{ id: 'sig-1' }]);
  });

  it('keeps two tools\' work on the same entry side by side, each with its own revision', async () => {
    const fileBytes = bytesOf('%PDF-1.4 shared document');
    await saveDraft('sign', { fileName: 'form.pdf', fileType: 'application/pdf', fileBytes, elements: [{ id: 'sig-1' }] });
    await saveDraft('redact', { fileName: 'form.pdf', fileType: 'application/pdf', fileBytes, elements: [{ id: 'box-1' }] });
    // A second sign save must not disturb redact's work or revision.
    await saveDraft('sign', { fileName: 'form.pdf', fileType: 'application/pdf', fileBytes, elements: [{ id: 'sig-1' }, { id: 'sig-2' }] });

    const signRecord = await loadDraft('sign');
    const redactRecord = await loadDraft('redact');
    expect(signRecord.elements).toEqual([{ id: 'sig-1' }, { id: 'sig-2' }]);
    expect(signRecord.revision).toBe(2);
    expect(redactRecord.elements).toEqual([{ id: 'box-1' }]);
    expect(redactRecord.revision).toBe(1);
    // Same content, so the same entry: both pointers resolve to it.
    expect(signRecord.sourceId).toBe(redactRecord.sourceId);
  });

  it('round-trips a multi-file (Merge) entry with its plan and options, keyed to an order-sensitive sourceId', async () => {
    const files = [
      { fileName: 'invoice.pdf', fileType: 'application/pdf', fileBytes: bytesOf('file A bytes') },
      { fileName: 'receipt.pdf', fileType: 'application/pdf', fileBytes: bytesOf('file B bytes') },
    ];
    const plan = [{ file: 0, pages: 'all' }, { file: 1, pages: 'all' }];
    const options = { rotate: 0 };
    const expectedSourceId = await sourceIdForFiles(files);

    expect(await saveDraft('merge', {
      files, plan, options, fileName: 'invoice + 1 more', schemaVersion: 1,
    })).toBe(true);

    const loaded = await loadDraft('merge');
    expect(loaded.files.map((file) => text(file.fileBytes))).toEqual(['file A bytes', 'file B bytes']);
    expect(loaded.files.map((file) => file.fileName)).toEqual(['invoice.pdf', 'receipt.pdf']);
    expect(loaded.plan).toEqual(plan);
    expect(loaded.options).toEqual(options);
    expect(loaded.sourceId).toBe(expectedSourceId);
    expect(loaded).not.toHaveProperty('fileBytes');
    expect(loaded).not.toHaveProperty('preview');
  });

  it('gives the same files in a different order a different sourceId', async () => {
    const fileA = { fileName: 'a.pdf', fileBytes: bytesOf('A contents') };
    const fileB = { fileName: 'b.pdf', fileBytes: bytesOf('B contents') };

    const idAB = await sourceIdForFiles([fileA, fileB]);
    const idBA = await sourceIdForFiles([fileB, fileA]);

    expect(idAB).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(idBA).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(idAB).not.toBe(idBA);
  });

  it('refuses an empty multi-file draft and writes nothing', async () => {
    expect(await saveDraft('merge', { files: [], plan: [], options: {}, fileName: 'nothing' })).toBe(false);
    expect(await loadDraft('merge')).toBeNull();
    expect(localStorage.getItem('pdf-toolkit:workspace:current:merge')).toBeNull();
  });

  it('refuses a multi-file draft over MERGE_DRAFT_MAX_BYTES without writing, and sets no pointer', async () => {
    // A fake byteLength, not a real 200MB allocation: saveDraft sums
    // `fileBytes.byteLength` before it ever hashes the bytes, so a plain
    // object shaped like an ArrayBuffer exercises the same refusal path.
    const files = [{ fileName: 'huge.pdf', fileBytes: { byteLength: MERGE_DRAFT_MAX_BYTES + 1 } }];

    expect(await saveDraft('merge', { files, plan: [], options: {}, fileName: 'huge.pdf' })).toBe(false);
    expect(await loadDraft('merge')).toBeNull();
    expect(localStorage.getItem('pdf-toolkit:workspace:current:merge')).toBeNull();
  });

  it('writes pageCount and fileCount into the index row, and readDraftMeta returns them', async () => {
    const files = [
      { fileName: 'a.pdf', fileBytes: bytesOf('A') },
      { fileName: 'b.pdf', fileBytes: bytesOf('B') },
    ];
    expect(await saveDraft('merge', {
      files, plan: [], options: {}, fileName: 'a.pdf + 1 more',
      pageCount: 12, fileCount: 2, preview: 'data:image/jpeg;base64,x',
    })).toBe(true);

    expect(readDraftMeta('merge')).toEqual({
      fileName: 'a.pdf + 1 more', savedAt: expect.any(Number), preview: 'data:image/jpeg;base64,x',
      pageCount: 12, fileCount: 2,
    });
  });

  it('keeps pageCount and fileCount when attachDraftPreview later fills in a preview', async () => {
    const files = [{ fileName: 'a.pdf', fileBytes: bytesOf('A') }];
    expect(await saveDraft('merge', {
      files, plan: [], options: {}, fileName: 'a.pdf', pageCount: 3, fileCount: 1,
    })).toBe(true);

    expect(attachDraftPreview('merge', 'data:image/jpeg;base64,later')).toBe(true);
    expect(readDraftMeta('merge')).toEqual({
      fileName: 'a.pdf', savedAt: expect.any(Number), preview: 'data:image/jpeg;base64,later',
      pageCount: 3, fileCount: 1,
    });
  });

  it('treats a raw record with an empty files array as no entry, and clears only the pointer', async () => {
    const files = [];
    const id = 'sha256:ghost';
    setCurrentEntry('merge', id);
    await putRawRecord({
      tool: `recent:${id}`, id, fileName: 'ghost.pdf', files, work: { merge: { plan: [], options: {}, revision: 1 } },
      savedAt: Date.now(),
    });

    expect(await loadDraft('merge')).toBeNull();
    expect(readCurrentEntryId('merge')).toBeNull();
    // Only the pointer is dropped - the (still-corrupt) record itself is left
    // alone, exactly like a good entry's other tools' work would be.
    expect(await getRawRecord(`recent:${id}`)).not.toBeUndefined();
  });

  it('cacheRecentFile upserts the entry, sets the pointer, and never touches work', async () => {
    const fileBytes = bytesOf('%PDF-1.4 opened but not edited');
    expect(await cacheRecentFile('sign', {
      fileName: 'form.pdf', fileType: 'application/pdf', fileBytes, preview: 'data:image/jpeg;base64,x',
    })).toBe(true);

    expect(readCurrentEntryId('sign')).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(hasDraftHint('sign')).toBe(true);
    // Opening a file is not editing it: loadDraft still returns the record
    // (it is the tool's current file), but with no work[tool] to spread in.
    const record = await loadDraft('sign');
    expect(text(record.fileBytes)).toBe('%PDF-1.4 opened but not edited');
    expect(record.elements).toBeUndefined();

    // Saving work afterwards attaches to the same entry cacheRecentFile
    // already created, rather than starting a second one.
    await saveDraft('sign', { fileName: 'form.pdf', fileType: 'application/pdf', fileBytes, elements: [{ id: '1' }] });
    expect(readRecentFiles()).toHaveLength(1);
    expect((await loadDraft('sign')).elements).toEqual([{ id: '1' }]);
  });

  it('deleteDraft clears the tool\'s work but keeps the file, its bytes, and any other tool\'s work in recents', async () => {
    const fileBytes = bytesOf('%PDF-1.4 shared');
    await saveDraft('sign', { fileName: 'shared.pdf', fileType: 'application/pdf', fileBytes, elements: [{ id: '1' }] });
    await saveDraft('redact', { fileName: 'shared.pdf', fileType: 'application/pdf', fileBytes, elements: [{ id: '2' }] });
    const id = await sourceIdForBytes(fileBytes);

    expect(await deleteDraft('sign')).toBe(true);

    expect(await loadDraft('sign')).toBeNull();
    expect(readCurrentEntryId('sign')).toBeNull();
    // redact's work, and the file itself, survive untouched.
    const redactRecord = await loadDraft('redact');
    expect(redactRecord.elements).toEqual([{ id: '2' }]);
    const recovered = await loadRecentFile(id);
    expect(recovered).not.toBeNull();
    expect(text(recovered.fileBytes)).toBe('%PDF-1.4 shared');
    expect(recovered.work.sign).toBeUndefined();
    expect(recovered.work.redact).toBeDefined();
  });

  it('deleteDraft on a Merge entry with no other tool\'s work keeps the file in recents with an empty work map', async () => {
    const files = [{ fileName: 'a.pdf', fileType: 'application/pdf', fileBytes: bytesOf('A') }];
    await saveDraft('merge', { files, plan: [], options: {}, fileName: 'a.pdf' });
    const id = await sourceIdForFiles(files);

    expect(await deleteDraft('merge')).toBe(true);

    expect(await loadDraft('merge')).toBeNull();
    const recovered = await loadRecentFile(id);
    expect(recovered).not.toBeNull();
    expect(recovered.files.map((file) => text(file.fileBytes))).toEqual(['A']);
    expect(recovered.work).toEqual({});
  });

  it('deleteDraft with no current entry is a harmless no-op', async () => {
    expect(await deleteDraft('sign')).toBe(true);
  });

  // Eviction: recency only. An entry that was merely opened again outlives
  // one with real edits if the edited one is simply older - work is never a
  // reason to keep a slot. Only the Date clock is faked (not the timers,
  // which would also freeze fake-indexeddb's own internal scheduling - see
  // useMergeDraft.test.tsx's note on the same hazard) so each entry gets a
  // distinct, controlled savedAt.
  it('evicts the oldest entry by recency alone, even though it carries work, once a seventh arrives', async () => {
    const start = 1_700_000_000_000;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(start);
    try {
      // 'sign' is the tool whose pointer we track throughout: only the very
      // first entry (editedOldest) is ever saved through it, so its pointer
      // never moves - any later cacheRecentFile below uses 'redact' instead,
      // purely as filler to occupy the other five slots and then push a
      // seventh in. That is what makes the final loadDraft('sign') check
      // below mean "this pointer's entry was evicted", not "this pointer
      // moved on to something else".
      const editedOldest = bytesOf('edited oldest');
      await saveDraft('sign', { fileName: 'edited-oldest.pdf', fileType: 'application/pdf', fileBytes: editedOldest, elements: [{ id: '1' }] });
      const editedOldestId = await sourceIdForBytes(editedOldest);

      const untouchedIds = [];
      for (let index = 1; index <= 5; index += 1) {
        vi.setSystemTime(start + index * 1000);
        const bytes = bytesOf(`untouched ${index}`);
        // eslint-disable-next-line no-await-in-loop -- ordering the entries by savedAt is the point
        await cacheRecentFile('redact', { fileName: `untouched-${index}.pdf`, fileType: 'application/pdf', fileBytes: bytes });
        // eslint-disable-next-line no-await-in-loop
        untouchedIds.push(await sourceIdForBytes(bytes));
      }
      // Six entries so far (editedOldest + 5 untouched), all still present,
      // and the sign pointer is still on editedOldest.
      expect(readRecentFiles().map((entry) => entry.id)).toContain(editedOldestId);
      expect(readCurrentEntryId('sign')).toBe(editedOldestId);

      // The seventh, newest of all: pushes the six-slot index over, and the
      // oldest - editedOldest, the one with real work - falls out.
      vi.setSystemTime(start + 6000);
      const seventh = bytesOf('newest of all');
      await cacheRecentFile('redact', { fileName: 'newest.pdf', fileType: 'application/pdf', fileBytes: seventh });

      const ids = readRecentFiles().map((entry) => entry.id);
      expect(ids).toHaveLength(MAX_RECENT_FILES);
      expect(ids).not.toContain(editedOldestId);
      expect(ids).toEqual(expect.arrayContaining(untouchedIds));

      // The sign pointer is unchanged (still editedOldestId) but its entry
      // is gone: work and all, exactly the eviction rule this test is named for.
      expect(readCurrentEntryId('sign')).toBe(editedOldestId);
      expect(await loadDraft('sign')).toBeNull();
      expect(await getRawRecord(`recent:${editedOldestId}`)).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it('expires a whole entry - and every tool\'s work on it - 28 days after its last save', async () => {
    const start = 1_700_000_000_000;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(start);
    try {
      const fileBytes = bytesOf('%PDF-1.4 old file');
      await saveDraft('sign', { fileName: 'old.pdf', fileType: 'application/pdf', fileBytes, elements: [{ id: '1' }] });
      const id = await sourceIdForBytes(fileBytes);

      vi.setSystemTime(start + MAX_AGE_MS + 1);
      expect(await loadDraft('sign')).toBeNull();
      expect(await loadRecentFile(id)).toBeNull();
      expect(readRecentFiles()).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a save that supersedes its previous entry replaces that Recents row (SCAN-18)', async () => {
    const one = [{ fileName: 'a.jpg', fileType: 'image/jpeg', fileBytes: bytesOf('photo a') }];
    const two = [...one, { fileName: 'b.jpg', fileType: 'image/jpeg', fileBytes: bytesOf('photo b') }];
    expect(await saveDraft('scan-to-pdf', { files: one, fileName: 'Scan', pages: [] })).toBe(true);
    const firstId = readCurrentEntryId('scan-to-pdf');
    expect(await saveDraft('scan-to-pdf', { files: two, fileName: 'Scan', pages: [] }, { supersedes: firstId })).toBe(true);
    const secondId = readCurrentEntryId('scan-to-pdf');
    expect(secondId).not.toBe(firstId);
    expect(readRecentFiles().map((entry) => entry.id)).toEqual([secondId]);
    expect(await getRawRecord(`recent:${firstId}`)).toBeUndefined();
  });

  it('refuses to overwrite work from a newer version: nothing is written, moved or listed (PDK-195)', async () => {
    const newer = { fileBytes: bytesOf('%PDF newer'), fileName: 'a.pdf', schemaVersion: 4, elements: ['kept'] };
    await saveDraft('sign', newer);
    const id = readCurrentEntryId('sign');
    await saveDraft('sign', { fileBytes: bytesOf('%PDF other'), fileName: 'b.pdf', schemaVersion: 3 });
    const otherId = readCurrentEntryId('sign');
    const work = await getRawRecord(`work:${id}`);
    const file = await getRawRecord(`recent:${id}`);
    const rows = readRecentFiles();
    for (const schemaVersion of [3, undefined]) {
      expect(await saveDraft('sign', { fileBytes: bytesOf('%PDF newer'), fileName: 'renamed.pdf', schemaVersion, elements: [] })).toBe('newer');
    }
    expect(await getRawRecord(`work:${id}`)).toEqual(work);
    expect(await getRawRecord(`recent:${id}`)).toEqual(file);
    expect(readRecentFiles()).toEqual(rows);
    expect(readCurrentEntryId('sign')).toBe(otherId);
  });

  it('a refused save does not delete the entry it was to supersede (PDK-195)', async () => {
    const one = [{ fileName: 'a.jpg', fileBytes: bytesOf('photo a') }];
    const two = [...one, { fileName: 'b.jpg', fileBytes: bytesOf('photo b') }];
    await saveDraft('scan-to-pdf', { files: two, fileName: 'Newer', pages: [], schemaVersion: 2 });
    await saveDraft('scan-to-pdf', { files: one, fileName: 'Mine', pages: [], schemaVersion: 1 });
    const mineId = readCurrentEntryId('scan-to-pdf');
    expect(await saveDraft('scan-to-pdf', { files: two, fileName: 'Mine', pages: [], schemaVersion: 1 }, { supersedes: mineId })).toBe('newer');
    expect((await getRawRecord(`work:${mineId}`)).work['scan-to-pdf']).toBeDefined();
    expect(await getRawRecord(`recent:${mineId}`)).toBeDefined();
    expect(readCurrentEntryId('scan-to-pdf')).toBe(mineId);
  });

  it('a save never supersedes an entry whose work is from a newer version (PDK-195)', async () => {
    const one = [{ fileName: 'a.jpg', fileBytes: bytesOf('photo a') }];
    const two = [...one, { fileName: 'b.jpg', fileBytes: bytesOf('photo b') }];
    await saveDraft('scan-to-pdf', { files: one, fileName: 'Newer', pages: [], schemaVersion: 2 });
    const newerId = readCurrentEntryId('scan-to-pdf');
    const work = await getRawRecord(`work:${newerId}`);
    expect(await saveDraft('scan-to-pdf', { files: two, fileName: 'Grown', pages: [], schemaVersion: 1 }, { supersedes: newerId })).toBe(true);
    expect(await getRawRecord(`work:${newerId}`)).toEqual(work);
    expect(readRecentFiles().map((entry) => entry.id)).toContain(newerId);
  });

  it('saves as before over work from the same or an older version', async () => {
    const fileBytes = bytesOf('%PDF same');
    await saveDraft('sign', { fileBytes, fileName: 'a.pdf', schemaVersion: 2 });
    expect(await saveDraft('sign', { fileBytes, fileName: 'a.pdf', schemaVersion: 3, elements: ['x'] })).toBe(true);
    expect(await saveDraft('sign', { fileBytes, fileName: 'a.pdf', schemaVersion: 3, elements: ['y'] })).toBe(true);
    expect((await loadDraft('sign')).elements).toEqual(['y']);
  });

  it('deleteDraft with an entry id clears that entry, and keeps a pointer another tab moved', async () => {
    const mine = [{ fileName: 'a.jpg', fileBytes: bytesOf('photo a') }];
    const theirs = [{ fileName: 'b.jpg', fileBytes: bytesOf('photo b') }];
    await saveDraft('scan-to-pdf', { files: mine, fileName: 'Mine', pages: [] });
    const mineId = readCurrentEntryId('scan-to-pdf');
    await saveDraft('scan-to-pdf', { files: theirs, fileName: 'Theirs', pages: [] });
    const theirsId = readCurrentEntryId('scan-to-pdf');
    expect(await deleteDraft('scan-to-pdf', mineId)).toBe(true);
    expect(readCurrentEntryId('scan-to-pdf')).toBe(theirsId);
    expect((await getRawRecord(`work:${mineId}`)).work['scan-to-pdf']).toBeUndefined();
    expect((await getRawRecord(`work:${theirsId}`)).work['scan-to-pdf']).toBeDefined();
  });

  it('never supersedes an entry another tool has work on', async () => {
    const one = [{ fileName: 'a.pdf', fileBytes: bytesOf('%PDF a') }];
    const two = [...one, { fileName: 'b.pdf', fileBytes: bytesOf('%PDF b') }];
    await saveDraft('merge', { files: one, fileName: 'merged', plan: [] });
    const mergeId = readCurrentEntryId('merge');
    await saveDraft('scan-to-pdf', { files: one, fileName: 'Scan', pages: [] });
    expect(readCurrentEntryId('scan-to-pdf')).toBe(mergeId);
    await saveDraft('scan-to-pdf', { files: two, fileName: 'Scan', pages: [] }, { supersedes: mergeId });
    expect(readRecentFiles().map((entry) => entry.id)).toContain(mergeId);
    expect((await getRawRecord(`work:${mergeId}`)).work.merge).toBeDefined();
  });
});

// Exercises migrateLegacyDraft (the pre-MEM-01 per-tool record, keyed
// literally by tool name, folding into the new recents entry). Each test
// resets the module so ensureMigrated's one-time memoisation - deliberate in
// production, so a legacy record can never race a later write - does not
// carry a "already migrated" result over from a previous test's completely
// different IndexedDB/localStorage state.
describe('legacy per-tool draft migration', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    indexedDB = new IDBFactory();
    vi.resetModules();
  });

  async function freshStore() {
    return import('./draftStore.ts');
  }

  it('folds a legacy single-file (Sign) draft into a fresh entry, sets the pointer, and clears the legacy keys', async () => {
    const fileBytes = bytesOf('%PDF-1.4 legacy sign');
    const sourceId = await sourceIdForBytes(fileBytes);
    localStorage.setItem('pdf-toolkit:workspace:has-draft:sign', '1');
    localStorage.setItem('pdf-toolkit:workspace:draft-meta:sign', JSON.stringify({ fileName: 'contract.pdf', savedAt: Date.now() }));
    await putRawRecord({
      tool: 'sign', fileName: 'contract.pdf', fileType: 'application/pdf', fileBytes, sourceId,
      elements: [{ id: 'sig-1' }], extra: {}, schemaVersion: 2, savedAt: Date.now(), revision: 3, updatedAt: Date.now(), writerId: 'legacy-tab',
    });

    const store = await freshStore();
    const record = await store.loadDraft('sign');

    expect(record.elements).toEqual([{ id: 'sig-1' }]);
    expect(record.revision).toBe(3);
    expect(record.sourceId).toBe(sourceId);
    expect(store.readCurrentEntryId('sign')).toBe(sourceId);
    expect(await getRawRecord('sign')).toBeUndefined();
    expect(localStorage.getItem('pdf-toolkit:workspace:has-draft:sign')).toBeNull();
    expect(localStorage.getItem('pdf-toolkit:workspace:draft-meta:sign')).toBeNull();
  });

  it('folds a legacy draft into an entry that already exists for the same content, alongside the other tool\'s work', async () => {
    // Simulates a browser that had already saved a redact entry under the
    // new schema in one session (no legacy record around yet, so migration
    // found nothing to do), while a legacy sign draft for the *same* content
    // was still sitting untouched from before the MEM-01 upgrade - the two
    // only ever meet on a later session's migration pass, which is what the
    // second freshStore() below stands in for.
    const fileBytes = bytesOf('%PDF-1.4 shared with redact');
    const firstSession = await freshStore();
    await firstSession.saveDraft('redact', { fileName: 'form.pdf', fileType: 'application/pdf', fileBytes, elements: [{ id: 'box-1' }] });
    const sourceId = await sourceIdForBytes(fileBytes);

    await putRawRecord({
      tool: 'sign', fileName: 'form.pdf', fileType: 'application/pdf', fileBytes, sourceId,
      elements: [{ id: 'sig-1' }], extra: {}, schemaVersion: 2, savedAt: Date.now(), revision: 1, updatedAt: Date.now(), writerId: 'legacy-tab',
    });

    vi.resetModules();
    const secondSession = await freshStore();
    const signRecord = await secondSession.loadDraft('sign');
    const redactRecord = await secondSession.loadDraft('redact');
    expect(signRecord.elements).toEqual([{ id: 'sig-1' }]);
    expect(redactRecord.elements).toEqual([{ id: 'box-1' }]);
    expect(signRecord.sourceId).toBe(redactRecord.sourceId);
    expect(secondSession.readRecentFiles()).toHaveLength(1);
  });

  it('folds a legacy multi-file (Merge) draft into a fresh entry, preserving its plan and options', async () => {
    const files = [{ fileName: 'a.pdf', fileType: 'application/pdf', fileBytes: bytesOf('A') }];
    const sourceId = await sourceIdForFiles(files);
    await putRawRecord({
      tool: 'merge', fileName: 'a.pdf', files, plan: [{ key: '0:0', fileId: 0, pageIndex: 0, rotation: 0, skipped: false }],
      options: { addPageNumbers: true }, outputName: null, pageCount: 1, fileCount: 1, sourceId, schemaVersion: 1,
      savedAt: Date.now(), revision: 2, updatedAt: Date.now(), writerId: 'legacy-tab',
    });

    const store = await freshStore();
    const record = await store.loadDraft('merge');

    expect(record.files.map((file) => text(file.fileBytes))).toEqual(['A']);
    expect(record.plan).toEqual([{ key: '0:0', fileId: 0, pageIndex: 0, rotation: 0, skipped: false }]);
    expect(record.options).toEqual({ addPageNumbers: true });
    expect(store.readDraftMeta('merge')).toMatchObject({ fileName: 'a.pdf', pageCount: 1, fileCount: 1 });
  });

  it('keeps a migrated legacy draft at its own age in the index, so it cannot evict a file touched more recently', async () => {
    // Six entries saved under the new schema, then a legacy sign draft from
    // ten days ago turns up on the next session. Recency is by savedAt alone:
    // the old draft is the least recently touched, so it is the one that does
    // not fit, not the newest of the six.
    const firstSession = await freshStore();
    const start = Date.now();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(start);
    try {
      for (let i = 0; i < 6; i += 1) {
        vi.setSystemTime(start + i * 1000);
        await firstSession.cacheRecentFile('sign', { fileName: `fresh-${i}.pdf`, fileType: 'application/pdf', fileBytes: bytesOf(`%PDF fresh ${i}`) });
      }
      const legacyBytes = bytesOf('%PDF-1.4 ten days old');
      const legacyId = await sourceIdForBytes(legacyBytes);
      await putRawRecord({
        tool: 'sign', fileName: 'old.pdf', fileType: 'application/pdf', fileBytes: legacyBytes, sourceId: legacyId,
        elements: [{ id: 'sig-1' }], extra: {}, schemaVersion: 2, savedAt: start - 10 * 24 * 60 * 60 * 1000,
        revision: 1, updatedAt: start, writerId: 'legacy-tab',
      });

      vi.resetModules();
      const secondSession = await freshStore();
      await secondSession.loadDraft('sign');
      const names = secondSession.readRecentFiles().map((entry) => entry.fileName);
      expect(names).toHaveLength(6);
      expect(names).not.toContain('old.pdf');
      expect(names[0]).toBe('fresh-5.pdf');
    } finally {
      vi.useRealTimers();
    }
  });

  it('deletes an expired legacy draft outright instead of migrating it', async () => {
    const fileBytes = bytesOf('%PDF-1.4 old legacy sign');
    await putRawRecord({
      tool: 'sign', fileName: 'stale.pdf', fileType: 'application/pdf', fileBytes,
      elements: [], extra: {}, schemaVersion: 2, savedAt: Date.now() - MAX_AGE_MS - 1000,
      revision: 1, updatedAt: Date.now(), writerId: 'legacy-tab',
    });

    const store = await freshStore();
    expect(await store.loadDraft('sign')).toBeNull();
    expect(store.readRecentFiles()).toHaveLength(0);
    expect(await getRawRecord('sign')).toBeUndefined();
  });
});

/* Saving and keeping are two different promises. Without a persistence
   request the browser may evict this whole database whenever it likes, and
   the person is told nothing - reported from an installed iOS home-screen app
   where "Draft saved" had appeared and the work was gone on reopening.
   The request must be best-effort in the strictest sense: a browser with no
   Storage API, or one that throws on it, must still save. It fires on the
   first successful saveDraft, never on a plain open, so a visitor who only
   ever reads never triggers a permission request for nothing. */
describe('storage persistence request', () => {
  const bytes = () => new TextEncoder().encode('%PDF-1.4 persistence').buffer;

  beforeEach(() => {
    indexedDB = new IDBFactory();
    localStorage.clear();
  });

  it('asks the browser to keep this origin on the first successful save, and only asks once', async () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no navigator.storage, a browser that grants persist()
    const persist = vi.fn(() => Promise.resolve(true));
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no navigator.storage, a browser that grants persist()
    vi.stubGlobal('navigator', { ...globalThis.navigator, storage: { persist } });

    vi.resetModules();
    const mod = await import('./draftStore.ts');
    await mod.saveDraft('redact', { fileBytes: bytes(), fileName: 'a.pdf', fileType: 'application/pdf', elements: [] });
    await mod.saveDraft('redact', { fileBytes: bytes(), fileName: 'a.pdf', fileType: 'application/pdf', elements: [] });

    expect(persist).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it('does not ask on a plain read-only open - loadDraft, cacheRecentFile - only ever on saveDraft', async () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no navigator.storage, a browser that grants persist()
    const persist = vi.fn(() => Promise.resolve(true));
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no navigator.storage, a browser that grants persist()
    vi.stubGlobal('navigator', { ...globalThis.navigator, storage: { persist } });

    vi.resetModules();
    const mod = await import('./draftStore.ts');
    // A visitor who opens a file (cacheRecentFile, exactly what merely
    // loading a PDF does) and reads it back, but never saves any work,
    // must never trigger the request - openDb runs for both of these too.
    await mod.cacheRecentFile('sign', { fileName: 'a.pdf', fileType: 'application/pdf', fileBytes: bytes() });
    await mod.loadDraft('sign');
    expect(persist).not.toHaveBeenCalled();

    await mod.saveDraft('sign', { fileBytes: bytes(), fileName: 'a.pdf', fileType: 'application/pdf', elements: [] });
    expect(persist).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it('still saves when the browser has no Storage API at all', async () => {
    // jsdom has no Storage API, which is the case under test
    expect(navigator.storage).toBeUndefined();

    vi.resetModules();
    const mod = await import('./draftStore.ts');
    const saved = await mod.saveDraft('redact', {
      fileBytes: bytes(), fileName: 'b.pdf', fileType: 'application/pdf', elements: [{ id: 'x', pageIndex: 0, type: 'blur' }],
    });

    expect(saved).toBe(true);
    vi.unstubAllGlobals();
  });

  it('still saves when persist() rejects or throws', async () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: persist() that throws
    vi.stubGlobal('navigator', {
      ...globalThis.navigator,
      storage: { persist: () => { throw new Error('denied'); } },
    });

    vi.resetModules();
    const mod = await import('./draftStore.ts');
    const saved = await mod.saveDraft('redact', {
      fileBytes: bytes(), fileName: 'c.pdf', fileType: 'application/pdf', elements: [],
    });

    expect(saved).toBe(true);
    vi.unstubAllGlobals();
  });
});

// isStoragePersisted reports whether storage is actually guaranteed to
// survive eviction, defensively: an absent API, a throw, or a rejection must
// all read as 'unknown' rather than crash or count as an answer either way -
// the unpersisted-warning line (useDraftPersistence.js) must never fire just
// because a browser cannot tell us.
describe('isStoragePersisted', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('resolves the browser\'s own true/false answer', async () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a browser that granted persistence
    vi.stubGlobal('navigator', { ...globalThis.navigator, storage: { persisted: () => Promise.resolve(true) } });
    expect(await isStoragePersisted()).toBe(true);

    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a browser that granted persistence
    vi.stubGlobal('navigator', { ...globalThis.navigator, storage: { persisted: () => Promise.resolve(false) } });
    expect(await isStoragePersisted()).toBe(false);
  });

  it('resolves \'unknown\' when there is no Storage API at all', async () => {
    // jsdom has no Storage API, which is the case under test
    expect(navigator.storage).toBeUndefined();
    expect(await isStoragePersisted()).toBe('unknown');
  });

  it('resolves \'unknown\' when persisted() throws', async () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: persisted() that throws
    vi.stubGlobal('navigator', {
      ...globalThis.navigator,
      storage: { persisted: () => { throw new Error('denied'); } },
    });
    expect(await isStoragePersisted()).toBe('unknown');
  });

  it('resolves \'unknown\' when persisted() rejects', async () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: persisted() that rejects
    vi.stubGlobal('navigator', {
      ...globalThis.navigator,
      storage: { persisted: () => Promise.reject(new Error('denied')) },
    });
    expect(await isStoragePersisted()).toBe('unknown');
  });
});

describe('draft-change signal and concurrent saves (IndexedDB, fake-indexeddb)', () => {
  const SIGNAL_KEY = 'pdf-toolkit:workspace:draft-change:sign';
  const signalFrom = (writerId, revision = 9) => new StorageEvent('storage', {
    key: SIGNAL_KEY,
    newValue: JSON.stringify({ kind: 'saved', revision, updatedAt: 1, writerId }),
  });

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    indexedDB = new IDBFactory();
  });

  it('a save leaves a signal stamped with this tab, which this tab ignores while another tab\'s is heard', async () => {
    expect(await saveDraft('sign', { fileBytes: bytesOf('%PDF-1.4 signal'), elements: [] })).toBe(true);
    const signal = JSON.parse(localStorage.getItem(SIGNAL_KEY));
    expect(signal).toMatchObject({ kind: 'saved', revision: 1 });
    expect(typeof signal.writerId).toBe('string');

    const heard = [];
    const stop = subscribeToDraftChanges('sign', (change) => heard.push(change));
    // The storage event never reaches the tab that wrote, but a signal carrying our own id must not warn either.
    window.dispatchEvent(signalFrom(signal.writerId));
    expect(heard).toEqual([]);
    window.dispatchEvent(signalFrom('another-tab', 2));
    stop();

    expect(heard).toEqual([{ revision: 2, kind: 'saved', conflictPolicy: 'last-writer-wins' }]);
  });

  it('two saves of the same document at once land as revisions 1 and 2, not both as 1', async () => {
    const fileBytes = bytesOf('%PDF-1.4 concurrent same tool');
    const results = await Promise.all([
      saveDraft('sign', { fileName: 'a.pdf', fileBytes, elements: [{ id: 'first' }] }),
      saveDraft('sign', { fileName: 'a.pdf', fileBytes, elements: [{ id: 'second' }] }),
    ]);
    expect(results).toEqual([true, true]);

    const loaded = await loadDraft('sign');
    expect(loaded.revision).toBe(2);
    // The later transaction wins whole; the two saves are never blended.
    expect(['first', 'second']).toContain(loaded.elements[0].id);
    expect(loaded.elements).toHaveLength(1);
  });

  it('two tools saving the same document at once each keep their own work', async () => {
    const fileBytes = bytesOf('%PDF-1.4 concurrent two tools');
    await Promise.all([
      saveDraft('sign', { fileName: 'a.pdf', fileBytes, elements: [{ id: 'sig' }] }),
      saveDraft('redact', { fileName: 'a.pdf', fileBytes, elements: [{ id: 'redaction' }] }),
    ]);

    // Each save carries forward the other tool's work it read in its own transaction.
    setCurrentEntry('sign', await sourceIdForBytes(fileBytes));
    setCurrentEntry('redact', await sourceIdForBytes(fileBytes));
    expect((await loadDraft('sign')).elements).toEqual([{ id: 'sig' }]);
    expect((await loadDraft('redact')).elements).toEqual([{ id: 'redaction' }]);
    expect((await loadDraft('sign')).revision).toBe(1);
    expect((await loadDraft('redact')).revision).toBe(1);
  });
});

describe('peekHandoff / commitHandoff (a hand-off outlives its read)', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    indexedDB = new IDBFactory();
  });

  it('peek leaves the record in place, so a reload reads the same one again', async () => {
    await saveHandoff('sign', { fileName: 'p.pdf', fileBytes: bytesOf('pdf') });
    expect((await peekHandoff('sign')).fileName).toBe('p.pdf');
    expect((await peekHandoff('sign')).fileName).toBe('p.pdf');
  });

  it('commit deletes it, and only the named key', async () => {
    await saveHandoff('sign', { fileName: 'p.pdf', fileBytes: bytesOf('pdf') });
    await saveHandoff('merge', { fileName: 'm.pdf', fileBytes: bytesOf('m') });
    await commitHandoff('sign');
    expect(await peekHandoff('sign')).toBeNull();
    expect((await peekHandoff('merge')).fileName).toBe('m.pdf');
  });

  it('an invalid record is discarded by the peek that finds it', async () => {
    await saveHandoff('merge', { files: [] });
    expect(await peekHandoff('merge')).toBeNull();
    expect(await peekHandoff('merge')).toBeNull();
  });
});

describe('saveHandoff / takeHandoff (single and multi-file records)', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    indexedDB = new IDBFactory();
  });

  it('round-trips a single record and consumes it', async () => {
    expect(await saveHandoff('sign', { fileName: 'a.pdf', fileBytes: bytesOf('one'), from: 'home' })).toBe(true);
    const taken = await takeHandoff('sign');
    expect(taken.fileName).toBe('a.pdf');
    expect(taken.from).toBe('home');
    expect(text(taken.fileBytes)).toBe('one');
    expect(await takeHandoff('sign')).toBeNull();
  });

  it('leaves the synchronous pending key for the target page, editors included', async () => {
    await saveHandoff('split', { fileName: 'a.pdf', fileBytes: bytesOf('one') });
    expect(sessionStorage.getItem('pdkef:handoff-pending:split')).toBe('1');
    await saveHandoff('sign', { fileName: 'a.pdf', fileBytes: bytesOf('one') });
    expect(sessionStorage.getItem('pdkef:handoff-pending:sign')).toBe('1');
  });

  it('round-trips a multi record with its files in pick order', async () => {
    const files = [
      { fileName: 'b.pdf', fileType: 'application/pdf', fileBytes: bytesOf('bee') },
      { fileName: 'c.png', fileType: 'image/png', fileBytes: bytesOf('sea') },
    ];
    expect(await saveHandoff('merge', { files, from: 'home' })).toBe(true);
    const taken = await takeHandoff('merge');
    expect(taken.from).toBe('home');
    expect(taken.files.map((f) => f.fileName)).toEqual(['b.pdf', 'c.png']);
    expect(taken.files.map((f) => text(f.fileBytes))).toEqual(['bee', 'sea']);
    expect(await takeHandoff('merge')).toBeNull();
  });

  it('leaves a record the asker rejects in place for the page it is meant for', async () => {
    // 'compress' is one hand-off key for two pages (Compress and Compress Image): the image page
    // must not eat a PDF parked for the PDF page (production, 2026-10-15).
    await saveHandoff('compress', { fileName: 'doc.pdf', fileType: 'application/pdf', fileBytes: bytesOf('pdf') });
    expect(await takeHandoff('compress', (record) => record.fileType.startsWith('image/'))).toBeNull();
    const taken = await takeHandoff('compress', (record) => record.fileType === 'application/pdf');
    expect(taken.fileName).toBe('doc.pdf');
    expect(await takeHandoff('compress')).toBeNull();
  });

  it('does not return a handoff older than the age limit, and removes it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(1_000_000);
      await saveHandoff('sign', { fileName: 'old.pdf', fileBytes: bytesOf('old') });
      vi.setSystemTime(1_000_000 + HANDOFF_MAX_AGE_MS + 1);
      expect(await takeHandoff('sign')).toBeNull();
      // Consumed even though refused: it must not ambush a later visit.
      vi.setSystemTime(1_000_000);
      expect(await takeHandoff('sign')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('still returns a handoff exactly at the age limit', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(1_000_000);
      await saveHandoff('sign', { fileName: 'fresh.pdf', fileBytes: bytesOf('fresh') });
      vi.setSystemTime(1_000_000 + HANDOFF_MAX_AGE_MS);
      expect((await takeHandoff('sign')).fileName).toBe('fresh.pdf');
    } finally {
      vi.useRealTimers();
    }
  });

  it('returns null for a multi record with no files', async () => {
    await saveHandoff('merge', { files: [] });
    expect(await takeHandoff('merge')).toBeNull();
  });

  it('returns null for a multi record with an entry missing its bytes', async () => {
    await saveHandoff('merge', { files: [{ fileName: 'a.pdf', fileBytes: bytesOf('x') }, { fileName: 'b.pdf' }] });
    expect(await takeHandoff('merge')).toBeNull();
  });
});

// A store keyed by `tool` cannot be handed a non-object by put(), but a corrupt or foreign
// value is still a "stored but not parseable" read, and every reader used to clean it up the same
// way it cleans an empty or expired one. These make get() answer `'corrupt'` for one key.
describe('a stored value that is not an object is cleaned up, not left behind', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    indexedDB = new IDBFactory();
    vi.resetModules();
  });
  // A stored record that is not an object, which the shipped store's own put() cannot write (its store has a
  // keyPath). A database of the same name whose store takes out-of-line keys holds any value: the real store
  // opens it as it is, and the pointer and index rows the real saves left in localStorage still point at it.
  async function plantNonObject(key) {
    indexedDB = new IDBFactory();
    await new Promise((resolve, reject) => {
      const open = indexedDB.open('pdf-toolkit-workspace', 1);
      open.onupgradeneeded = () => { open.result.createObjectStore('workspace'); };
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('workspace', 'readwrite');
        tx.objectStore('workspace').put('corrupt', key);
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); reject(tx.error); };
      };
      open.onerror = () => reject(open.error);
    });
  }

  it('takeHandoff deletes the key and returns null', async () => {
    await saveHandoff('sign', { fileName: 'a.pdf', fileBytes: bytesOf('%PDF-1.4 a') });
    await plantNonObject('handoff:sign');
    expect(await takeHandoff('sign')).toBeNull();
    expect(await getRawRecord('handoff:sign')).toBeUndefined();
  });

  it('loadDraft deletes the entry, drops the index row and the pointer, and returns null', async () => {
    await saveDraft('sign', { fileName: 'a.pdf', fileBytes: bytesOf('%PDF-1.4 a'), elements: [] });
    const id = readCurrentEntryId('sign');
    await plantNonObject(`recent:${id}`);
    expect(await loadDraft('sign')).toBeNull();
    expect(await getRawRecord(`recent:${id}`)).toBeUndefined();
    expect(readRecentFiles()).toEqual([]);
    expect(readCurrentEntryId('sign')).toBeNull();
  });

  it('loadRecentFile deletes the entry and its index row and returns null', async () => {
    await saveDraft('sign', { fileName: 'a.pdf', fileBytes: bytesOf('%PDF-1.4 a'), elements: [] });
    const id = readCurrentEntryId('sign');
    await plantNonObject(`recent:${id}`);
    expect(await loadRecentFile(id)).toBeNull();
    expect(await getRawRecord(`recent:${id}`)).toBeUndefined();
    expect(readRecentFiles()).toEqual([]);
  });

  it('the legacy migration deletes the record and clears its localStorage hint', async () => {
    localStorage.setItem('pdf-toolkit:workspace:has-draft:sign', '1');
    await plantNonObject('sign');
    const store = await import('./draftStore.ts');
    await store.loadDraft('sign');
    expect(await getRawRecord('sign')).toBeUndefined();
    expect(localStorage.getItem('pdf-toolkit:workspace:has-draft:sign')).toBeNull();
  });
});

// PDK-161: a put() the browser refuses inside a read's success callback (in production, "out of memory") has to
// end as that function's own failure, wrapped with what was being stored (PDK-162), with the whole transaction rolled back.
describe('a write refused inside a read callback (PDK-161)', () => {
  let report;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    indexedDB = new IDBFactory();
    report = vi.spyOn(errorReport, 'reportError');
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the failure is logged; the log is only noise here.
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => { vi.restoreAllMocks(); });

  const refused = expect.objectContaining({ name: expect.stringMatching(/^DraftStore(Write|Remove)(NotCloneable|OutOfMemory)$/), cause: expect.objectContaining({ name: 'DataCloneError' }) });
  // A function is refused by structured clone, so put() throws a real DataCloneError.
  const unclonable = () => {};

  function refuseEveryPut() {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: no real value can make a put of an already stored record throw.
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      // Not a DOMException: jsdom's is no `Error`, unlike any browser's.
      throw Object.assign(new Error('Data cannot be cloned, out of memory.'), { name: 'DataCloneError' });
    });
  }

  it('saveDraft returns false and reports the DataCloneError once, as save_draft', async () => {
    expect(await saveDraft('sign', { fileBytes: bytesOf('%PDF-1.4 a'), elements: [unclonable] })).toBe(false);
    expect(report.mock.calls).toEqual([['drafts', refused, 'save_draft']]);
  });

  it('saveDraft that fails keeps the entry it was about to supersede', async () => {
    const before = bytesOf('%PDF-1.4 before');
    await saveDraft('sign', { fileBytes: before, fileName: 'a.pdf' });
    const supersedes = await sourceIdForBytes(before);
    const saved = await saveDraft('sign', { fileBytes: bytesOf('%PDF-1.4 after'), elements: [unclonable] }, { supersedes });
    expect(saved).toBe(false);
    expect(report.mock.calls).toEqual([['drafts', refused, 'save_draft']]);
    expect(await getRawRecord(`recent:${supersedes}`)).toBeDefined();
  });

  it('cacheRecentFile returns false and reports the DataCloneError once, as cache_recent_file', async () => {
    expect(await cacheRecentFile('sign', { fileBytes: bytesOf('%PDF-1.4 b'), fileName: unclonable })).toBe(false);
    expect(report.mock.calls).toEqual([['drafts', refused, 'cache_recent_file']]);
  });

  it('a throw before the work returns a promise also takes back the delete queued first', async () => {
    await saveDraft('sign', { fileBytes: bytesOf('%PDF-1.4 d') });
    const key = `recent:${await sourceIdForBytes(bytesOf('%PDF-1.4 d'))}`;
    await expect(withStore('readwrite', (store) => {
      store.delete(key);
      throw new Error('refused');
    })).rejects.toMatchObject({ cause: { message: 'refused' } });
    expect(await getRawRecord(key)).toBeDefined();
  });

  it('deleteDraft returns false and reports the DataCloneError once, as delete_draft', async () => {
    await saveDraft('sign', { fileBytes: bytesOf('%PDF-1.4 c') });
    refuseEveryPut();
    expect(await deleteDraft('sign')).toBe(false);
    expect(report.mock.calls).toEqual([['drafts', refused, 'delete_draft']]);
  });

  it('a legacy record that cannot be rewritten is kept, and reported once', async () => {
    await putRawRecord({ tool: 'sign', fileBytes: bytesOf('%PDF-1.4 legacy'), fileName: 'old.pdf', savedAt: Date.now() });
    refuseEveryPut();
    vi.resetModules();
    const fresh = await import('./draftStore.ts');
    const freshReport = vi.spyOn(await import('../telemetry/errorReport.ts'), 'reportError');
    await fresh.loadDraft('sign');
    expect(freshReport.mock.calls).toEqual([['drafts', refused, 'write_legacy_draft']]);
    vi.restoreAllMocks();
    expect(await getRawRecord('sign')).toBeDefined();
  });
});

// PDK-243: saved work lost without a choice of the person's is named.
describe('saved work that is lost without telling anyone', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    indexedDB = new IDBFactory();
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it('names an entry that recents still lists and the store no longer holds', async () => {
    await saveDraft('sign', { fileBytes: bytesOf('%PDF-1.4 gone'), fileName: 'a.pdf' });
    await withStore('readwrite', (store) => { store.clear(); });
    const report = vi.spyOn(errorReport, 'reportError');
    expect(await loadDraft('sign')).toBeNull();
    expect(report.mock.calls).toEqual([['drafts', expect.objectContaining({ name: 'SavedDraftGone' }), 'load_draft']]);
  });

  it('names bytes that cannot be hashed, which drops the save', async () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a real device runs out of memory, never on demand.
    vi.spyOn(crypto.subtle, 'digest').mockRejectedValue(new RangeError('Array buffer allocation failed'));
    const report = vi.spyOn(errorReport, 'reportError');
    expect(await saveDraft('sign', { fileBytes: bytesOf('%PDF-1.4 unhashable') })).toBe(false);
    expect(report.mock.calls).toEqual([['drafts', expect.objectContaining({ name: 'DraftHashOutOfMemory' }), 'hash_draft_source']]);
  });
});
