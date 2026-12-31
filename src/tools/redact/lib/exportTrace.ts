import type { Facts } from '#lib/telemetry/diagnosedError.ts';
import { known } from '#lib/telemetry/failed.ts';

type ExportPhase = 'import' | 'parse' | 'delete' | 'pdfjs_open' | 'pages' | 'assemble' | 'save';

/** A part of the saved-file check: reading the original, reading the copy, parsing both files for their details and the copy's structure and matching words, looking at the pages. */
export type CheckPart = 'check_original' | 'check_saved' | 'check_match' | 'check_sight'
  /** Opening the copy and looking at its solid boxes, both inside `check_saved`; and reading both files' details, inside `check_match`. */
  | 'check_open' | 'check_boxes' | 'check_details';

/** A timed part of drawing one page; `pause` is letting the browser show the progress. */
export type DrawnPagePart = 'render' | 'pixels' | 'encode' | 'blur' | 'pause';

/** A step of the save that is timed; a `DrawnPagePart` is part of `draw`, a `CheckPart` of the check. */
export type SaveStage = 'load' | 'open' | 'draw' | 'finish' | DrawnPagePart | CheckPart;

type DrawnPage = { ms: number; parts: Partial<Record<DrawnPagePart, number>>; blurs: number; canvasMp: number; imagesMp: number };

/** What one save measured about itself, in raw figures. */
export type SaveTimings = {
  /** Milliseconds per step; a step that did not happen is absent. */
  ms: Partial<Record<SaveStage, number>>;
  /** The same time by the export's own phases, which are finer than its steps. */
  phases: Partial<Record<ExportPhase, number>>;
  /** Each page drawn, in the order drawn, and what it asked for: its blurs, its canvas and the pictures on it, in megapixels. */
  drawn: DrawnPage[];
  /** The page being drawn when a save failed or was still going. */
  unfinished?: DrawnPage;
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
  /** The part that was drawn ahead of this save, which `reused` leaves out. */
  ahead: { covered: number; blurs: number; solids: number };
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
  /** A page whose picture an earlier save made, or that was drawn `ahead`, with these marks: nothing is drawn for it. */
  reused(marks: readonly { type: string }[], ahead: boolean): void;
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
  /** The browser was given this many milliseconds to show the progress (part of the drawing). */
  paused(ms: number): void;
  /** The pictures on the page being drawn, in megapixels. */
  images(mp: number): void;
  /** One part of the check of the copy took this many milliseconds. */
  checked(part: CheckPart, ms: number): void;
  /** The build returned: the last step ends here. */
  built(): void;
  /** How long each step took, and what was saved; stops watching the tab. */
  timings(): SaveTimings;
  /** The same for a save still going or one that failed, up to now, with how long its check has been running; null once its timings were read, as it is over. */
  soFar(): { save: SaveTimings; checkMs: number } | null;
  /** Stops watching the tab and the time, for a run whose timings are never read. */
  close(): void;
};

/** A save still going after this long says where it is, whether it is still made or already checked. */
const LATE_MS = 60_000;

/** A trace of one export. The watchdog owns hidden time (a hidden tab is slowed and may be frozen). */
export function exportTrace(start: { bytes: number; pages: number; elements: number; marked: number; pictures: boolean; blurs?: number; solids?: number; pageMs?: number | null; deleted?: boolean; onLate?: () => void }, now: () => number = () => performance.now()): ExportTrace {
  let current: ExportPhase = 'import';
  let total = 0;
  let covered = 0;
  const reused = { covered: 0, blurs: 0, solids: 0 };
  const drawnAhead = { covered: 0, blurs: 0, solids: 0 };
  let canvasMp = 0;
  let done = 0;
  let current_drawing: Facts = {};
  let lastSign = now();
  const sign = () => { lastSign = now(); };
  const spent: SaveTimings['ms'] = {};
  const phases: SaveTimings['phases'] = {};
  const add = (stage: SaveStage, ms: number) => { spent[stage] = (spent[stage] ?? 0) + ms; };
  const drawn: SaveTimings['drawn'] = [];
  const freshPage = () => ({ parts: {}, blurs: 0, canvasMp: 0, imagesMp: 0 });
  let page: Omit<DrawnPage, 'ms'> = freshPage();
  let pageSince = lastSign;
  const addToPage = (part: DrawnPagePart, ms: number) => {
    add(part, ms);
    page.parts[part] = (page.parts[part] ?? 0) + ms;
  };
  let since = lastSign;
  let building = true;
  let over = false;
  const endStep = () => {
    if (!building) return;
    const t = now();
    add(STAGE_OF[current], t - since);
    phases[current] = (phases[current] ?? 0) + t - since;
    since = t;
  };
  let hidden = globalThis.document?.visibilityState === 'hidden';
  const watch = () => { if (globalThis.document?.visibilityState === 'hidden') hidden = true; };
  globalThis.document?.addEventListener?.('visibilitychange', watch);
  const late = start.onLate && setTimeout(start.onLate, LATE_MS);
  const close = () => {
    clearTimeout(late);
    globalThis.document?.removeEventListener?.('visibilitychange', watch);
  };
  const read = (): SaveTimings => ({ ms: { ...spent }, phases: { ...phases }, drawn: [...drawn], bytes: start.bytes, pages: total || start.pages, covered, canvasMp, boxes: start.elements, marked: start.marked, blurs: start.blurs ?? 0, solids: start.solids ?? 0, reused: { ...reused }, ahead: { ...drawnAhead }, pageMs: start.pageMs ?? null, blur: !!start.blurs, deleted: !!start.deleted, pictures: start.pictures, hidden });
  return {
    phase(phase) { endStep(); current = phase; current_drawing = {}; sign(); pageSince = lastSign; },
    drawing(facts) {
      Object.assign(current_drawing, facts);
      const mp = Math.round((Number(facts.canvas_w ?? 0) * Number(facts.canvas_h ?? 0)) / 1e5) / 10;
      page.canvasMp = Math.max(page.canvasMp, mp);
      canvasMp = Math.max(canvasMp, mp);
    },
    rendered(ms) { addToPage('render', ms); },
    pixelsRead(ms) { addToPage('pixels', ms); },
    encoded(ms) { addToPage('encode', ms); },
    blurred(ms) { addToPage('blur', ms); page.blurs += 1; },
    paused(ms) { addToPage('pause', ms); },
    images(mp) { page.imagesMp = mp; },
    checked(part, ms) { add(part, ms); },
    built() { endStep(); building = false; },
    close,
    timings() { close(); over = true; return read(); },
    soFar() {
      if (over) return null;
      endStep();
      const save = read();
      if (building && current === 'pages') save.unfinished = { ...page, ms: now() - pageSince };
      return { save, checkMs: building ? 0 : now() - since };
    },
    pages(count, coveredCount) { total = count; covered = coveredCount; done = 0; sign(); },
    reused(marks, ahead) {
      const part = ahead ? drawnAhead : reused;
      const blurs = marks.filter(({ type }) => type === 'blur' || type === 'blurStroke').length;
      part.covered += 1;
      part.blurs += blurs;
      part.solids += marks.length - blurs;
    },
    page(count) {
      done = count;
      current_drawing = {};
      sign();
      // Deleting counts its pages here too, and draws none.
      if (page.parts.render !== undefined) drawn.push({ ...page, ms: lastSign - pageSince });
      page = freshPage();
      pageSince = lastSign;
    },
    facts() {
      const t = now();
      return {
        phase: current,
        progress_pct: total > 0 ? Math.round((done / total) * 100) : 0,
        silent_ms: Math.round(t - lastSign),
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
