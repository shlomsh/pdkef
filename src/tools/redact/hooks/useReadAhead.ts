import { useEffect, useRef, useState } from 'preact/hooks';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { getPdfjs } from '#editor/adapters/pdf/pdfjsLoader.js';
import { MAX_PAGES } from '../lib/find/picturePlaces.ts';
import { readyPage, type SearchablePage } from '../lib/find/findMatches.ts';
import { hasReadPage, readSearchablePage } from '../lib/find/readSearchablePage.ts';
import { idleMoment } from '../lib/idleMoment.ts';
import { isSaving } from '../lib/saveStep.ts';
import type { RedactState } from '../state/redactState.ts';

/**
 * Once a long file has a mark, reads its pages one by one in idle moments, so the check of the saved copy finds them
 * read (PDK-249). A shorter file is read at once for the note under a box (`useReadForPlaces`). It stands still beside a
 * save, which draws the same pages and needs the room. True once all of them were gone through: the note and the count on
 * Download can speak about a long file then too.
 */
export default function useReadAhead({ document: { pdfDocument, numPages }, edits: { elements }, save }: Pick<RedactState, 'document' | 'edits' | 'save'>): boolean {
  const [gone, setGone] = useState<PDFDocumentProxy | null>(null);
  const enabled = numPages > MAX_PAGES && elements.length > 0 && !isSaving(save);
  useEffect(() => {
    if (!pdfDocument || !enabled) return undefined;
    let current = true;
    void (async () => { // reason: every step inside is caught, and what is not read here the check reads itself
      try {
        const pdfjs = await getPdfjs();
        for (let pageIndex = 0; pageIndex < pdfDocument.numPages; pageIndex += 1) {
          if (hasReadPage(pdfDocument, pageIndex)) continue;
          await idleMoment();
          if (!current) return;
          // expected: a page that fails is not kept; the check reads it again and reports it
          await readSearchablePage(pdfjs, pdfDocument, pageIndex).catch(() => null);
        }
        if (current) setGone(pdfDocument);
      } catch {
        // expected: pdf.js itself did not load; the check loads it again and reports that
      }
    })();
    return () => { current = false; };
  }, [pdfDocument, enabled]);
  return pdfDocument !== null && gone === pdfDocument;
}

/** Gets the pages that were read ready to be searched, one at a time in idle moments, so the first mark over a phrase does not wait for all of them. */
export function useReadyPages(pages: readonly SearchablePage[] | null, saving: boolean): void {
  const done = useRef(new WeakSet<SearchablePage>());
  useEffect(() => {
    if (!pages || saving) return undefined;
    let current = true;
    void (async () => { // reason: readyPage only fills caches, and what is not ready the search does itself
      for (const page of pages) {
        if (done.current.has(page)) continue;
        await idleMoment();
        if (!current) return;
        readyPage(page);
        done.current.add(page);
      }
    })();
    return () => { current = false; };
  }, [pages, saving]);
}
