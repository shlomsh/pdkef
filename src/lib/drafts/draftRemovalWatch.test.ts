import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { MERGE_DRAFT_MAX_BYTES, cacheRecentFile, loadDraft, readCurrentEntryId, readRecentFiles, saveDraft, sourceIdForBytes } from './draftStore.ts';
import { ENTRIES_REMOVED_KEY, forgetTabEntry } from './draftRemovalWatch.ts';
import { removeOpenFile, removeRecentEntry } from './draftRemoval.ts';
import { reqToPromise, withStore } from './draftIdb.ts';
import { holdDraftStore } from './heldStore.test-helper.ts';
import { drainPromises } from '../../test/support/drainPromises.ts';

const bytesOf = (value: string) => new TextEncoder().encode(value).buffer;
const record = (name: string) => ({ fileName: `${name}.pdf`, fileType: 'application/pdf', fileBytes: bytesOf(`%PDF-1.4 ${name}`), elements: [] });

// What a peer tab's announcement looks like from here. A storage event never fires in the writer's own tab.
const peerRemoved = (removed: string[]) => window.dispatchEvent(new StorageEvent('storage', {
  key: ENTRIES_REMOVED_KEY, newValue: JSON.stringify({ removed }),
}));
// The tab asks the store before it reloads: once on a removal, twice on a pageshow. A read of ours queues behind each,
// so once ours answers the handler's has too; draining then carries its result (reload or not) to the assertions.
const afterStoreAnswers = async () => {
  for (let trip = 0; trip < 2; trip += 1) {
    await withStore('readonly', (store) => reqToPromise(store.getKey('nothing')));
    await drainPromises();
  }
};

