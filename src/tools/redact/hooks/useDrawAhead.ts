import { useEffect, useRef } from 'preact/hooks';
import { isAbortError } from '#lib/output/abort.js';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { documentFailed } from '#lib/telemetry/failed.ts';
import { pageBeingMarked, pagesAhead, saveFacts } from '../lib/pagesAhead.ts';
import { marksKey, type PictureStore } from '../lib/pictureStore.ts';
import { PRE_WARM_POLICY } from '../lib/preWarmPolicy.ts';
import { watchQuiet } from '../lib/quietMoment.ts';
import { preWarmNow } from '../lib/saveEvent.ts';
import { pictureTypeOf } from '../lib/pictureType.ts';
import { noteDrawnAhead } from '../lib/workAhead.ts';
import type { RedactState } from '../state/redactState.ts';

/**
 * Draws covered pages while the person is still marking, so Download finds their pictures made (PDK-300). Only for whom the predicted
 * wait says so (preWarmPolicy.ts); for everybody else this does nothing at all, not even listen.
 *
 * It draws one page at a time, only after the person has left the page alone for a while, and stands still at the next touch. Any edit
 * ends the run, and the next begins from what then has no picture. The save trusts none of this: it takes a picture only for exactly the
 * marks it is made from (pictureStore.ts), and draws the rest itself.
 *
 * Returns a stop for the save to call as it begins, so the two never draw side by side.
 */
export default function useDrawAhead({ state, kept, getSource }: {
  state: Pick<RedactState, 'document' | 'edits' | 'save'>;
  kept: PictureStore;
  /** The bytes a save would be made from; null when only the file itself is there. */
  getSource: () => ArrayBuffer | null;
}): () => void {
  const { file, pdfDocument, picturesOnly } = state.document;
  const { elements } = state.edits;
  const running = useRef<AbortController | null>(null);
  const last = useRef<{ file: File | null; elements: typeof elements } | null>(null);
  const marking = useRef<number | null>(null);
  if (last.current?.elements !== elements || last.current.file !== file) {
    marking.current = last.current?.file === file ? pageBeingMarked(last.current?.elements ?? null, elements) : null;
    last.current = { file, elements };
  }
  /** The store that had no room left. It gets none by an edit, which would only draw a page to throw it away. */
  const full = useRef<PictureStore | null>(null);
  // Not after a copy that failed, was doubted or is held, whose pictures may be why, until that is over.
  const waiting = state.save.at === 'idle' || state.save.at === 'cancelled';

  useEffect(() => {
    const source = getSource();
    // A PNG or JPG, a file saved as pictures only and one with something deleted are not drawn from the document on screen.
    if (!pdfDocument || !source || !waiting || full.current === kept || picturesOnly || pictureTypeOf(file) !== null || elements.some(({ type }) => type === 'delete')) return undefined;
    if (preWarmNow(saveFacts(elements, pdfDocument.numPages)) !== 'yes') return undefined;
    const pages = pagesAhead(kept.missing(source, elements), marking.current);
    if (pages.size === 0) return undefined;

    const run = new AbortController();
    running.current = run;
    const { signal } = run;
    const quiet = watchQuiet(PRE_WARM_POLICY.ahead.quietMs);
    let idleMs = 0;
    const pause = async () => {
      const from = performance.now();
      await quiet.wait(signal);
      idleMs += performance.now() - from;
    };
    void (async () => { // reason: every step inside is caught
      try {
        await pause();
        signal.throwIfAborted();
        const { drawPageAhead } = await import('../lib/redact.js');
        kept.open(source, elements.map(({ pageIndex }) => pageIndex));
        for (const [page, live] of pages) {
          await pause();
          signal.throwIfAborted();
          // The picture, its key and what the save compares it with all come from this one copy.
          const marks = structuredClone(live);
          idleMs = 0;
          const from = performance.now();
          let done = false;
          try {
            const picture = await drawPageAhead(pdfDocument, page, marks, { signal, pause });
            signal.throwIfAborted();
            kept.keep(source, page, marks, picture, { ahead: true });
            done = true;
          } finally {
            // The time is this file's, not one's opened meanwhile.
            if (last.current?.file === file) noteDrawnAhead(performance.now() - from - idleMs, done);
          }
          // No room for more: what is there is worth more than what would take its place.
          if (!kept.take(page, marksKey(marks))) { full.current = kept; return; }
        }
      } catch (error) {
        // An edit, a save or another file came first. Anything else ends it here, and the save draws the page itself.
        if (signal.aborted || isAbortError(error)) return;
        reportError('redact', documentFailed('RedactDrawAhead', error, { bytes: source.byteLength, pages: pdfDocument.numPages }), 'draw_ahead');
      } finally {
        quiet.stop();
      }
    })();
    return () => run.abort();
  }, [pdfDocument, elements, waiting, picturesOnly, kept]);

  return () => running.current?.abort();
}
