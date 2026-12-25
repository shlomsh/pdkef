import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The real draft store runs on fake-indexeddb; the spy only lets a test see which calls happened and await their results.
vi.mock('#lib/drafts/draftStore.ts', { spy: true });

import { clearCurrentEntry, deleteDraft, loadDraft, readCurrentEntryId, readRecentFiles, saveDraft, setCurrentEntry } from '#lib/drafts/draftStore.ts';
import { holdDraftStore } from '#lib/drafts/heldStore.test-helper.ts';
import { englishShellMessages as sm } from '#shell/shellMessages.ts';
import { drainPromises } from '../../../test/support/drainPromises.ts';
import { waitUntil } from '../../../test/support/waitUntil.ts';
import { useScanDraft } from './useScanDraft.ts';
import { newPage } from '../lib/scanPages.ts';
import type { ScanDraftRestore } from '../lib/scanDraft.ts';
import type { ScanPage, ScanWork } from '../state/scanWork.ts';

const photo = (name: string) => new File([`photo ${name}`], name, { type: 'image/jpeg' });
const page = (name: string) => newPage(photo(name), 'document');
// A scan the real store holds, as an earlier session left it: one photo, then the pointer and hint a reload finds.
const seedScan = async (schemaVersion = 1) => {
  const saved = await saveDraft('scan-to-pdf', {
    files: [{ fileName: 'r.jpg', fileType: 'image/jpeg', fileBytes: new TextEncoder().encode('seeded photo').buffer }],
    fileName: 'r.jpg',
    schemaVersion,
    pages: [{ filter: 'document', turns: 0, quad: null, sheet: false, fine: false, opened: null, question: null }],
    pageCount: 1,
  });
  expect(saved).toBe(true);
  vi.mocked(saveDraft).mockClear();
  vi.mocked(loadDraft).mockClear();
};
let host: HTMLDivElement;
let out: ReturnType<typeof useScanDraft>;
let restoredPages: ScanPage[];
let work: { pages: ScanPage[] };
// oxlint-disable-next-line landmines/no-test-doubles -- Forced: the tool's restore, which only the Scan island passes; here a recorder of the pages it is given.
const restorePages = vi.fn((restore: ScanDraftRestore) => {
  restoredPages = restore.files.map((file) => newPage(file, 'document'));
  return restoredPages;
});

function Probe({ pages }: { pages: ScanPage[] }) {
  out = useScanDraft({
    pages,
    results: {},
    settings: {
      pageSize: 'fit', limit: 'none', defaultFilter: 'document', customName: null, defaultName: 'Scan', restoreSettings: vi.fn(),
    },
    restorePages,
    openPdf: vi.fn(),
    work: work as unknown as ScanWork,
  });
  return <p data-draft-line>{out.status?.label ?? ''}</p>;
}
const show = async (pages: ScanPage[]) => { await act(async () => { render(<Probe pages={pages} />, host); }); };
// The restore check is done once the hint is gone (it goes when the check settles); the store's reads run on the real scheduler.
const restoreChecked = () => waitUntil(() => !document.documentElement.hasAttribute('data-draft-hint'));
// A save is done once the quiet line says so.
const savedLine = () => waitUntil(() => expect(host.querySelector('[data-draft-line]')?.textContent).toBe(sm.draftSaved));
// What proves a "must not happen" check: the only thing that starts a save is the debounce timer, so while it is
// still pending (fake clock) no save has started, and the quiet line says nothing until one does.
const noSaveStarted = async () => {
  expect(host.querySelector('[data-draft-line]')?.textContent).toBe('');
  await act(async () => { await drainPromises(); });
};
const debouncePending = () => expect(vi.getTimerCount()).toBeGreaterThan(0);
const advance = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
// The debounce and the other timers are fake; the store's own IO stays on the real scheduler.
const timers = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });

