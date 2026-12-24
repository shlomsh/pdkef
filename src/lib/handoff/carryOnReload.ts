import { flushBeforeUpdateReload, onReloadPendingChange, isReloadPending, registerBeforeUpdateReload } from '../appUpdate/updateHolds.ts';

/**
 * PDK-158: the file a tool has open that is not on the device yet survives a reload.
 *
 * A reload onto the current build (a chunk that failed to load, `src/site-lib/chunkReload.ts`, or an
 * update, MEM-10) awaits `flushBeforeUpdateReload` first. While a tool carries a file, that flush parks
 * it as the tool's hand-off, marked `unopened`, and the reloaded page opens it the way it opens any
 * hand-off. Nothing is written unless the page reloads: an ordinary open costs nothing, and a file pdf.js
 * rejects is never stored. `unopened` keeps it off recents until the tool opens it (`settleHandoff`).
 *
 * A tool carries a file from the pick until the file is stored on the device (Sign, Redact and Highlight
 * cache it once pdf.js accepts it) or until the tool lets go of it (another file, reset, unmount). One
 * file, or one list, per tool: a newer call replaces the older, whose release then does nothing, and
 * `carryOnReload(tool, null)` lets go of whatever the tool carries (a tool that has no ref to keep a release in).
 *
 * A chunk-failure reload is decided at once but flushes only after its settle, and by then the tool has
 * gone back to its empty state. So while a reload is pending (`isReloadPending`) what is carried holds
 * still; what the tool asked for meanwhile applies only if the reload is called off. A tool that carried
 * nothing yet starts at once (an effect that ran after the failure still carries its file).
 */
type Carried = File | readonly File[];
type Carry = { files: Carried };

// What each tool asked for last (null: let go), and what the flush carries; they differ only while a reload is pending.
const wanted = new Map<string, Carry | null>();
const carried = new Map<string, { carry: Carry; unregister: () => void }>();

// What the last flush parked, per tool: a reload called off after its flush takes them back out.
const parked = new Map<string, Carry>();
let unparked: Promise<void> = Promise.resolve();

// `scan-to-pdf` -> `ScanToPdf`, the start of an error's name.
const jobPrefix = (tool: string) => tool.split('-').map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join('');

async function entry(tool: string, file: File, all: File[]) {
  // Loaded here, like the store: every page carries this module (budget: /open/).
  // A new release may have taken this chunk away too: the file is then read without its report.
  const read = await import('../files/readPickedFile.ts').then((m) => m.readPickedFile, () => {
    // expected: the missing chunk is the very failure this reload is for
    return null;
  });
  return { fileName: file.name, fileType: file.type || undefined, fileBytes: await (read ? read(file, jobPrefix(tool), all) : file.arrayBuffer()) };
}

/** A file that a reload is about to lose. The store and the file read report their own failures, so only the rest is named. */
async function reportLost(tool: string, files: Carried, error: unknown): Promise<void> {
  if ((error as Error | null)?.name === 'HandoffNotStored') return;
  const [{ reportError }, { workFailed, known }] = await Promise.all([import('../telemetry/errorReport.ts'), import('../telemetry/failed.ts')]);
  const bytes = [files].flat().reduce((sum, file) => sum + file.size, 0);
  reportError('handoff', workFailed('CarriedFilePark', error, { op: 'write', bytes: known(bytes), tool }), 'carry_on_reload');
}

async function park(tool: string, carry: Carry): Promise<void> {
  const { files } = carry;
  try {
    // Only a reload needs the store's door: every page carries this module, few ever park (budget: /open/).
    const { parkHandoff } = await import('./sendHandoff.ts');
    if (!Array.isArray(files)) await parkHandoff(tool, { ...(await entry(tool, files as File, [files as File])), unopened: true });
    else if (files.length > 0) await parkHandoff(tool, { files: await Promise.all(files.map((file: File) => entry(tool, file, [...files]))), unopened: true });
    else return;
    parked.set(tool, carry);
  } catch (error) {
    // The reload goes ahead and the page opens empty, as before PDK-158.
    // expected: a report that cannot load changes nothing about the reload
    await reportLost(tool, files, error).catch(() => {});
  }
}

function apply(tool: string): void {
  const next = wanted.get(tool) ?? null;
  const current = carried.get(tool);
  if (current?.carry === next) return;
  current?.unregister();
  carried.delete(tool);
  if (next) carried.set(tool, { carry: next, unregister: registerBeforeUpdateReload(() => park(tool, next)) });
  if (!next) wanted.delete(tool);
}

function unpark(tools = [...parked.keys()]): Promise<void> {
  for (const tool of tools) parked.delete(tool);
  // expected: unparkHandoff never throws (the store reports its own failure); a failed import leaves an unopened hand-off that expires.
  return import('./sendHandoff.ts').then(({ unparkHandoff }) => Promise.all(tools.map(unparkHandoff))).then(() => {}, () => {});
}

onReloadPendingChange((pending) => {
  if (pending) return;
  if (parked.size > 0) unparked = unpark();
  for (const tool of [...wanted.keys()]) apply(tool);
});

/** A person who pressed Reload waits for their file to be stored, within reason; an update reload waits 3 s. */
const SAVE_LIMIT_MS = 60_000;

/**
 * PDK-144: stores what `tool` carries, ahead of a reload the person asked for. `not-stored`: a reload now would open
 * whatever this tool had before, so the caller says so. `moved-on`: while it was being stored the person picked
 * another file, or `wanted` turned false (the file opened); the reload is off, and the stored copy is taken back out.
 */
export async function saveCarried(tool: string, wanted: () => boolean = () => true): Promise<'stored' | 'not-stored' | 'moved-on'> {
  const mine = carried.get(tool)?.carry;
  parked.delete(tool); // only this save answers, never what an earlier flush stored
  await flushBeforeUpdateReload(SAVE_LIMIT_MS);
  const stored = !mine || parked.get(tool) === mine;
  if (wanted() && carried.get(tool)?.carry === mine) return stored ? 'stored' : 'not-stored';
  if (mine && stored) unparked = unpark([tool]);
  return 'moved-on';
}

/** @testSeam The last called-off reload's clean-up. */
export const unparking = (): Promise<void> => unparked;

export function carryOnReload(tool: string, files: Carried | null): () => void {
  const mine: Carry | null = files ? { files } : null;
  wanted.set(tool, mine);
  if (!isReloadPending() || !carried.has(tool)) apply(tool);
  if (!mine) return () => {};
  return () => {
    if (wanted.get(tool) !== mine) return;
    wanted.set(tool, null);
    if (!isReloadPending()) apply(tool);
  };
}
