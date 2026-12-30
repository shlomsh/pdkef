import type { Facts } from '#lib/telemetry/diagnosedError.ts';
import { known } from '#lib/telemetry/failed.ts';

type ExportPhase = 'import' | 'parse' | 'delete' | 'pdfjs_open' | 'pages' | 'assemble' | 'save';

/** A part of the saved-file check: reading the original, reading the copy, parsing both files for their details and the copy's structure and matching words, looking at the pages. */
export type CheckPart = 'check_original' | 'check_saved' | 'check_match' | 'check_sight';

/** A step of the save that is timed; `render`, `pixels`, `encode` and `blur` are part of `draw`, a `CheckPart` of the check. */
export type SaveStage = 'load' | 'open' | 'draw' | 'render' | 'pixels' | 'encode' | 'blur' | 'finish' | CheckPart;

/** What one save measured about itself, in raw figures. */
export type SaveTimings = {
  /** Milliseconds per step; a step that did not happen is absent. */
  ms: Partial<Record<SaveStage, number>>;
  bytes: number;
  pages: number;
  covered: number;
  /** The largest page picture drawn, in megapixels; 0 when none was. */
  canvasMp: number;
  boxes: number;
  /** Pages with at least one box or deletion. */
  marked: number;
  /** Blurs, boxes and strokes; and blackouts and whiteouts. The rest of `boxes` are deletions. */
  blurs: number;
  solids: number;
  /** The part of `covered`, `blurs` and `solids` that needed no drawing, since an earlier save's pictures were used again. */
  reused: { covered: number; blurs: number; solids: number };
  /** What a page on screen took to draw, as it stood when the save began (pageClock.ts). */
  pageMs: number | null;
  blur: boolean;
  deleted: boolean;
  pictures: boolean;
  hidden: boolean;
};

const STAGE_OF: Record<ExportPhase, SaveStage> = { import: 'load', parse: 'open', delete: 'finish', pdfjs_open: 'open', pages: 'draw', assemble: 'finish', save: 'finish' };

/** What an export that has stalled says about itself: where it was, how far, how long quiet. */
export type ExportTrace = {
  /** Entering a phase. */
  phase(phase: ExportPhase): void;
  /** Once the page count is known; `covered` is how many pages get rendered. */
  pages(total: number, covered: number): void;
  /** A page whose picture an earlier save made, with these marks: nothing is drawn for it. */
  reused(marks: readonly { type: string }[]): void;
  /** Pages finished so far in the current pass. */
  page(done: number): void;
  /** What is being drawn right now: the page, its size, the canvas. Forgotten once it is done. */
  drawing(facts: Facts): void;
  facts(): Facts & { bytes: number; pages: number | 'unknown' };
  /** pdf.js drew one page, in this many milliseconds (part of the drawing). */
  rendered(ms: number): void;
  /** The browser handed over one blurred box's pixels, in this many milliseconds (part of the drawing). */
  pixelsRead(ms: number): void;
  /** One page's picture was encoded, in this many milliseconds (part of the drawing). */
  encoded(ms: number): void;
  /** One box's pixels were blurred, in this many milliseconds (part of the drawing). */
  blurred(ms: number): void;
  /** One part of the check of the copy took this many milliseconds. */
  checked(part: CheckPart, ms: number): void;
  /** The build returned: the last step ends here. */
  built(): void;
  /** How long each step took, and what was saved; stops watching the tab. */
  timings(): SaveTimings;
  /** Stops watching the tab, for a run whose timings are never read. */
  close(): void;
};

/** A trace of one export. The watchdog owns hidden time (a hidden tab is slowed and may be frozen). */
export function exportTrace(start: { bytes: number; pages: number; elements: number; marked: number; pictures: boolean; blurs?: number; solids?: number; pageMs?: number | null; deleted?: boolean }, now: () => number = Date.now): ExportTrace {
  let current: ExportPhase = 'import';
  let total = 0;
  let covered = 0;
  const reused = { covered: 0, blurs: 0, solids: 0 };
  let canvasMp = 0;
  let done = 0;
  let current_drawing: Facts = {};
  let lastSign = now();
  const sign = () => { lastSign = now(); };
  const spent: SaveTimings['ms'] = {};
  const add = (stage: SaveStage, ms: number) => { spent[stage] = (spent[stage] ?? 0) + ms; };
  let since = lastSign;
  let building = true;
  const endStep = () => {
    if (!building) return;
    const t = now();
    add(STAGE_OF[current], t - since);
    since = t;
  };
  let hidden = globalThis.document?.visibilityState === 'hidden';
  const watch = () => { if (globalThis.document?.visibilityState === 'hidden') hidden = true; };
  globalThis.document?.addEventListener?.('visibilitychange', watch);
  const close = () => globalThis.document?.removeEventListener?.('visibilitychange', watch);
  return {
    phase(phase) { endStep(); current = phase; current_drawing = {}; sign(); },
    drawing(facts) {
      Object.assign(current_drawing, facts);
      canvasMp = Math.max(canvasMp, Math.round((Number(facts.canvas_w ?? 0) * Number(facts.canvas_h ?? 0)) / 1e5) / 10);
    },
    rendered(ms) { add('render', ms); },
    pixelsRead(ms) { add('pixels', ms); },
    encoded(ms) { add('encode', ms); },
    blurred(ms) { add('blur', ms); },
    checked(part, ms) { add(part, ms); },
    built() { endStep(); building = false; },
    close,
    timings() {
      close();
      return { ms: { ...spent }, bytes: start.bytes, pages: total || start.pages, covered, canvasMp, boxes: start.elements, marked: start.marked, blurs: start.blurs ?? 0, solids: start.solids ?? 0, reused: { ...reused }, pageMs: start.pageMs ?? null, blur: !!start.blurs, deleted: !!start.deleted, pictures: start.pictures, hidden };
    },
    pages(count, coveredCount) { total = count; covered = coveredCount; done = 0; sign(); },
    reused(marks) {
      const blurs = marks.filter(({ type }) => type === 'blur' || type === 'blurStroke').length;
      reused.covered += 1;
      reused.blurs += blurs;
      reused.solids += marks.length - blurs;
    },
    page(count) { done = count; current_drawing = {}; sign(); },
    facts() {
      const t = now();
      return {
        phase: current,
        progress_pct: total > 0 ? Math.round((done / total) * 100) : 0,
        silent_ms: t - lastSign,
        // The document's own count until the export has read it, so a stall while opening says it too.
        pages: known(total || start.pages),
        ...(total > 0 ? { covered_pages: covered } : {}),
        bytes: start.bytes,
        elements: start.elements,
        pictures: start.pictures,
        ...current_drawing,
      };
    },
  };
}
