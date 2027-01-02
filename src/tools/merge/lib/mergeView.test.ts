import { describe, expect, it } from 'vitest';
import { englishMergeMessages } from '../messages';
import { englishShellMessages } from '#shell/shellMessages.ts';
import { MergeFileError } from './merge.js';
import { draftStatusLabelOf, failedFileOf, lockedStateOf, mergeSignatureOf, outputTitleOf, readyFilesOf, shortageLineOf, orderMenuOf } from './mergeView.ts';
import type { FileEntry } from './mergeModel.ts';
import type { LockedProbe } from '../state/mergeState.ts';

const entry = (id: number, error?: 'encrypted' | 'unreadable', name = `${id}.pdf`, extra: Partial<FileEntry> = {}): FileEntry => ({ id, file: new File([], name), pageCount: 1, error, ...extra } as unknown as FileEntry);

describe('failedFileOf', () => {
  it('reports nothing when no file failed', () => {
    expect(failedFileOf([entry(0), entry(1)], null)).toEqual({ failedEntry: null, failedReason: null });
  });
  it('prefers an inspected file error', () => {
    const entries = [entry(0), entry(1, 'encrypted')];
    expect(failedFileOf(entries, null)).toEqual({ failedEntry: entries[1], failedReason: 'encrypted' });
  });
  it('falls back to the merge error, by file index and reason', () => {
    const entries = [entry(0), entry(1)];
    const err = new MergeFileError('x', { fileIndex: 1, reason: 'encrypted' });
    expect(failedFileOf(entries, err)).toEqual({ failedEntry: entries[1], failedReason: 'encrypted' });
  });
  it('blames no file there was no memory left for (PDK-163)', () => {
    const starved = entry(0, 'unreadable', '0.pdf', { outOfMemory: true });
    const err = new MergeFileError('x', { fileIndex: 0, reason: 'unreadable', cause: new RangeError('Array buffer allocation failed') });
    expect(failedFileOf([starved, entry(1)], null).failedEntry).toBeNull();
    expect(failedFileOf([entry(0), entry(1)], err).failedEntry).toBeNull();
    const bad = entry(1, 'unreadable');
    expect(failedFileOf([starved, bad], null).failedEntry).toBe(bad);
  });
  it('ignores an error that is not a file error', () => {
    expect(failedFileOf([entry(0)], new Error('x')).failedEntry).toBeNull();
  });
});

describe('shortageLineOf (PDK-163)', () => {
  const sized = (id: number, bytes: number, extra?: Partial<FileEntry>) => entry(id, undefined, `${id}.pdf`, { file: new File([new Uint8Array(bytes)], `${id}.pdf`), ...extra });
  const noRoom = new RangeError('Array buffer allocation failed');

  it.each([
    ['the merge itself', noRoom],
    ['reading one of its files', new MergeFileError('x', { fileIndex: 1, reason: 'unreadable', cause: noRoom })],
  ])('adds up every file when memory ran out in %s', (_where, error) => {
    expect(shortageLineOf([sized(0, 1000), sized(1, 2000)], error, englishShellMessages)).toContain('Your files are 3.0 KB together');
  });
  it('knows a file there was no memory left to read when it was added', () => {
    expect(shortageLineOf([sized(0, 2000, { error: 'unreadable', outOfMemory: true })], null, englishShellMessages)).toContain('Your file is 2.0 KB');
  });
  it('leaves every other failure alone', () => {
    const entries = [entry(0), entry(1, 'unreadable')];
    expect(shortageLineOf(entries, null, englishShellMessages)).toBeNull();
    expect(shortageLineOf(entries, new Error('Invalid PDF structure.'), englishShellMessages)).toBeNull();
  });
});

describe('draftStatusLabelOf', () => {
  it('maps each save state to its label and idle to none', () => {
    const sm = englishShellMessages;
    expect(draftStatusLabelOf('saved', sm)).toBe(sm.draftSaved);
    expect(draftStatusLabelOf('pending', sm)).toBe(sm.draftSaving);
    expect(draftStatusLabelOf('error', sm)).toBe(sm.draftNotSaved);
    expect(draftStatusLabelOf('conflict', sm)).toBe(sm.draftConflict);
    expect(draftStatusLabelOf('newer', sm)).toBe(sm.draftNewer);
    expect(draftStatusLabelOf('idle', sm)).toBeNull();
  });
});

