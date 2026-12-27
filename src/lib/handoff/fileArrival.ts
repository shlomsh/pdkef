/**
 * How the file in front of the person got there (DEBT-58), for the funnel's `source`.
 *
 * The code that brings a file in says how, right before it hands the file on: BasePdfTool for a
 * pick, drop, paste or replace; the draft and hand-off hooks for a restore, a recent tile or a
 * hand-off. `productAnalytics.ts` takes the mark when the tool accepts the file and keeps it as the
 * source of everything that file goes on to do. The last mark wins; nothing here leaves the page.
 *
 * It imports only the size bands and the schema's types: draft code imports this without pulling in analytics.
 */
import { pageBand, sizeBand } from '../telemetry/factBands.ts';
import type { FileSource, HandoffSender } from '../telemetry/usageEventSchema';

export type Arrival = Readonly<{ source: FileSource; from?: HandoffSender }>;

let pending: Arrival | null = null;
// The last mark taken: how the file now in front of the person got there.
let taken: Arrival | undefined;
// MEM-45: when the mark was made (performance.now), for the time a file took to be accepted. Never sent raw.
let pendingAt: number | undefined;

/** The next file a tool accepts on this page arrived this way. `from` only for a hand-off. */
export function markArrival(source: FileSource, from?: HandoffSender): void {
  pending = source === 'handoff' && from ? { source, from } : { source };
  pendingAt = typeof performance?.now === 'function' ? performance.now() : undefined;
}

/** When the mark just taken was made, in `performance.now()` ms; consumed with it. */
export function takeArrivalTime(): number | undefined {
  const at = pendingAt;
  pendingAt = undefined;
  return at;
}

/** The mark for the file being accepted now, consumed; undefined when no code path marked it. */
export function takeArrival(): Arrival | undefined {
  const arrival = pending ?? undefined;
  pending = null;
  taken = arrival ?? taken;
  return arrival;
}

/** How the last accepted file got here; undefined when nothing marked one. A file nobody marked keeps the one before's. */
export function acceptedSource(): FileSource | undefined {
  return taken?.source;
}

// The home page's recent tile and the tool page it opens are two page loads in one tab, so the
// tile's intent crosses in sessionStorage, read once, then gone.
const RECENT_KEY = 'pdkef:arrival:recent';

/** Home page: the tool page about to open was asked for from a recent-file tile. */
export function noteRecentOpen(tool: string): void {
  try {
    sessionStorage.setItem(RECENT_KEY, tool);
  } catch {
    // expected: best effort; the open then reads as a restore
  }
}

/** Tool page, on restoring: true once if a recent tile asked for this tool. */
export function consumeRecentOpen(tool: string): boolean {
  try {
    const asked = sessionStorage.getItem(RECENT_KEY);
    sessionStorage.removeItem(RECENT_KEY);
    return asked === tool;
  } catch {
    // expected: no storage, no recent intent to read
    return false;
  }
}

/** How one file got here: as `FileSource`, or `pick_early`, chosen before the page's code was ready to take it. */
type ArrivedBy = FileSource | 'pick_early';

// PDK-169: kept per File for as long as the File lives, so a failure met later can say how the file came in.
const arrivedFiles = new WeakMap<File, { by: ArrivedBy; at: number }>();

/** These files arrived this way, now; hands them back. Read only by an error report, as a source and an age. */
export function noteFileArrival(files: File[], by: ArrivedBy): File[] {
  const at = performance.now();
  for (const file of files) arrivedFiles.set(file, { by, at });
  startWayIn();
  if (files.length) inHand = { by, at, files: files.length, bytes: files.reduce((sum, file) => sum + file.size, 0), largest: Math.max(...files.map((file) => file.size)) };
  return files;
}

let inHand: { by: ArrivedBy; at: number; files: number; bytes: number; largest: number } | null = null;

let wayIn: object | null = null;

/** The person has set out on a way in of their own (Scan's camera), before any file comes of it. */
export function startWayIn(): void {
  wayIn = {};
}

/** The last way in taken, by identity only: a different answer means the person has given or gone for another file since. */
export function lastWayIn(): unknown {
  return wayIn;
}

/** The files that last came in on this page, for every error report: how, how long ago, how many and how big, in bands. Empty before the first. */
export function filesInHand(): Record<string, string | number> {
  if (!inHand) return {};
  return {
    file_from: inHand.by,
    file_held_s: Math.round((performance.now() - inHand.at) / 1000),
    file_count: pageBand(inHand.files),
    file_total: sizeBand(inHand.bytes),
    file_largest: sizeBand(inHand.largest),
  };
}

/** How this file arrived and when (`performance.now()` ms); undefined when nothing noted it. */
export const fileArrivalOf = (file: File): { by: ArrivedBy; at: number } | undefined => arrivedFiles.get(file);

export function resetFileArrivalForTests(): void {
  inHand = null;
  wayIn = null;
  pending = null;
  taken = undefined;
  pendingAt = undefined;
}
