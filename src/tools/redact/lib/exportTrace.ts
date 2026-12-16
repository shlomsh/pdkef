import type { Facts } from '#lib/telemetry/diagnosedError.ts';

type ExportPhase = 'import' | 'parse' | 'delete' | 'pdfjs_open' | 'pages' | 'assemble' | 'save';

/** What an export that has stalled says about itself: where it was, how far, how long quiet, whether the tab was hidden. */
export type ExportTrace = {
  /** Entering a phase. */
  phase(phase: ExportPhase): void;
  /** Once the page count is known; `covered` is how many pages get rendered. */
  pages(total: number, covered: number): void;
  /** Pages finished so far in the current pass. */
  page(done: number): void;
  facts(): Facts;
  /** Stops watching visibility. */
  end(): void;
};

/** A trace of one export. pdf.js renders on requestAnimationFrame, which a hidden tab pauses, hence the hidden facts. */
export function exportTrace(start: { bytes: number; elements: number; pictures: boolean }, now: () => number = Date.now): ExportTrace {
  const hiddenNow = () => document.visibilityState === 'hidden';
  let current: ExportPhase = 'import';
  let total = 0;
  let covered = 0;
  let done = 0;
  let lastSign = now();
  let hiddenMs = 0;
  let hiddenSince: number | null = hiddenNow() ? lastSign : null;
  const sign = () => { lastSign = now(); };
  const onVisibility = () => {
    const t = now();
    if (hiddenNow()) hiddenSince ??= t;
    else if (hiddenSince !== null) { hiddenMs += t - hiddenSince; hiddenSince = null; }
  };
  document.addEventListener('visibilitychange', onVisibility);
  return {
    phase(phase) { current = phase; sign(); },
    pages(count, coveredCount) { total = count; covered = coveredCount; done = 0; sign(); },
    page(count) { done = count; sign(); },
    facts() {
      const t = now();
      return {
        phase: current,
        progress_pct: total > 0 ? Math.round((done / total) * 100) : 0,
        silent_ms: t - lastSign,
        ...(total > 0 ? { pages: total, covered_pages: covered } : {}),
        bytes: start.bytes,
        elements: start.elements,
        hidden: hiddenNow(),
        hidden_ms: hiddenMs + (hiddenSince === null ? 0 : t - hiddenSince),
        pictures: start.pictures,
      };
    },
    end() {
      const t = now();
      if (hiddenSince !== null) { hiddenMs += t - hiddenSince; hiddenSince = null; }
      document.removeEventListener('visibilitychange', onVisibility);
    },
  };
}
