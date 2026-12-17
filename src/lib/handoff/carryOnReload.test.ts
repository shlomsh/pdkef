// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { flushBeforeUpdateReload, setReloadPending } from '../appUpdate/updateHolds.ts';
import { commitHandoff, peekHandoff, readRecentFiles } from '../drafts/draftStore.ts';
import { carryOnReload, unparking } from './carryOnReload.ts';

const pdf = (name: string, text = '%PDF-1.7 x') => new File([text], name, { type: 'application/pdf' });

beforeEach(() => {
  setReloadPending(false);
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

  // The reload's flush runs after the failure settles (chunkReload.ts, SETTLE_MS); by then the tool has gone back
  // to its empty state and let go of the file, or dropped the failed one from its list.
  it('while a reload is pending, letting go or carrying another waits, and the flush writes the file of the failure', async () => {
    const release = carryOnReload('compress', pdf('picked.pdf'));
    setReloadPending(true);
    release();
    carryOnReload('compress', pdf('other.pdf'));
    await flushBeforeUpdateReload();
    expect(await peekHandoff('compress')).toMatchObject({ fileName: 'picked.pdf', unopened: true });
  });

  it('a reload called off applies what the tool asked for while it waited', async () => {
    const releaseFirst = carryOnReload('compress', pdf('picked.pdf'));
    setReloadPending(true);
    releaseFirst();
    setReloadPending(false);
    await flushBeforeUpdateReload();
    expect(await peekHandoff('compress')).toBeNull();
    setReloadPending(true);
    const releaseNext = carryOnReload('compress', pdf('next.pdf'));
    setReloadPending(false);
    await flushBeforeUpdateReload();
    expect(await peekHandoff('compress')).toMatchObject({ fileName: 'next.pdf' });
    releaseNext();
  });

  it('a first carry while a reload is pending applies at once (an effect that ran late still carries its file)', async () => {
    setReloadPending(true);
    carryOnReload('split', pdf('late.pdf'))();
    await flushBeforeUpdateReload();
    expect(await peekHandoff('split')).toMatchObject({ fileName: 'late.pdf', unopened: true });
  });

  it('carrying null lets go, and waits like a release while a reload is pending', async () => {
    carryOnReload('unlock', pdf('deed.pdf'));
    setReloadPending(true);
    carryOnReload('unlock', null);
    await flushBeforeUpdateReload();
    expect(await peekHandoff('unlock')).toMatchObject({ fileName: 'deed.pdf' });
    setReloadPending(false);
    await commitHandoff('unlock');
    await flushBeforeUpdateReload();
    expect(await peekHandoff('unlock')).toBeNull();
  });

  it('a reload called off after the flush takes the parked file back out, marker and all', async () => {
    const release = carryOnReload('redact', pdf('contract.pdf'));
    setReloadPending(true);
    await flushBeforeUpdateReload();
    expect(await peekHandoff('redact')).not.toBeNull();
    setReloadPending(false);
    await unparking();
    expect(await peekHandoff('redact')).toBeNull();
    expect(sessionStorage.getItem('pdkef:handoff-pending:redact')).toBeNull();
    release();
  });
});
