import { DocumentError } from '#lib/telemetry/diagnosedError.ts';
import { watchStep } from '#lib/telemetry/watchdog.ts';
import type { Quad } from '#lib/pageEnhance/quad.ts';
import type { Spine } from '#lib/pageEnhance/spine.ts';
import type { Pins } from '../lib/edges/follow.ts';
import type { ScanFilter } from '../lib/filters.ts';
import type { FlattenFrom } from '../lib/flattenAnimation.ts';
import type { PageSize, Placement, ProcessedPage } from '../lib/scanPipeline.ts';
import type { SizeLimitId } from '../lib/scanBudget.ts';

/** Longer than any job may take: a page worker job gives up after five minutes. */
const QUEUE_STALL_MS = 360_000;

/** One job has not finished, and every job behind it waits. */
class ScanWorkQueueStalled extends DocumentError {
  declare readonly limitMs: number;

  constructor({ limitMs, job, pages, waiting }: { limitMs: number; job: string; pages: number; waiting: number }) {
    super('ScanWorkQueueStalled', 'a scan job has not finished and the ones behind it wait', { bytes: 'unknown', pages, job, waiting }, { limitMs });
  }
}

/** A PDF sheet that may be two book pages, waiting for a person to say: where the line starts, in the picture, and which page reads first. */
export interface SplitQuestion { spine: Spine; rightToLeft: boolean }

export interface ScanPage {
  id: number;
  file: File;
  /** The small preview the corner editor and loupe show (scanPipeline's inspectPhoto); null until made. */
  preview: string | null;
  /** The photo's width over height, so its frame has a size before the preview decodes. */
  aspect: number | null;
  /** This page's look: a colour ID card and a printed form can sit in one PDF. */
  filter: ScanFilter;
  /** The page's corners in the photo, as photographed: rotating never moves them. */
  quad: Quad;
  /** The points of the page's traced border a person placed by hand, in the photo as photographed; null when there are none. They belong to the corners they were placed with. They are saved in the draft with those corners, and they shape the flattened page's border. */
  pins: Pins | null;
  /** Quarter turns clockwise for the page as it downloads (0 to 3): a page shot sideways stands up. */
  turns: number;
  /** The edge guess has run (or failed); until then the corners are the whole photo. */
  guessed: boolean;
  /** The corners are settled, moved by the person or found on a PDF sheet: the guess never overrides them, and a remembered scan keeps them. */
  edited: boolean;
  /** Whether the edge guess found a page: null until it has run. */
  found: boolean | null;
  /** The picture is a PDF's sheet, not a photo: its frame is no paper edge, so none is read from it. */
  sheet: boolean;
  /** The person turned Fine-tune edges on: the page's traced border and its pins are shown, and the flattening follows them. False for every new page (camera, library, PDF sheet, the two halves of a split spread). */
  fine: boolean;
  /** A PDF sheet's corners as it was read, what Auto-detect goes back to; null on a photo, or a sheet saved before they were kept. */
  opened: Quad | null;
  /** The question this sheet still asks; null once answered, and on every sheet that is sure either way. */
  question: SplitQuestion | null;
}

/** A page taken out of the list but not yet let go: Undo brings it back whole, the timer ends it. */
export interface HeldRemoval { page: ScanPage; index: number; failed: boolean }

export interface PageResult { key: string; url: string; thumbUrl: string; page: ProcessedPage }
/** The pages of the last built PDF, in its order: what Download saves, page for page. */
interface Shown { key: string; pages: { url: string; place: Placement }[] }

/** What the build reads when it runs: the latest render's inputs, not the ones it was created with. */
interface BuildInputs { pages: ScanPage[]; pageSize: PageSize; limit: SizeLimitId; key: string | null }

/**
 * The island's true instance values: work queues, caches and the latest render's values, which async
 * callbacks read without a stale closure. None of it is lifecycle (that is scanState.ts) and none of it
 * draws anything by changing; the island holds one of these in a single ref.
 */
export class ScanWork {
  // Per built key, like the preparer's own cache: going back to a setting already built is a cache
  // hit with no build call, and its pages and its limit note must come back with it.
  shown = new Map<string, Shown>();
  missedKeys = new Set<string>();
  /** Each page's preview, kept as bytes too, so Find the page decodes 1600px instead of the photo. */
  previewBlobs = new Map<number, Blob>();
  /** One page is processed at a time, so a phone holds one full-size photo in memory, not ten. */
  queue: Promise<unknown> = Promise.resolve();
  processing = new Map<string, Promise<ProcessedPage>>();
  /** Keys whose result this component is already waiting on: one handler per run. */
  watching = new Set<string>();
  /** Pages removed while their edge guess still waited in the queue. */
  removed = new Set<number>();
  /** The page Remove is holding for Undo, and the timer that lets it go. */
  removal: HeldRemoval | null = null;
  removalTimer: ReturnType<typeof setTimeout> | undefined;
  /** Ends the PDFs still coming in: Clear all and leaving the page both stop them. */
  pdfImport = new AbortController();
  cancelPdfImport(): void {
    this.pdfImport.abort();
    this.pdfImport = new AbortController();
  }
  results: Record<number, PageResult> = {};
  hadPages = false;
  resetDownloadFlow: () => void = () => {};
  /** The photo and corners just approved, for the flatten animation into the result. */
  flattenFrom: FlattenFrom | null = null;
  stopFlatten: () => void = () => {};
  // The latest render's values, assigned on every render.
  pages: ScanPage[] = [];
  defaultFilter: ScanFilter = 'document';
  inputs: BuildInputs = { pages: [], pageSize: 'fit', limit: 'none', key: null };
  urls: string[] = [];

  private waiting = 0;

  enqueue = <T,>(task: () => Promise<T>, job = 'unknown'): Promise<T> => {
    this.waiting += 1;
    // The queue tail never rejects (below), so every task runs after the one before it.
    const run = this.queue.then(async () => {
      const watch = watchStep('pdf_tool_run', 'stall_scan_queue', new ScanWorkQueueStalled({ limitMs: QUEUE_STALL_MS, job, pages: this.pages.length, waiting: this.waiting - 1 }));
      try {
        return await task();
      } finally {
        this.waiting -= 1;
        watch.done();
      }
    });
    this.queue = run.catch(() => {
      // expected: the queue only orders work; each task's own caller handles its failure
    });
    return run;
  };

  dropCached = (id: number, keep?: string) => {
    for (const cachedKey of [...this.processing.keys()]) {
      if (cachedKey.startsWith(`${id}|`) && cachedKey !== keep) this.processing.delete(cachedKey);
    }
  };

  keepShown = (next: Shown) => {
    const map = this.shown;
    const old = map.get(next.key);
    if (old) old.pages.forEach((page) => URL.revokeObjectURL(page.url));
    map.delete(next.key);
    map.set(next.key, next);
    // Twice the preparer's cache (4), so a key it can still serve always has its pages here.
    while (map.size > 8) {
      const [oldest, evicted] = map.entries().next().value as [string, Shown];
      evicted.pages.forEach((page) => URL.revokeObjectURL(page.url));
      map.delete(oldest);
    }
  };

  forgetShown = () => {
    for (const kept of this.shown.values()) kept.pages.forEach((page) => URL.revokeObjectURL(page.url));
    this.shown.clear();
    this.missedKeys.clear();
  };
}
