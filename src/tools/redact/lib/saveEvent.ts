/**
 * Every copy Redact makes, fast or slow: how long it took and what there was to do, in bands, so a slow save can be read beside
 * the fast ones like it, and how long the policy in preWarmPolicy.ts said it would take (PDK-300). `reportSlowSave` says more, but only about the slow ones. The fields are in docs/maintenance-telemetry.md.
 */
import { sendToSink } from '#lib/telemetry/analyticsSink.ts';
import { deviceFor } from '#lib/telemetry/clientBuckets.ts';
import { deviceLimits } from '#lib/telemetry/deviceLimits.ts';
import { memoryBand, pageBand, sizeBand } from '#lib/telemetry/factBands.ts';
import type { ExportTrace, SaveTimings } from './exportTrace.ts';
import { PRE_WARM_POLICY } from './preWarmPolicy.ts';
import { computerSpeed } from './computerSpeed.ts';
import { decidePreWarm, predictWait, type Measured, type SaveFacts } from './predictedWait.ts';
import { saveBreakdown } from './saveBreakdown.ts';
import { saveSteps, SLOW_MS, stageBand } from './slowSave.ts';
import { drawnPageMs } from './pageClock.ts';
import { workAhead } from './workAhead.ts';

/** @testSeam */
export const MAX_SAVE_EVENTS = 30;
let sent = 0;
/** Saves finished, failed or late in this page load. */
let saves = 0;
let lastSave: Measured['lastSave'];

/** Finer than a step's bands: most pages take well under a quarter of a second. */
const PAGE_BANDS = [25, 50, 100, 200, 400, 800, 1600];
const pageMsBand = (ms: number) => {
  const upTo = PAGE_BANDS.find((band) => ms <= band);
  return upTo ? `le${upTo}ms` : 'gt1600ms';
};

/** As the event itself says it (analyticsSink.ts). */
const deviceClass = () => deviceFor(
  typeof screen === 'object' ? Math.min(screen.width, screen.height) : 0,
  typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches,
);

/** Whether pages should be drawn ahead for a save like this one, were it made now (hooks/useDrawAhead.ts). */
export const preWarmNow = (facts: SaveFacts) =>
  decidePreWarm(predictWait(facts, { lastSave, pageMs: drawnPageMs() }, PRE_WARM_POLICY).ms, facts, deviceClass(), PRE_WARM_POLICY);

/** What the policy would have said just before this save. */
function prediction(facts: SaveFacts, pageMs: number | null) {
  const { ms, from } = predictWait(facts, { lastSave, pageMs }, PRE_WARM_POLICY);
  return {
    policy: PRE_WARM_POLICY.version,
    predicted: stageBand(ms),
    predicted_from: from,
    pre_warm: decidePreWarm(ms, facts, deviceClass(), PRE_WARM_POLICY),
    ...(pageMs === null ? {} : { page_ms: pageMsBand(pageMs) }),
  };
}

/** @testSeam */
export function resetSaveEventsForTests(): void {
  sent = 0;
  saves = 0;
  computerAsked = false;
  lastSave = undefined;
}

/** Once the save is over, and once in a page load: it takes the computer a moment, and a slow save has waited enough. */
const AFTER_THE_FILE_MS = 1500;
let computerAsked = false;
function tellComputer(): void {
  if (computerAsked) return;
  computerAsked = true;
  setTimeout(() => sendToSink({ name: 'tool_save_computer', properties: { tool: 'redact', ...computerSpeed() } }), AFTER_THE_FILE_MS);
}

/** Sends one made copy by beacon, a PDF once it is checked and a picture, which has no check, as it is, in the background; never throws and never more than the page's cap. */
export function reportSave(save: SaveTimings, checkMs: number, memory = deviceLimits.memory_gb): void {
  try {
    if (sent >= MAX_SAVE_EVENTS) return;
    saves += 1;
    const { total, slowest } = saveSteps(save, checkMs);
    // Only what had to be drawn: a page used again costs nothing (PDK-301). One drawn ahead counts, so the prediction is the wait without it.
    const { covered, blurs, solids } = save.reused;
    const facts = { pages: save.pages, covered: save.covered - covered, blurs: save.blurs - blurs, solids: save.solids - solids };
    const predicted = prediction(facts, save.pageMs);
    // Only what says how fast the computer is: not a tab out of view, not deletions, which have no part in `facts`, not one that used
    // pictures again or found them drawn ahead, and not the wait for the export code, which comes once.
    if (!save.hidden && !save.deleted && covered + save.ahead.covered === 0) lastSave = { facts, tookMs: total - (save.ms.load ?? 0) };
    const properties = {
      tool: 'redact',
      took: stageBand(total),
      slowest,
      size: sizeBand(save.bytes),
      pages: pageBand(save.pages),
      marked_pages: pageBand(save.marked),
      elements: pageBand(save.boxes),
      ...(memory ? { memory: memoryBand(memory) } : {}),
      blur: save.blur,
      deleted: save.deleted,
      hidden: save.hidden,
      reused_pages: pageBand(covered),
      ...(save.ahead.covered > 0 ? { ahead_used: pageBand(save.ahead.covered) } : {}),
      ...workAhead(),
      ...predicted,
      ...(total > SLOW_MS ? { nth: saves, breakdown: saveBreakdown(save, checkMs) } : {}),
    };
    if (sendToSink({ name: 'tool_save', properties })) sent += 1;
    if (total > SLOW_MS) tellComputer();
  } catch {
    // expected: analytics must never alter the document workflow
  }
}

/** A save that failed, or is still going after a minute: where its time went until now. Its error is a report of its own. */
export function reportUnfinishedSave(trace: ExportTrace, how: 'failed' | 'late'): void {
  try {
    if (sent >= MAX_SAVE_EVENTS) return;
    const now = trace.soFar();
    // A copy that was made and checked is counted already; what failed was passing it on.
    if (!now) return;
    const { save, checkMs } = now;
    // One that is late still ends, and is counted then.
    if (how === 'failed') saves += 1;
    const properties = { tool: 'redact', how, at: checkMs > 0 ? 'check' : trace.facts().phase, nth: how === 'late' ? saves + 1 : saves, hidden: save.hidden, breakdown: saveBreakdown(save, checkMs) };
    if (sendToSink({ name: 'tool_save_unfinished', properties })) sent += 1;
    // Never in the middle of a save.
    if (how === 'failed') tellComputer();
  } catch {
    // expected: analytics must never alter the document workflow
  }
}
