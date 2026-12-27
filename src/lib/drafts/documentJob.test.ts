// @vitest-environment jsdom
// PDK-281: one document is one job, however many tabs and visits it takes.
import { beforeEach, describe, expect, it } from 'vitest';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { finishJob, forgetCountedJobs, openJob } from './documentJob.ts';
import { cacheRecentFile, deleteDraft, loadDraft, removeRecentEntry, saveDraft, sourceIdForBytes } from './draftStore.ts';
import { forgetTabEntry } from './draftRemovalWatch.ts';

const doc = (text = 'the document') => ({ fileName: 'form.pdf', fileType: 'application/pdf', fileBytes: new TextEncoder().encode(`%PDF-1.4 ${text}`).buffer as ArrayBuffer });
const idOf = async (file: ReturnType<typeof doc>) => (await sourceIdForBytes(file.fileBytes)) as string;
const start = { source: 'pick', visit: 'new' } as const;
/** One page load opening the file, with bytes of its own as a fresh pick or a restore has. */
async function visit(file = doc(), how: Parameters<typeof openJob>[2] = start) {
  forgetCountedJobs();
  await cacheRecentFile('redact', file);
  return openJob('redact', await idOf(file), how);
}

beforeEach(() => {
  localStorage.clear();
  forgetTabEntry();
  indexedDB = new IDBFactory();
});

describe('a document over several visits', () => {
  it('is started once, and finished once on a later visit, with how it first came in', async () => {
    expect(await visit()).toMatchObject({ opens: 1, ...start });
    expect(await visit(doc(), { source: 'restore', visit: 'today' })).toMatchObject({ opens: 2, ...start });
    expect(await finishJob('redact', await idOf(doc()))).toMatchObject({ opens: 2, finished: true, ...start });
  });

  it('counts one opening per page load', async () => {
    await visit();
    expect(await openJob('redact', await idOf(doc()), start)).toBeNull();
  });

  it('is not finished again by a second download, now or on a later visit', async () => {
    await visit();
    const id = await idOf(doc());
    await finishJob('redact', id);
    expect(await finishJob('redact', id)).toBeNull();
    expect(await visit()).toBeNull();
    expect(await finishJob('redact', id)).toBeNull();
  });

  it('is finished once when two tabs save it at the same moment', async () => {
    await visit();
    const id = await idOf(doc());
    const both = await Promise.all([finishJob('redact', id), finishJob('redact', id)]);
    expect(both.filter(Boolean)).toHaveLength(1);
  });

  it('is the same job when the same file is picked again under another name', async () => {
    await visit();
    expect(await visit({ ...doc(), fileName: 'copy.pdf' })).toMatchObject({ opens: 2 });
    expect(await visit(doc('another document'))).toMatchObject({ opens: 1 });
  });

  it('stays through a save, and through its work being cleared', async () => {
    await visit();
    await saveDraft('redact', { ...doc(), elements: [{ id: 'a' }] });
    await deleteDraft('redact');
    expect(await visit()).toMatchObject({ opens: 2 });
  });

  it('leaves the saved work as it was', async () => {
    await visit();
    await saveDraft('redact', { ...doc(), elements: [{ id: 'a' }] });
    await finishJob('redact', await idOf(doc()));
    expect(await loadDraft('redact')).toMatchObject({ fileName: 'form.pdf', elements: [{ id: 'a' }] });
  });
});

describe('what cannot be counted', () => {
  it('a removed file is forgotten: it is a new document next time', async () => {
    await visit();
    const id = await idOf(doc());
    await removeRecentEntry(id);
    expect(await finishJob('redact', id)).toBeNull();
    expect(await visit()).toMatchObject({ opens: 1 });
  });

  it('a file that was never stored is neither started nor finished', async () => {
    const id = await idOf(doc());
    forgetCountedJobs();
    expect(await openJob('redact', id, start)).toBeNull();
    expect(await finishJob('redact', id)).toBeNull();
  });
});