describe('orderMenuOf', () => {
  const t = englishMergeMessages;
  const MODES = ['added', 'reversed', 'nameAsc', 'nameDesc', 'dateAsc', 'dateDesc'];

  it('shows the mode and the six sort modes while the order is the mode\'s own', () => {
    const menu = orderMenuOf([entry(0), entry(1)], 'nameAsc', { mixed: false, grouped: true }, t);
    expect(menu.value).toBe('nameAsc');
    expect(menu.options.map((o) => o.value)).toEqual(MODES);
    expect(menu.hint).toBeUndefined();
    expect(menu.placeholder).toBe('Custom order');
  });
  it('is a custom order offering to group once pages are mixed', () => {
    const menu = orderMenuOf([entry(0), entry(1)], 'added', { mixed: true, grouped: false }, t);
    expect(menu.value).toBe('');
    expect(menu.options[0]).toEqual({ value: 'group', label: 'Group pages by file', separated: true });
    expect(menu.options.slice(1).map((o) => o.value)).toEqual(MODES);
    expect(menu.hint).toBe('Pages are mixed across files');
  });
  it('does not call pages mixed while each file\'s pages stand together in another order than the list', () => {
    const menu = orderMenuOf([entry(0), entry(1)], 'added', { mixed: true, grouped: true }, t);
    expect(menu.value).toBe('');
    expect(menu.options[0].value).toBe('group');
    expect(menu.hint).toBeUndefined();
  });
  it('is a custom order with nothing to group once files were moved by hand', () => {
    const menu = orderMenuOf([entry(1), entry(0)], 'added', { mixed: false, grouped: true }, t);
    expect(menu.value).toBe('');
    expect(menu.options.map((o) => o.value)).toEqual(MODES);
    expect(menu.hint).toBeUndefined();
  });
  it('always shows Reversed as itself', () => {
    expect(orderMenuOf([entry(0), entry(1)], 'reversed', { mixed: false, grouped: true }, t).value).toBe('reversed');
    expect(orderMenuOf([entry(1), entry(0)], 'reversed', { mixed: false, grouped: true }, t).value).toBe('reversed');
  });
});

describe('mergeSignatureOf', () => {
  it('stays the same when only a thumbnail arrives, and changes with a page count or an error', () => {
    const plain = [entry(0), entry(1)];
    const withThumbnail = [entry(0, undefined, '0.pdf', { thumbnail: 'data:image/png;base64,' } as Partial<FileEntry>), entry(1)];
    expect(mergeSignatureOf(withThumbnail)).toBe(mergeSignatureOf(plain));
    expect(mergeSignatureOf([entry(0), entry(1, undefined, '1.pdf', { pageCount: 4 })])).not.toBe(mergeSignatureOf(plain));
    expect(mergeSignatureOf([entry(0), entry(1, 'unreadable')])).not.toBe(mergeSignatureOf(plain));
  });
});

describe('readyFilesOf', () => {
  it('returns the files in list order once two or more are readable, else null', () => {
    const ready = [entry(0), entry(1)];
    expect(readyFilesOf(ready)).toEqual(ready.map((e) => e.file));
    expect(readyFilesOf([entry(0)])).toBeNull();
    expect(readyFilesOf([entry(0), entry(1, undefined, '1.pdf', { pageCount: undefined })])).toBeNull();
    expect(readyFilesOf([entry(0), entry(1, 'encrypted')])).toBeNull();
  });
});

describe('outputTitleOf', () => {
  it('names the output after the first readable file, not a locked one that leads', () => {
    expect(outputTitleOf([entry(0, 'encrypted', 'locked.pdf'), entry(1, undefined, 'plain.pdf')], null)).toBe('merged_plain');
  });
  it('falls back to the first file when every file failed, and to nothing for no files', () => {
    expect(outputTitleOf([entry(0, 'encrypted', 'locked.pdf')], null)).toBe('merged_locked');
    expect(outputTitleOf([], null)).toBe('');
  });
  it('keeps a typed name over the automatic one', () => {
    expect(outputTitleOf([entry(0, undefined, 'a.pdf')], 'mine')).toBe('mine');
  });
  it('keeps the merged_ prefix untranslated ahead of a Hebrew first file', () => {
    expect(outputTitleOf([entry(0, undefined, 'אישור שנתי.pdf'), entry(1)], null)).toBe('merged_אישור שנתי');
  });
});

describe('lockedStateOf', () => {
  const locked = entry(0, 'encrypted', 'locked.pdf');
  const probe = (kind: LockedProbe['kind'], file: File = locked.file): LockedProbe => ({ file, kind, bytes: kind ? new ArrayBuffer(1) : null });
  it('shows neither the error nor the locked state while the probe has not answered', () => {
    const state = lockedStateOf([locked], null);
    expect(state).toMatchObject({ lockedFile: locked.file, probeSettled: false, needsUnlock: null, lockedView: true });
  });
  it('treats an answer for another file as unanswered', () => {
    expect(lockedStateOf([locked], probe('needs-password', new File([], 'other.pdf'))).probeSettled).toBe(false);
  });
  it('shows the locked state once the probe says password or owner restriction', () => {
    const state = lockedStateOf([locked], probe('owner-restricted'));
    expect(state.probeSettled).toBe(true);
    expect(state.needsUnlock).toMatchObject({ file: locked.file, kind: 'owner-restricted' });
    expect(state.lockedView).toBe(true);
  });
  it('leaves the inline error when the probe cannot say', () => {
    expect(lockedStateOf([locked], probe(null))).toMatchObject({ probeSettled: true, needsUnlock: null, lockedView: false });
  });
  it('is not locked among several files, or for an unreadable single file', () => {
    expect(lockedStateOf([locked, entry(1)], null)).toMatchObject({ lockedFile: null, probeSettled: true, lockedView: false });
    expect(lockedStateOf([entry(0, 'unreadable')], null).lockedFile).toBeNull();
  });
});