describe('an open tab whose file was removed', () => {
  const reload = vi.fn();

  beforeEach(() => {
    localStorage.clear();
    indexedDB = new IDBFactory();
    reload.mockClear();
    forgetTabEntry();
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom cannot reload a page
    vi.stubGlobal('location', { ...window.location, reload });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('reloads when a peer removes the entry it saved, and refuses to write it back', async () => {
    await saveDraft('sign', record('gone'));
    const id = await sourceIdForBytes(record('gone').fileBytes);
    peerRemoved([id!]);
    await afterStoreAnswers();
    expect(reload).toHaveBeenCalledTimes(1);
    // The pagehide flush of the reload itself.
    expect(await saveDraft('sign', record('gone'))).toBe(false);
    expect(await cacheRecentFile('sign', record('gone'))).toBe(false);
  });

  it('reloads for the entry it restored', async () => {
    await saveDraft('redact', record('restored'));
    forgetTabEntry();
    await loadDraft('redact');
    peerRemoved([(await sourceIdForBytes(record('restored').fileBytes))!]);
    await afterStoreAnswers();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('leaves a tab on a different file alone, and that file keeps saving', async () => {
    await saveDraft('sign', record('other'));
    await saveDraft('sign', record('mine'));
    const other = await sourceIdForBytes(record('other').fileBytes);
    peerRemoved([other!]);
    await afterStoreAnswers();
    expect(reload).not.toHaveBeenCalled();
    expect(await saveDraft('sign', record('mine'))).toBe(true);
  });

  it('follows the tab to a newer file: the one it left no longer matters', async () => {
    await saveDraft('sign', record('left'));
    await cacheRecentFile('sign', record('now'));
    const left = await sourceIdForBytes(record('left').fileBytes);
    peerRemoved([left!]);
    await afterStoreAnswers();
    expect(reload).not.toHaveBeenCalled();
  });

  it('leaves a tab whose current work could not be stored: it is no longer on the old entry', async () => {
    await saveDraft('merge', record('old'));
    const old = await sourceIdForBytes(record('old').fileBytes);
    const tooBig = [{ fileName: 'huge.pdf', fileBytes: { byteLength: MERGE_DRAFT_MAX_BYTES + 1 } as ArrayBuffer }];
    expect(await saveDraft('merge', { files: tooBig, fileName: 'huge.pdf' })).toBe(false);
    peerRemoved([old!]);
    await afterStoreAnswers();
    expect(reload).not.toHaveBeenCalled();
  });

  it('knows its entry before the first write lands, so a failed write still counts', async () => {
    // A function in `elements` is refused by structured clone: put() throws a real DataCloneError, and the save fails with it.
    const logged = vi.spyOn(console, 'error');
    const unclonable = { ...record('unsaved'), elements: [() => {}] as unknown[] };
    expect(await saveDraft('sign', unclonable)).toBe(false);
    expect(logged).toHaveBeenCalledWith('draftStore.saveDraft failed:', expect.objectContaining({ cause: expect.objectContaining({ name: 'DataCloneError' }) }));
    logged.mockRestore();
    const id = await sourceIdForBytes(record('unsaved').fileBytes);
    peerRemoved([id!]);
    await afterStoreAnswers();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('ignores a corrupt message and a page with no entry', async () => {
    window.dispatchEvent(new StorageEvent('storage', { key: ENTRIES_REMOVED_KEY, newValue: '{not json' }));
    peerRemoved(['sha256:anything']);
    await afterStoreAnswers();
    expect(reload).not.toHaveBeenCalled();
  });

  it('checks the store when the back/forward cache restores it, since it heard nothing while frozen', async () => {
    await saveDraft('sign', record('gone'));
    const [entry] = readRecentFiles();
    await removeRecentEntry(entry.id);
    expect(reload).not.toHaveBeenCalled();
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    await afterStoreAnswers();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(await saveDraft('sign', record('gone'))).toBe(false);
  });

  it('stays put on a back/forward restore when the entry is still there', async () => {
    await saveDraft('sign', record('kept'));
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    await afterStoreAnswers();
    expect(reload).not.toHaveBeenCalled();
  });

  // The order two tabs' writes reach the store in is the browser's; each is forced here, and checked before the news arrives.
  describe.each([
    ['saveDraft', saveDraft],
    ['cacheRecentFile', cacheRecentFile],
  ])('a %s that crosses the removal', (_name, write) => {
    const all = () => withStore('readonly', (store) => reqToPromise(store.getAll()));
    const crossing = async (first: 'save' | 'removal') => {
      const mine = record('crossed');
      await saveDraft('sign', mine);
      const id = (await sourceIdForBytes(mine.fileBytes))!;
      const before = await all();
      const hold = await holdDraftStore();
      const steps = { save: () => write('sign', mine), removal: () => removeRecentEntry(id) };
      const one = steps[first]();
      await drainPromises();
      const two = steps[first === 'save' ? 'removal' : 'save']();
      await drainPromises();
      return { id, mine, before, hold, saved: first === 'save' ? one : two, both: Promise.all([one, two]) };
    };
    const expectGone = async () => {
      await afterStoreAnswers();
      expect(await all()).toEqual([]);
      expect(readRecentFiles()).toEqual([]);
      expect(readCurrentEntryId('sign')).toBeNull();
      expect(reload).toHaveBeenCalledTimes(1);
    };
    // Another tab opens the removed file again and Redact works on it: the file is stored only when it is missing.
    const reopenElsewhere = (before: any[]) => withStore('readwrite', async (store) => {
      const [file, work] = ['recent:', 'work:'].map((kind) => before.find((each) => each.tool.startsWith(kind)));
      const savedAt = work.savedAt + 5000;
      if (await reqToPromise(store.getKey(file.tool)) === undefined) store.put({ ...file, savedAt });
      store.put({ ...work, savedAt, work: { redact: { elements: ['theirs'], revision: 1 } } });
    });
    const expectTheirs = async (id: string) => {
      await afterStoreAnswers();
      expect((await all()).map((each) => each.tool).sort()).toEqual([`recent:${id}`, `work:${id}`]);
      expect((await all()).find((each) => each.tool === `work:${id}`).work.redact.elements).toEqual(['theirs']);
      expect(reload).toHaveBeenCalledTimes(1);
    };

    it('stays removed when the save lands first', async () => {
      const { id, hold, both } = await crossing('save');
      await hold.release();
      await both;
      expect(await all()).toEqual([]);
      peerRemoved([id]);
      await expectGone();
    });

    it('stays removed when the save lands after it, before this tab has heard', async () => {
      const { id, hold, both } = await crossing('removal');
      await hold.release();
      await both;
      expect(await all()).toHaveLength(2); // the save did write it back
      peerRemoved([id]);
      await expectGone();
    });

    it('stays removed when this tab saved more than once before it heard', async () => {
      const { id, mine, hold, both } = await crossing('removal');
      await hold.release();
      await both;
      await write('sign', mine);
      peerRemoved([id]);
      await expectGone();
    });

    it('is not written at all when this tab hears first', async () => {
      const { id, hold, saved, both } = await crossing('removal');
      peerRemoved([id]);
      await hold.release();
      await both;
      expect(await saved).toBe(false);
      await expectGone();
    });

    it('leaves no trace when this tab hears while the save is being written', async () => {
      const { id, hold, both } = await crossing('removal');
      const put = IDBObjectStore.prototype.put;
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: news inside a transaction has no other hook; the real put runs
      const writing = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(function (this: IDBObjectStore, ...args) {
        peerRemoved([id]);
        return put.apply(this, args);
      });
      await hold.release();
      await both;
      expect(writing).toHaveBeenCalled();
      writing.mockRestore();
      await expectGone();
    });

    it('leaves the file alone when it was opened again after the save', async () => {
      const { id, before, hold, both } = await crossing('removal');
      await hold.release();
      await both;
      await reopenElsewhere(before);
      peerRemoved([id]);
      await expectTheirs(id);
    });

    it.each(['save', 'removal'] as const)('leaves the file alone when it was opened again and this tab saved onto it before it heard (%s first)', async (first) => {
      const { id, mine, before, hold, both } = await crossing(first);
      await hold.release();
      await both;
      await reopenElsewhere(before);
      await write('sign', mine);
      peerRemoved([id]);
      await expectTheirs(id);
    });

    // A tab from before PDK-167 keeps its work, and the time of it, inside the file record.
    it.each([false, true])('leaves work that a tab on the version before saved since (this tab saved again: %s)', async (again) => {
      const { id, mine, hold, both } = await crossing('removal');
      await hold.release();
      await both;
      await withStore('readwrite', async (store) => {
        const file = await reqToPromise(store.get(`recent:${id}`));
        store.put({ ...file, savedAt: file.savedAt + 5000, work: { redact: { elements: ['theirs'], revision: 1, updatedAt: file.savedAt + 5000 } } });
      });
      if (again) await write('sign', mine);
      peerRemoved([id]);
      await afterStoreAnswers();
      expect((await all()).find((each) => each.tool === `recent:${id}`)?.work.redact.elements).toEqual(['theirs']);
      expect(readRecentFiles()).toHaveLength(1);
    });
  });

  it('reloads even when the store never answers', async () => {
    await saveDraft('sign', record('stuck'));
    const id = (await sourceIdForBytes(record('stuck').fileBytes))!;
    await holdDraftStore();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      peerRemoved([id]);
      await vi.advanceTimersByTimeAsync(5000);
      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('clearing the file this tab has open', () => {
  beforeEach(() => {
    localStorage.clear();
    indexedDB = new IDBFactory();
    forgetTabEntry();
  });

  it('takes it out with the work of every tool, and the reload cannot write it back', async () => {
    await saveDraft('sign', record('mine'));
    await saveDraft('redact', record('mine'));
    await saveDraft('redact', record('other'));
    expect(await removeOpenFile(record('mine').fileBytes)).toBe(true);
    expect(readRecentFiles().map((entry) => entry.fileName)).toEqual(['other.pdf']);
    expect(await saveDraft('redact', record('mine'))).toBe(false);
  });

  it('keeps saving it when the store could not remove it', async () => {
    await saveDraft('redact', record('stuck'));
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: fake-indexeddb cannot fail a delete
    const broken = vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementation(() => { throw new Error('no'); });
    expect(await removeOpenFile(record('stuck').fileBytes)).toBe(false);
    broken.mockRestore();
    expect(await saveDraft('redact', record('stuck'))).toBe(true);
  });
});