describe('useScanDraft', () => {
  beforeEach(() => {
    timers();
    indexedDB = new IDBFactory();
    localStorage.clear();
    host = document.createElement('div');
    document.documentElement.setAttribute('data-draft-hint', '');
    vi.mocked(saveDraft).mockClear();
    vi.mocked(loadDraft).mockReset();
    vi.mocked(deleteDraft).mockClear();
    vi.mocked(clearCurrentEntry).mockClear();
    restorePages.mockClear();
    work = { pages: [] };
  });
  afterEach(() => {
    render(null, host);
    document.documentElement.removeAttribute('data-draft-hint');
    document.documentElement.removeAttribute('data-handoff-pending');
    vi.useRealTimers();
  });

  it('restores a valid draft when no pages exist, then clears the hint', async () => {
    await seedScan();
    await show([]);
    await restoreChecked();
    expect(restorePages).toHaveBeenCalledTimes(1);
    expect(await restoredPages[0].file.text()).toBe('seeded photo');
    expect(out.checking).toBe(false);
    expect(document.documentElement.hasAttribute('data-draft-hint')).toBe(false);
  });

  it('ignores the record when a pick landed before the load resolved', async () => {
    await seedScan();
    act(() => { render(<Probe pages={[]} />, host); });
    work.pages = [page('picked.jpg')];
    await restoreChecked();
    expect(loadDraft).toHaveBeenCalledTimes(1);
    expect(restorePages).not.toHaveBeenCalled();
  });

  it('lets go of a pointer at an entry with no photos', async () => {
    // The pointer names an entry that holds one file and no photo list (another tool's save): the real store hands it back.
    await saveDraft('scan-to-pdf', { fileBytes: new TextEncoder().encode('not a scan').buffer, fileName: 'a.pdf', fileType: 'application/pdf' });
    expect(readCurrentEntryId('scan-to-pdf')).not.toBeNull();
    vi.mocked(clearCurrentEntry).mockClear();
    await show([]);
    await restoreChecked();
    expect(clearCurrentEntry).toHaveBeenCalledWith('scan-to-pdf');
    expect(readCurrentEntryId('scan-to-pdf')).toBeNull();
    expect(restorePages).not.toHaveBeenCalled();
  });

  it('skips the load while a hand-off is pending', async () => {
    await seedScan();
    document.documentElement.setAttribute('data-handoff-pending', '');
    await show([]);
    await restoreChecked();
    expect(loadDraft).not.toHaveBeenCalled();
    expect(out.checking).toBe(false);
    expect(document.documentElement.hasAttribute('data-draft-hint')).toBe(false);
  });

  it('autosaves a page change after 700ms and the status goes saving then saved', async () => {
    await show([]);
    await restoreChecked();
    const pages = [page('a.jpg')];
    await show(pages);
    const saving = out.status?.label;
    await advance(699);
    debouncePending();
    expect(host.querySelector('[data-draft-line]')?.textContent).toBe(saving);
    await act(async () => { await drainPromises(); });
    expect(saveDraft).not.toHaveBeenCalled();
    await advance(1);
    await savedLine();
    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(out.status).not.toBeNull();
    expect(out.status?.label).not.toBe(saving);
    expect(out.status?.failed).toBe(false);
    const stored = await loadDraft('scan-to-pdf');
    expect(stored?.files).toHaveLength(1);
    expect(stored?.files?.[0].fileName).toBe('a.jpg');
  });

  it('does not save before the restore check settles', async () => {
    await seedScan();
    const store = await holdDraftStore();
    work.pages = [page('a.jpg')];
    await show(work.pages);
    await advance(1000);
    await noSaveStarted();
    expect(loadDraft).toHaveBeenCalledTimes(1);
    expect(saveDraft).not.toHaveBeenCalled();
    // Once the read answers, the same page is saved.
    await store.release();
    await restoreChecked();
    await advance(700);
    await savedLine();
    expect(saveDraft).toHaveBeenCalledTimes(1);
  });

  it('does not rewrite a restored draft until something changes', async () => {
    await seedScan();
    await show([]);
    await restoreChecked();
    await show(restoredPages);
    await advance(2000);
    expect(vi.getTimerCount()).toBe(0);
    await noSaveStarted();
    expect(saveDraft).not.toHaveBeenCalled();
    expect(out.status).toBeNull();
    await show([{ ...restoredPages[0], turns: 1 }]);
    await advance(700);
    await savedLine();
    expect(saveDraft).toHaveBeenCalledTimes(1);
  });

  it('keeps a scan from a newer version: photos come back, a setting change is not saved (PDK-195)', async () => {
    await seedScan(2);
    const before = await loadDraft('scan-to-pdf');
    await show([]);
    await restoreChecked();
    await show(restoredPages);
    expect(out.status).toEqual({ label: sm.draftNewerInfo, failed: false });
    await advance(2000);
    await act(async () => { await drainPromises(); });
    expect(saveDraft).not.toHaveBeenCalled();
    await show([{ ...restoredPages[0], turns: 1 }]);
    await advance(700);
    // The line reads newer from the edit itself, so wait for the refused write, not for the line.
    expect(out.status?.label).toBe(sm.draftNewerInfo);
    await waitUntil(() => expect(saveDraft).toHaveBeenCalled());
    await expect(vi.mocked(saveDraft).mock.results[0].value).resolves.toBe('newer');
    expect(await loadDraft('scan-to-pdf')).toEqual(before);
    // Turned back: what is on screen is the kept entry again.
    await show(restoredPages);
    await advance(2000);
    await act(async () => { await drainPromises(); });
    expect(out.status?.label).toBe(sm.draftNewerInfo);
    expect(saveDraft).toHaveBeenCalledTimes(1);
    // Clear all ends this scan on screen, and the kept one stays in recents.
    const id = readCurrentEntryId('scan-to-pdf') as string;
    await show([]);
    await waitUntil(() => expect(readCurrentEntryId('scan-to-pdf')).toBeNull());
    setCurrentEntry('scan-to-pdf', id);
    expect(await loadDraft('scan-to-pdf')).toEqual(before);
  });

  it('adding a photo to a newer scan saves a new entry and keeps the old one (PDK-195)', async () => {
    await seedScan(2);
    const oldId = readCurrentEntryId('scan-to-pdf');
    await show([]);
    await restoreChecked();
    await show(restoredPages);
    await show([...restoredPages, page('b.jpg')]);
    await advance(700);
    await savedLine();
    expect(readCurrentEntryId('scan-to-pdf')).not.toBe(oldId);
    expect(readRecentFiles().map((entry) => entry.id)).toContain(oldId);
  });

  it('flushes on pagehide without waiting for the debounce', async () => {
    await show([]);
    await restoreChecked();
    await show([page('a.jpg')]);
    await advance(100);
    debouncePending();
    await act(async () => { await drainPromises(); });
    expect(saveDraft).not.toHaveBeenCalled();
    await act(async () => { window.dispatchEvent(new Event('pagehide')); await vi.advanceTimersByTimeAsync(0); });
    await savedLine();
    expect(saveDraft).toHaveBeenCalledTimes(1);
  });

  it('forgets the draft when the pages are emptied', async () => {
    await show([]);
    await restoreChecked();
    await show([page('a.jpg')]);
    await advance(700);
    await savedLine();
    expect(saveDraft).toHaveBeenCalledTimes(1);
    const savedId = readCurrentEntryId('scan-to-pdf');
    expect(savedId).not.toBeNull();
    await show([]);
    await waitUntil(() => expect(readCurrentEntryId('scan-to-pdf')).toBeNull());
    expect(vi.mocked(deleteDraft).mock.calls[0].slice(0, 2)).toEqual(['scan-to-pdf', savedId]);
    expect(readCurrentEntryId('scan-to-pdf')).toBeNull();
    expect(out.status).toBeNull();
  });
});
