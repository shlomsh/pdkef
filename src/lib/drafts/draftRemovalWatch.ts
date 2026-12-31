import { reqToPromise, withStore } from './draftIdb.ts';
import { forgetIndexEntry, recentFileKey, workRecordKey } from './draftRecentIndex.ts';
import { deleteEntry } from './draftWork.ts';

// MEM-30: what keeps a removed file removed while a tab still has it open. Every
// save would otherwise write it back ("the next local save wins" is right between
// two tabs editing, wrong after a person has said the file is gone). The store sees
// every load and save, so it knows the entry this tab is on, for every tool at once:
// when that entry is removed, saves of it are refused here (a reload's own pagehide
// flush included) and the tab reloads into the tool's ordinary empty state.

/** A message, not a record: written and deleted at once, since a peer's storage event still
 * carries the value and a removed file's id must not stay on the device.
 * @testSeam */
export const ENTRIES_REMOVED_KEY = 'pdf-toolkit:workspace:entries-removed';

let tabEntry: string | null = null;
/** The entry this tab created, as its own writes left it: when it stored the file, and when it last saved the work. */
let ours: { id: string; storedAt: number; savedAt: number } | null = null;
/** How long a tab waits for the store before it reloads anyway. */
const TAKE_BACK_MS = 2000;
const refused = new Set<string>();
let watching = false;

async function leave(id: string) {
  refused.add(id);
  tabEntry = null;
  try {
    await Promise.race([takeBack(id), new Promise((done) => { setTimeout(done, TAKE_BACK_MS); })]);
  } catch {
    // expected: an unreadable store leaves nothing to take back; the tab still empties.
  }
  location.reload();
}

/** A save of ours that was waiting for the store when the file was removed has written it back: delete it again.
 * Only while the entry is ours alone. Any other tab's save may be the person opening the file again, and a stalled
 * tab can hear very late, so then it stays: a removed file that lingers is better than work that is lost. */
async function takeBack(id: string) {
  await withStore('readwrite', async (store) => {
    const [file, work] = await Promise.all([reqToPromise(store.get(recentFileKey(id))), reqToPromise(store.get(workRecordKey(id)))]);
    // Both, since a tab on the version before writes only the file record (draftWork.ts).
    const untouched = ours?.id === id && file?.savedAt === ours.storedAt && work?.savedAt === ours.savedAt;
    if (file && !untouched) return;
    deleteEntry(store, id);
    // Before the commit: once it is done another tab may open the file again and write its own row.
    forgetIndexEntry(id);
  });
}

/** Called inside a write's transaction, with the `savedAt` of the work it found stored, if any. */
export function noteWrite(id: string, found: number | undefined, savedAt: number) {
  if (found === undefined) ours = { id, storedAt: savedAt, savedAt };
  else if (ours?.id === id && ours.savedAt === found) ours = { ...ours, savedAt };
  else ours = null;
}

function heard(event: StorageEvent) {
  if (event.key !== ENTRIES_REMOVED_KEY || !event.newValue || !tabEntry) return;
  try {
    const { removed } = JSON.parse(event.newValue);
    if (Array.isArray(removed) && removed.includes(tabEntry)) void leave(tabEntry); // reason: leave never rejects
  } catch {
    // expected: a corrupt message says nothing; the store stays authoritative.
  }
}

// A frozen page hears nothing, and tool, home, Remove, Back is the likeliest way to reach one.
async function restored(event: PageTransitionEvent) {
  const id = tabEntry;
  if (!event.persisted || !id) return;
  try {
    const key = await withStore('readonly', (store) => reqToPromise(store.getKey(recentFileKey(id))));
    if (key === undefined && tabEntry === id) await leave(id);
  } catch {
    // expected: an unreadable store is no evidence the entry went; the document stays open.
  }
}

/** This tab is now on entry `id`, the one a later removal is checked against, or on
 * nothing stored (null): noted before a write, so a failed write still moves the tab on. */
export function noteTabEntry(id: string | null) {
  tabEntry = id;
  if (watching || typeof window === 'undefined') return;
  watching = true;
  window.addEventListener('storage', heard);
  window.addEventListener('pageshow', restored);
}

/** Whether this tab was told `id` is gone, so nothing here may write it again. A write asks once more inside its
 * transaction: it may have waited there while the news came. */
export const wasRemoved = (id: string) => refused.has(id);

/** This tab is clearing its own open file: nothing here may write it back, the reload's own flush included. */
export const refuseWrites = (id: string) => void refused.add(id);
/** The removal did not go through, so the file is still open and kept as before. */
export const allowWrites = (id: string) => void refused.delete(id);

/** Tell every other tab which entries are gone. */
export function announceRemoved(removed: string[]) {
  try {
    localStorage.setItem(ENTRIES_REMOVED_KEY, JSON.stringify({ removed }));
    localStorage.removeItem(ENTRIES_REMOVED_KEY);
  } catch {
    // expected: blocked storage; a tab that misses this can only write the file back by being edited.
  }
}

/** @testSeam */
export function forgetTabEntry() {
  tabEntry = null;
  ours = null;
  refused.clear();
}
