import { useEffect, useRef } from 'preact/hooks';
import { hasDraftHint } from '#lib/drafts/draftStore.ts';
import { forgetPlace, readPlace, writePlace } from '#lib/drafts/readingPlace.ts';
import { placeAt } from '../readingPlace.ts';
import { holdAt, line, pageBoxes, theStart, whereReading } from '../returnToPlace.ts';

/** How often the place is written while the reader scrolls. */
const WRITE_MS = 300;

/**
 * PDK-308: a document that was being read comes back at the same place after a reload, or after the phone closed the tab. A
 * file that takes the place of another opens at its start.
 */
export function useReadingPlace(tool: string, file: File | null, status: string) {
  const lastRef = useRef<File | null>(null);
  const open = !['idle', 'loading', 'error'].includes(status); // the pages stay while Redact saves and Sign signs
  // Nothing saved to come back to: the file was removed, here or in another tab.
  useEffect(() => { if (!hasDraftHint(tool)) forgetPlace(tool); }, [tool]);
  useEffect(() => {
    if (!file || !open) return undefined;
    const last = lastRef.current;
    lastRef.current = file;
    // Only the first document since the page loaded can be one the reader was in before it. The same file again is one that
    // was busy for a moment, and stays where it is.
    const place = last ? null : readPlace(tool, file.size);
    const target = place ? whereReading(place) : last && last !== file ? theStart : null;
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

    let timer: ReturnType<typeof setTimeout> | undefined;
    const write = () => {
      timer = undefined;
      const now = placeAt(pageBoxes(), line());
      if (now) writePlace(tool, file.size, now);
    };
    const onScroll = () => { timer ??= setTimeout(write, WRITE_MS); };
    // Captured: in full screen it is the workspace that scrolls, and its scroll does not bubble.
    const follow = () => document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    let stop = () => {};
    if (target) stop = holdAt(target, follow);
    else follow();
    return () => {
      stop();
      clearTimeout(timer);
      document.removeEventListener('scroll', onScroll, true);
      if ('scrollRestoration' in history) history.scrollRestoration = 'auto';
    };
  }, [tool, file, open]);
}
