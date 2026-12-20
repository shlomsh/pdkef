// @vitest-environment jsdom
// PDK-167: the PDF is stored once (`recent:<id>`); each save writes only a small `work:<id>` record.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { reqToPromise, withStore } from './draftIdb.ts';
import {
  MAX_AGE_MS, MAX_RECENT_FILES, cacheRecentFile, deleteDraft, loadDraft, loadRecentFile, removeRecentEntry, saveDraft,
  setCurrentEntry, sourceIdForBytes, sourceIdForFiles,
} from './draftStore.ts';
import { upsertIndexEntry } from './draftRecentIndex.ts';
import { noteFileLost } from './draftWork.ts';
import type { ToolWork } from './draftRecords.ts';

const bytes = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer;
const PDF = bytes('%PDF-1.4 the document');
const doc = { fileName: 'form.pdf', fileType: 'application/pdf', fileBytes: PDF };
const marks = (...ids: string[]) => ids.map((id) => ({ id }));
const raw = (key: string) => withStore('readonly', (store) => reqToPromise<any>(store.get(key)));
const keys = () => withStore('readonly', (store) => reqToPromise(store.getAllKeys()));
const work = (elements: unknown[], updatedAt: number, revision = 1): ToolWork => ({ elements, updatedAt, revision, writerId: 'old-tab' });

/** The one record the app wrote for a file before PDK-167: the PDF with every tool's work inside it. */
async function putOldEntry(entryWork: Record<string, ToolWork>, savedAt = Date.now()) {
  const id = (await sourceIdForBytes(PDF)) as string;
  await withStore('readwrite', (store) => { store.put({ tool: `recent:${id}`, id, ...doc, savedAt, work: entryWork }); });
  upsertIndexEntry({ id, tool: 'sign', fileName: doc.fileName, savedAt, hasWork: Object.keys(entryWork) });
  setCurrentEntry('sign', id);
  setCurrentEntry('redact', id);
  return id;
}

