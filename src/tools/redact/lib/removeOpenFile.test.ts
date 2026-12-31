// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { readRecentFiles, saveDraft } from '#lib/drafts/draftStore.ts';
import { forgetTabEntry } from '#lib/drafts/draftRemovalWatch.ts';
import { removeOpenFile } from './removeOpenFile.ts';

const record = (name: string) => ({ fileName: `${name}.pdf`, fileType: 'application/pdf', fileBytes: new TextEncoder().encode(`%PDF-1.4 ${name}`).buffer, elements: [] });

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
