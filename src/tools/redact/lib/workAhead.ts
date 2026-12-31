/**
 * What drawing pages ahead of Download (hooks/useDrawAhead.ts) and keeping their pictures (pictureStore.ts) cost this device,
 * for the file in front of the person. A browser tells no page what it uses of the processor or battery, so this is what our own
 * code spent, in bands, on events that go out anyway: somebody who never downloads pays too (PDK-301).
 */
import { pageBand, sizeBand } from '#lib/telemetry/factBands.ts';
import type { WorkAhead } from '#lib/telemetry/usageEventSchema.ts';
import { stageBand } from './slowSave.ts';

let pages = 0;
let spentMs = 0;
let mostKept = 0;
let onKept: ((bytes: number) => void) | null = null;

/** A new file starts over. */
export function resetWorkAhead(): void {
  pages = 0;
  spentMs = 0;
  mostKept = 0;
}

/** Time spent drawing ahead, and whether a page came out of it: one given up halfway costs its time all the same. */
export function noteDrawnAhead(ms: number, done: boolean): void {
  spentMs += ms;
  if (done) pages += 1;
}

/** How many bytes the pictures kept take now. */
export function notePicturesKept(bytes: number): void {
  if (bytes <= mostKept) return;
  mostKept = bytes;
  onKept?.(bytes);
}

/** Told each time the pictures take more than ever before, for the note a killed tab leaves (usePageLimit.ts). Returns the way to stop. */
export function followPicturesKept(follow: (bytes: number) => void): () => void {
  onKept = follow;
  return () => { if (onKept === follow) onKept = null; };
}

export const mostPicturesKept = () => mostKept;

/** Empty when nothing was kept or drawn ahead, so everybody else can be told apart. */
export const workAhead = (): WorkAhead => ({
  ...(spentMs > 0 ? { ahead_drawn: pageBand(pages), ahead_ms: stageBand(spentMs) } : {}),
  ...(mostKept > 0 ? { kept_size: sizeBand(mostKept) } : {}),
});