/** Every key read or written while `run` runs. */
async function traffic(run: () => Promise<unknown>) {
  const put = vi.spyOn(IDBObjectStore.prototype, 'put');
  const get = vi.spyOn(IDBObjectStore.prototype, 'get');
  const cursor = vi.spyOn(IDBObjectStore.prototype, 'openCursor');
  await run();
  const seen = { put: put.mock.calls.map(([value]) => value.tool), get: get.mock.calls.map(([key]) => key), cursors: cursor.mock.calls.length };
  vi.restoreAllMocks();
  return seen;
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  indexedDB = new IDBFactory();
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('a save stores the work, not the PDF again', () => {
  it('reads and writes only the work record once the file is stored', async () => {
    await cacheRecentFile('redact', doc);
    const id = await sourceIdForBytes(PDF);
    const seen = await traffic(() => saveDraft('redact', { ...doc, elements: marks('a') }));
    expect(seen.put).toEqual([`work:${id}`]);
    expect(new Set(seen.get)).toEqual(new Set([`work:${id}`]));
    expect(seen.cursors).toBe(0);
    expect((await loadDraft('redact'))?.elements).toEqual(marks('a'));
  });

  it('opening the same file again does not write it again', async () => {
    await cacheRecentFile('sign', doc);
    const id = await sourceIdForBytes(PDF);
    expect((await traffic(() => cacheRecentFile('sign', { ...doc, preview: 'data:,x' }))).put).toEqual([`work:${id}`]);
  });

  it('stores the file with the first save when opening it did not', async () => {
    expect(await saveDraft('redact', { ...doc, elements: marks('a') })).toBe(true);
    expect(new Uint8Array((await loadDraft('redact'))?.fileBytes as ArrayBuffer)).toEqual(new Uint8Array(PDF));
  });

  it('a set of files keeps the names it was last saved with', async () => {
    const set = (name: string) => [
      { fileName: name, fileType: 'application/pdf', fileBytes: PDF },
      { fileName: 'second.pdf', fileType: 'application/pdf', fileBytes: bytes('%PDF two') },
    ];
    await saveDraft('merge', { files: set('old.pdf'), fileName: 'merged', plan: [] });
    await saveDraft('merge', { files: set('new.pdf'), fileName: 'merged', plan: [] });
    const { files } = (await loadDraft('merge')) as { files: { fileName: string; fileBytes: ArrayBuffer }[] };
    expect(files.map((file) => file.fileName)).toEqual(['new.pdf', 'second.pdf']);
    expect(files.map((file) => new TextDecoder().decode(file.fileBytes))).toEqual(['%PDF-1.4 the document', '%PDF two']);
  });
});

describe('work saved by the version before', () => {
  it('opens as it was', async () => {
    const id = await putOldEntry({ sign: work(marks('s'), 5) });
    expect((await loadDraft('sign'))?.elements).toEqual(marks('s'));
    await cacheRecentFile('sign', doc);
    expect((await loadRecentFile(id))?.work?.sign.elements).toEqual(marks('s'));
  });

  it('keeps counting its revisions, and keeps the other tool\'s work', async () => {
    await putOldEntry({ sign: work(marks('s'), 5, 7), redact: work(marks('r'), 5) });
    await saveDraft('sign', { ...doc, elements: marks('s', 's2') });
    expect(await loadDraft('sign')).toMatchObject({ elements: marks('s', 's2'), revision: 8 });
    expect((await loadDraft('redact'))?.elements).toEqual(marks('r'));
  });

  it('is not rewritten with the PDF by a save', async () => {
    const id = await putOldEntry({ sign: work(marks('s'), 5) });
    expect((await traffic(() => saveDraft('sign', { ...doc, elements: marks('s2') }))).put).toEqual([`work:${id}`]);
  });

  it('stays cleared once it is cleared', async () => {
    const id = await putOldEntry({ sign: work(marks('s'), 5), redact: work(marks('r'), 5) });
    await deleteDraft('sign');
    expect(Object.keys((await loadRecentFile(id))?.work ?? {})).toEqual(['redact']);
    setCurrentEntry('sign', id);
    expect((await loadDraft('sign'))?.elements).toBeUndefined();
  });
});

describe('a tab still on the version before', () => {
  it('its later save wins over ours, and a later save of ours wins again', async () => {
    await putOldEntry({});
    await saveDraft('sign', { ...doc, elements: marks('ours') });
    await putOldEntry({ sign: work(marks('theirs'), Date.now() + 50) });
    expect((await loadDraft('sign'))?.elements).toEqual(marks('theirs'));
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 100 });
    await saveDraft('sign', { ...doc, elements: marks('ours again') });
    expect((await loadDraft('sign'))?.elements).toEqual(marks('ours again'));
  });

  it('its save in one tool leaves our work in another', async () => {
    await putOldEntry({});
    await saveDraft('sign', { ...doc, elements: marks('ours') });
    await putOldEntry({ redact: work(marks('theirs'), Date.now() + 50) });
    expect((await loadDraft('sign'))?.elements).toEqual(marks('ours'));
    expect((await loadDraft('redact'))?.elements).toEqual(marks('theirs'));
  });

  it('work it saved can be cleared by us', async () => {
    const id = await putOldEntry({});
    await saveDraft('sign', { ...doc, elements: marks('ours') });
    await putOldEntry({ redact: work(marks('theirs'), Date.now()) });
    await deleteDraft('redact');
    expect(Object.keys((await loadRecentFile(id))?.work ?? {})).toEqual(['sign']);
  });

  it('a file it removed does not bring our old work back when it is opened again', async () => {
    await saveDraft('sign', { ...doc, elements: marks('ours') });
    const id = await sourceIdForBytes(PDF);
    await withStore('readwrite', (store) => { store.delete(`recent:${id}`); });
    await cacheRecentFile('sign', doc);
    expect((await loadDraft('sign'))?.elements).toBeUndefined();
  });
});

it.each([['empty', new ArrayBuffer(0)], ['missing', undefined]])('a stored PDF that turns out %s is stored again when the file is opened, with its work', async (_, fileBytes) => {
  await saveDraft('sign', { ...doc, elements: marks('a') });
  const id = (await sourceIdForBytes(PDF)) as string;
  const stored = await raw(`recent:${id}`);
  await withStore('readwrite', (store) => { store.put({ ...stored, fileBytes }); });
  expect(await loadDraft('sign')).toBeNull();
  await cacheRecentFile('sign', doc);
  const back = await loadDraft('sign');
  expect((back?.fileBytes as ArrayBuffer).byteLength).toBe(PDF.byteLength);
  expect(back?.elements).toEqual(marks('a'));
  expect((await traffic(() => saveDraft('sign', { ...doc, elements: marks('b') }))).put).toEqual([`work:${id}`]);
});

