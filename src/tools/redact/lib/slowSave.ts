/**
 * A save that finished but took long, reported like a failure so the name alone says which step was slow.
 * memory_gb, cores, browser_version, build and device, OS and browser already travel on every report.
 */
import { CodeError, DocumentError, type DocumentFacts } from '#lib/telemetry/diagnosedError.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { known } from '#lib/telemetry/failed.ts';
import type { SaveStage, SaveTimings } from './exportTrace.ts';

const SLOW_MS = 4000;

const STAGE_BANDS: [upTo: number, band: string][] = [[250, 'le250ms'], [1000, 'le1s'], [2500, 'le2.5s'], [4000, 'le4s'], [10_000, 'le10s'], [30_000, 'le30s'], [60_000, 'le60s']];
/** A closed band for one step of a save, in milliseconds; upper bounds included. */
const stageBand = (ms: number) => STAGE_BANDS.find(([upTo]) => ms <= upTo)?.[1] ?? 'gt60s';

class RedactCodeLoadSlow extends CodeError {
  constructor(facts: DocumentFacts) {
    super('RedactCodeLoadSlow', 'a redact save was slow, mostly loading the export code', { ...facts, asset: 'export_code' });
  }
}

class RedactOpenSlow extends DocumentError {
  constructor(facts: DocumentFacts) {
    super('RedactOpenSlow', 'a redact save was slow, mostly opening the file', facts);
  }
}

class RedactDrawSlow extends DocumentError {
  constructor(facts: DocumentFacts) {
    super('RedactDrawSlow', 'a redact save was slow, mostly drawing the pages', facts);
  }
}

class RedactEncodeSlow extends DocumentError {
  constructor(facts: DocumentFacts) {
    super('RedactEncodeSlow', 'a redact save was slow, mostly encoding the page pictures', facts);
  }
}

class RedactWriteSlow extends DocumentError {
  constructor(facts: DocumentFacts) {
    super('RedactWriteSlow', 'a redact save was slow, mostly writing the new file', facts);
  }
}

class RedactCheckSlow extends DocumentError {
  constructor(facts: DocumentFacts) {
    super('RedactCheckSlow', 'a redact save was slow, mostly checking the saved copy', facts);
  }
}

const SLOWEST = { load: RedactCodeLoadSlow, open: RedactOpenSlow, draw: RedactDrawSlow, finish: RedactWriteSlow, check: RedactCheckSlow };

/** Reports a made and checked copy that took over 4 seconds, unless the tab was hidden during it. */
export function reportSlowSave(save: SaveTimings, checkMs: number): void {
  const ms: Partial<Record<SaveStage | 'check', number>> = { ...save.ms, check: checkMs };
  const steps = ['load', 'open', 'draw', 'finish', 'check'] as const;
  // Render, pixels, encode and blur are part of draw, so they are never added to the total.
  const total = steps.reduce((sum, step) => sum + (ms[step] ?? 0), 0);
  if (total <= SLOW_MS || save.hidden) return;
  const slowest = steps.reduce((worst, step) => ((ms[step] ?? 0) > (ms[worst] ?? 0) ? step : worst));
  const Slow = slowest === 'draw' && (ms.encode ?? 0) > (ms.draw ?? 0) / 2 ? RedactEncodeSlow : SLOWEST[slowest];
  // What is left of the drawing once its timed parts are taken out: opening each page and painting the boxes and colours.
  // Embedding the pictures is in it only on the pictures-only path; on the normal PDF path that is in t_finish.
  const other = ms.draw === undefined || ms.render === undefined ? undefined
    : ms.draw - ms.render - (ms.pixels ?? 0) - (ms.encode ?? 0) - (ms.blur ?? 0);
  reportError('redact', new Slow({
    t_total: stageBand(total),
    ...Object.fromEntries((['load', 'open', 'draw', 'render', 'pixels', 'pixels_first', 'encode', 'blur', 'finish', 'check', 'check_original', 'check_saved', 'check_match', 'check_sight'] as const)
      .flatMap((step) => (ms[step] === undefined ? [] : [[`t_${step}`, stageBand(ms[step])]]))),
    ...(other === undefined ? {} : { t_other: stageBand(other) }),
    bytes: save.bytes,
    pages: known(save.pages),
    covered_pages: save.covered,
    ...(save.canvasMp > 0 ? { canvas_mp: save.canvasMp } : {}),
    // Whole megapixels. Left out when loading our code was the slowest: it says nothing there, and that report is at the cap on facts.
    ...(save.blurMp > 0 && slowest !== 'load' ? { blur_mp: save.blurMp } : {}),
    elements: save.boxes,
    pictures: save.pictures,
    has_delete: save.deleted,
  }), 'slow_save');
}
