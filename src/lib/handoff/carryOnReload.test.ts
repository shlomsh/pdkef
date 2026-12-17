// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { flushBeforeUpdateReload } from '../appUpdate/updateHolds.ts';
import { peekHandoff, readRecentFiles } from '../drafts/draftStore.ts';
import { carryOnReload } from './carryOnReload.ts';

const pdf = (name: string, text = '%PDF-1.7 x') => new File([text], name, { type: 'application/pdf' });

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  localStorage.clear();
  sessionStorage.clear();
});

describe('carryOnReload (PDK-158)', () => {
  it('writes nothing until the page reloads', async () => {
    const release = carryOnReload('redact', pdf('contract.pdf'));
    expect(await peekHandoff('redact')).toBeNull();
    release();
  });

  it('the flush before a reload writes the file as an unopened hand-off, never a recent tile', async () => {
    const release = carryOnReload('redact', pdf('contract.pdf', '%PDF-1.7 abc'));
    await flushBeforeUpdateReload();
    const record = await peekHandoff('redact');
    expect(record).toMatchObject({ fileName: 'contract.pdf', fileType: 'application/pdf', unopened: true });
    expect(new TextDecoder().decode(record!.fileBytes)).toBe('%PDF-1.7 abc');
    expect(readRecentFiles()).toEqual([]);
    expect(sessionStorage.getItem('pdkef:handoff-pending:redact')).toBe('1');
    release();
  });

  it('a released file is not carried', async () => {
    carryOnReload('redact', pdf('contract.pdf'))();
    await flushBeforeUpdateReload();
    expect(await peekHandoff('redact')).toBeNull();
  });

  it('a newer file for the same tool replaces the older one, and the older release leaves it alone', async () => {
    const releaseOld = carryOnReload('redact', pdf('old.pdf'));
    const releaseNew = carryOnReload('redact', pdf('new.pdf'));
    releaseOld();
    await flushBeforeUpdateReload();
    expect(await peekHandoff('redact')).toMatchObject({ fileName: 'new.pdf' });
    releaseNew();
  });

  it('carries several files as one list, in order', async () => {
    const release = carryOnReload('merge', [pdf('a.pdf'), pdf('b.pdf')]);
    await flushBeforeUpdateReload();
    const record = await peekHandoff('merge');
    expect(record?.unopened).toBe(true);
    expect(record?.files?.map((f) => f.fileName)).toEqual(['a.pdf', 'b.pdf']);
    release();
  });

  it('an empty list carries nothing', async () => {
    const release = carryOnReload('merge', []);
    await flushBeforeUpdateReload();
    expect(await peekHandoff('merge')).toBeNull();
    release();
  });
});