it('tapping a recent file whose stored PDF turns out empty keeps its work for when the file is opened again', async () => {
  await saveDraft('sign', { ...doc, elements: marks('a') });
  const id = (await sourceIdForBytes(PDF)) as string;
  const stored = await raw(`recent:${id}`);
  await withStore('readwrite', (store) => { store.put({ ...stored, fileBytes: new ArrayBuffer(0) }); });
  expect(await loadRecentFile(id)).toBeNull();
  await cacheRecentFile('sign', doc);
  expect((await loadDraft('sign'))?.elements).toEqual(marks('a'));
});

it('a recent file whose stored PDF turns out empty, with no work on it, is dropped', async () => {
  await cacheRecentFile('sign', doc);
  const id = (await sourceIdForBytes(PDF)) as string;
  const stored = await raw(`recent:${id}`);
  await withStore('readwrite', (store) => { store.put({ ...stored, fileBytes: new ArrayBuffer(0) }); });
  expect(await loadRecentFile(id)).toBeNull();
  expect(await keys()).toEqual([]);
});

it('a PDF stored again before the damage is noted is not marked as lost', async () => {
  await saveDraft('sign', { ...doc, elements: marks('a') });
  const id = (await sourceIdForBytes(PDF)) as string;
  await withStore('readwrite', (store) => noteFileLost(store, id));
  expect((await raw(`work:${id}`)).fileLost).toBeUndefined();
});

it('a device clock set back never brings older work back', async () => {
  const now = Date.now();
  await putOldEntry({ sign: work(marks('old'), now) });
  vi.useFakeTimers({ toFake: ['Date'], now: now - 60 * 60 * 1000 });
  await saveDraft('sign', { ...doc, elements: marks('new') });
  expect((await loadDraft('sign'))?.elements).toEqual(marks('new'));
});

it('a file someone keeps working on does not expire', async () => {
  const start = 1_700_000_000_000;
  vi.useFakeTimers({ toFake: ['Date'], now: start });
  await saveDraft('sign', { ...doc, elements: marks('a') });
  vi.setSystemTime(start + MAX_AGE_MS - 1000);
  await saveDraft('sign', { ...doc, elements: marks('b') });
  vi.setSystemTime(start + MAX_AGE_MS + 1000);
  expect((await loadDraft('sign'))?.elements).toEqual(marks('b'));
  expect(await loadRecentFile(await sourceIdForBytes(PDF))).not.toBeNull();
});

describe('a file that goes takes its work record with it', () => {
  it('when a person removes it', async () => {
    await saveDraft('sign', { ...doc, elements: marks('a') });
    await removeRecentEntry((await sourceIdForBytes(PDF)) as string);
    expect(await keys()).toEqual([]);
  });

  it('when newer files push it out', async () => {
    await saveDraft('sign', { ...doc, elements: marks('a') });
    for (let i = 0; i < MAX_RECENT_FILES; i += 1) await cacheRecentFile('sign', { ...doc, fileBytes: bytes(`%PDF ${i}`) });
    const gone = await sourceIdForBytes(PDF);
    expect(await keys()).toHaveLength(MAX_RECENT_FILES * 2);
    expect(await keys()).not.toContain(`work:${gone}`);
  });

  it('when it expires', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: 1_700_000_000_000 });
    await saveDraft('sign', { ...doc, elements: marks('a') });
    vi.setSystemTime(1_700_000_000_000 + MAX_AGE_MS + 1);
    expect(await loadDraft('sign')).toBeNull();
    expect(await keys()).toEqual([]);
  });

  it('when a newer scan replaces it', async () => {
    const one = [{ fileName: 'a.jpg', fileBytes: bytes('a') }];
    await saveDraft('scan-to-pdf', { files: one, pages: [] });
    const supersedes = await sourceIdForFiles(one);
    await saveDraft('scan-to-pdf', { files: [...one, { fileName: 'b.jpg', fileBytes: bytes('b') }], pages: [] }, { supersedes });
    expect(await keys()).toHaveLength(2);
    expect(await raw(`work:${supersedes}`)).toBeUndefined();
  });
});
