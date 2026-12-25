import { beforeEach, describe, expect, it, vi } from 'vitest';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import * as errorReport from '../telemetry/errorReport.ts';
import {
  hasDraftHint, loadDraft, loadRecentFile, readCurrentEntryId, readRecentFiles,
  saveDraft, saveHandoff, takeHandoff,
} from './draftStore.ts';
import { toolsPointingAt } from './draftRecentIndex.ts';
import { removeRecentEntry } from './draftRemoval.ts';

const bytesOf = (value: string) => new TextEncoder().encode(value).buffer;
const signalOf = (tool: string) => {
  const raw = localStorage.getItem(`pdf-toolkit:workspace:draft-change:${tool}`);
  return raw ? JSON.parse(raw) : null;
};
const save = (tool: string, name: string, work: unknown[] = []) =>
  saveDraft(tool, { fileName: `${name}.pdf`, fileType: 'application/pdf', fileBytes: bytesOf(`%PDF-1.4 ${name}`), elements: work });

const upgradeWorkspaceDb = () => new Promise<void>((resolve, reject) => {
  const request = indexedDB.open('pdf-toolkit-workspace', 2);
  request.onupgradeneeded = () => {
    if (!request.result.objectStoreNames.contains('workspace')) request.result.createObjectStore('workspace', { keyPath: 'tool' });
  };
  request.onsuccess = () => { request.result.close(); resolve(); };
  request.onerror = () => reject(request.error);
});

describe('toolsPointingAt (pure)', () => {
  it('names each tool whose pointer is one of the ids, a stray id included', () => {
    expect(toolsPointingAt(new Set(['a', 'ghost']), [['sign', 'a'], ['merge', 'ghost'], ['split', 'b']])).toEqual(['sign', 'merge']);
  });

  it('is empty when nothing matches', () => {
    expect(toolsPointingAt(new Set(['x']), [['sign', 'a']])).toEqual([]);
  });
});

describe('removeRecentEntry (fake-indexeddb)', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    indexedDB = new IDBFactory();
  });

  it('removes one entry and leaves another entry, its work and its record intact', async () => {
    await save('sign', 'one', [{ id: 's1' }]);
    const oneId = readCurrentEntryId('sign') as string;
    await save('redact', 'two', [{ id: 'r1' }]);
    const twoId = readCurrentEntryId('redact') as string;

    expect(await removeRecentEntry(oneId)).toBe(true);

    expect(await loadRecentFile(oneId)).toBeNull();
    expect(readRecentFiles().map((e) => e.id)).toEqual([twoId]);
    expect(await loadRecentFile(twoId)).not.toBeNull();
    expect((await loadDraft('redact'))?.elements).toEqual([{ id: 'r1' }]);
    expect(readCurrentEntryId('redact')).toBe(twoId);
  });

  it('sends no per-tool signal, so a tab on another file sees no false conflict', async () => {
    await save('sign', 'keep');
    await save('sign', 'gone');
    const before = signalOf('sign');
    const gone = readRecentFiles().find((entry) => entry.fileName === 'gone.pdf')!;
    await removeRecentEntry(gone.id);
    expect(signalOf('sign')).toEqual(before);
  });

  it('leaves no trace of the removed id in storage, the announcement included', async () => {
    await save('sign', 'gone');
    const gone = readRecentFiles()[0];
    await removeRecentEntry(gone.id);
    expect(JSON.stringify({ ...localStorage })).not.toContain(gone.id);
  });

  it('leaves the tool with no draft and no hint', async () => {
    await save('sign', 'one', [{ id: 's1' }]);
    const id = readCurrentEntryId('sign') as string;
    await removeRecentEntry(id);
    expect(await loadDraft('sign')).toBeNull();
    expect(hasDraftHint('sign')).toBe(false);
  });

  it('takes a waiting hand-off with it: an abandoned one is a copy of a file that outlives its tile', async () => {
    await save('sign', 'keep');
    await save('sign', 'gone');
    const gone = readRecentFiles().find((entry) => entry.fileName === 'gone.pdf')!;
    await saveHandoff('sign', { fileName: 'gone.pdf', fileBytes: bytesOf('%PDF-1.4 gone') });
    await saveHandoff('merge', { files: [{ fileName: 'gone.pdf', fileBytes: bytesOf('%PDF-1.4 gone') }] });

    expect(await removeRecentEntry(gone.id)).toBe(true);

    // Before takeHandoff, which clears nothing here: the marker must already be gone, or the
    // next tool page holds its layout for a hand-off that no longer exists.
    expect(Object.keys(sessionStorage).filter((key) => key.startsWith('pdkef:handoff-pending:'))).toEqual([]);
    expect(await takeHandoff('sign')).toBeNull();
    expect(await takeHandoff('merge')).toBeNull();
    expect(readRecentFiles().map((entry) => entry.fileName)).toEqual(['keep.pdf']);
  });

  it('changes nothing when the store fails', async () => {
    await save('sign', 'one', [{ id: 's1' }]);
    const id = readCurrentEntryId('sign') as string;
    // The database moves to version 2 behind the product's back, so its open at version 1 fails for real.
    await upgradeWorkspaceDb();
    const report = vi.spyOn(errorReport, 'reportError');
    const quiet = vi.spyOn(console, 'error');

    expect(await removeRecentEntry(id)).toBe(false);

    expect(report).toHaveBeenCalledWith('drafts', expect.objectContaining({ name: 'RecentFileRemoveFailed' }), 'remove_recent_entry');
    // jsdom's DOMException is no Error, so the cause is not checked here.
    expect(quiet).toHaveBeenCalledWith('draftStore.remove_recent_entry failed:', expect.objectContaining({ name: 'VersionError' }));
    expect(readRecentFiles().map((e) => e.id)).toEqual([id]);
    expect(readCurrentEntryId('sign')).toBe(id);
    expect(signalOf('sign')?.kind).toBe('saved');
    report.mockRestore();
    quiet.mockRestore();
  });
});
