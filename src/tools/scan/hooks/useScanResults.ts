import { useEffect, type Dispatch, type MutableRef, type StateUpdater } from 'preact/hooks';
import { isAbortError } from '#lib/output/abort.js';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { documentFailed } from '#lib/telemetry/failed.ts';
import { isCurrentKey, resultKey } from '../lib/scanPages.ts';
import type { ProcessedPage } from '../lib/scanPipeline.ts';
import type { PageResult, ScanPage, ScanWork } from '../state/scanWork.ts';
import type { ScanDispatch } from './scanHost.ts';

interface ScanResultsInput {
  pages: ScanPage[];
  work: ScanWork;
  processed: (page: ScanPage) => Promise<ProcessedPage>;
  unmountedRef: MutableRef<boolean>;
  dispatch: ScanDispatch;
  results: Record<number, PageResult>;
  setResults: Dispatch<StateUpdater<Record<number, PageResult>>>;
  turnedPreviews: Record<string, string>;
}

type ResultHost = Pick<ScanResultsInput, 'work' | 'processed' | 'unmountedRef' | 'dispatch' | 'setResults'>;

/** Whether a finished run for `key` is still wanted: not once the island is gone, the page was removed, its corners or look moved
 * on, or the result is already there. @testSeam */
export function isAdoptable(unmounted: boolean, removed: ReadonlySet<number>, pages: ScanPage[], results: Record<number, PageResult>, pageId: number, key: string): boolean {
  return !unmounted && !removed.has(pageId) && isCurrentKey(pages, key) && results[pageId]?.key !== key;
}

/** A finished run becomes the page's result, unless the page moved on while it ran. @testSeam */
export function adoptResult(page: ScanPage, key: string, result: ProcessedPage, { work, unmountedRef, dispatch, setResults }: Omit<ResultHost, 'processed'>) {
  work.watching.delete(key);
  if (!isAdoptable(unmountedRef.current, work.removed, work.pages, work.results, page.id, key)) return;
  const previous = work.results[page.id];
  if (previous) {
    URL.revokeObjectURL(previous.url);
    URL.revokeObjectURL(previous.thumbUrl);
  }
  // Older corners for this page will not come back; let their bytes go.
  work.dropCached(page.id, key);
  work.results = { ...work.results, [page.id]: { key, url: URL.createObjectURL(result.blob), thumbUrl: URL.createObjectURL(result.thumb), page: result } };
  setResults(work.results);
  dispatch({ type: 'failureCleared', id: page.id });
}

function watchResult(page: ScanPage, host: ResultHost) {
  const { work, processed, dispatch } = host;
  // Not yet inspected, or inspected and unreadable (failedIds already says so): nothing to process.
  if (!page.guessed || page.preview === null) return;
  const key = resultKey(page);
  if (work.results[page.id]?.key === key || work.watching.has(key)) return;
  work.watching.add(key);
  processed(page).then((result) => adoptResult(page, key, result, host), (err) => {
    work.watching.delete(key);
    // expected: work superseded before its turn is skipped on purpose, not a failure
    if (isAbortError(err)) return;
    reportError('pdf_tool_run', documentFailed('ScanProcessPage', err, {
      bytes: page.file.size, pages: work.pages.length, page: work.pages.findIndex((p) => p.id === page.id) + 1, filter: page.filter, turns: page.turns, sheet: page.sheet,
    }), 'scan_process_page');
    // The page went while this ran: a failure with no page to remove would hold the PDF back for good.
    if (work.removed.has(page.id) || work.removal?.page.id === page.id) return;
    dispatch({ type: 'pageFailed', id: page.id });
  });
}

/** Every guessed page gets its result for the current corners and look, one at a time; every live
 * object URL is revoked when the island goes. */
export function useScanResults({ pages, work, processed, unmountedRef, dispatch, results, setResults, turnedPreviews }: ScanResultsInput) {
  useEffect(() => {
    for (const page of pages) watchResult(page, { work, processed, unmountedRef, dispatch, setResults });
  }, [pages]);

  work.urls = [
    ...pages.flatMap((p) => (p.preview ? [p.preview] : [])),
    ...Object.values(results).flatMap((r) => [r.url, r.thumbUrl]),
    ...Object.values(turnedPreviews),
    ...[...work.shown.values()].flatMap((kept) => kept.pages.map((p) => p.url)),
  ];
  useEffect(() => {
    // Set on mount too: a dev server's hot swap runs this cleanup on a live island, then mounts it again.
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      // A dev server's hot swap keeps the island's state, photos included: only a real unmount frees them.
      if (import.meta.hot) return;
      work.urls.forEach((url) => URL.revokeObjectURL(url));
      // A page Remove is holding for Undo is in no list: its timer and its preview go with the island.
      clearTimeout(work.removalTimer);
      if (work.removal?.page.preview) URL.revokeObjectURL(work.removal.page.preview);
    };
  }, []);
}
