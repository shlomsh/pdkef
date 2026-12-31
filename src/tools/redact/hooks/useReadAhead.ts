import { useEffect } from 'preact/hooks';
import { getPdfjs } from '#editor/adapters/pdf/pdfjsLoader.js';
import { MAX_PAGES } from '../lib/find/picturePlaces.ts';
import type { SearchablePage } from '../lib/find/findMatches.ts';
import { hasReadPage, readSearchablePage } from '../lib/find/readSearchablePage.ts';
import { isSaving } from '../lib/saveStep.ts';
import type { RedactState } from '../state/redactState.ts';

/** The longest a busy page may keep the next read waiting. */
const IDLE_TIMEOUT_MS = 2000;
/** Safari has no idle callback: a short pause between pages leaves the taps and scrolls their turn. */
const PAUSE_MS = 50;

const idleMoment = () => new Promise<unknown>((resolve) => {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(resolve, { timeout: IDLE_TIMEOUT_MS });
  else setTimeout(resolve, PAUSE_MS);
});

/**
 * Once a long file has a mark, reads its pages one by one in idle moments, so the check of the saved copy finds them
 * read (PDK-249). A shorter file is read at once for the note under a box (`useReadForPlaces`). Nothing on screen waits
 * for it or changes with it, and it stands still beside a save, which draws the same pages and needs the room.
 * `onRead` gets the pages once every one of them was read, and nothing when one failed.
 */
export default function useReadAhead({ document: { pdfDocument, numPages }, edits: { elements }, save }: Pick<RedactState, 'document' | 'edits' | 'save'>, onRead: (pages: SearchablePage[]) => void): void {
  const enabled = numPages > MAX_PAGES && elements.length > 0 && !isSaving(save);
  useEffect(() => {
    if (!pdfDocument || !enabled) return undefined;
    let current = true;
    void (async () => { // reason: every step inside is caught, and what is not read here the check reads itself
      try {
        const pdfjs = await getPdfjs();
        const pages: SearchablePage[] = [];
        for (let pageIndex = 0; pageIndex < pdfDocument.numPages; pageIndex += 1) {
          if (!hasReadPage(pdfDocument, pageIndex)) await idleMoment();
          if (!current) return;
          // expected: a page that fails is not kept; the check reads it again and reports it
          const page = await readSearchablePage(pdfjs, pdfDocument, pageIndex).catch(() => null);
          if (page) pages.push(page);
        }
        if (current && pages.length === pdfDocument.numPages) onRead(pages);
      } catch {
        // expected: pdf.js itself did not load; the check loads it again and reports that
      }
    })();
    return () => { current = false; };
  }, [pdfDocument, enabled]);
}
