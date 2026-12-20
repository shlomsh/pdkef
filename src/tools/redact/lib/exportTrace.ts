import type { Facts } from '#lib/telemetry/diagnosedError.ts';

type ExportPhase = 'import' | 'parse' | 'delete' | 'pdfjs_open' | 'pages' | 'assemble' | 'save';

/** What an export that has stalled says about itself: where it was, how far, how long quiet. */
export type ExportTrace = {
  /** Entering a phase. */
  phase(phase: ExportPhase): void;
  /** Once the page count is known; `covered` is how many pages get rendered. */
  pages(total: number, covered: number): void;
  /** Pages finished so far in the current pass. */
  page(done: number): void;
  facts(): Facts & { bytes: number };
};

/** A trace of one export. The watchdog owns hidden time (pdf.js renders on requestAnimationFrame, which a hidden tab pauses). */
export function exportTrace(start: { bytes: number; elements: number; pictures: boolean }, now: () => number = Date.now): ExportTrace {
  let current: ExportPhase = 'import';
  let total = 0;
  let covered = 0;
  let done = 0;
  let lastSign = now();
  const sign = () => { lastSign = now(); };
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
        pictures: start.pictures,
      };
    },
  };
}
