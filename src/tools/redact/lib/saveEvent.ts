/**
 * Every copy Redact makes, fast or slow: how long it took and what there was to do, in bands, so a slow save can be read beside
 * the fast ones like it, and how long the policy in preWarmPolicy.ts said it would take (PDK-300). `reportSlowSave` says more, but only about the slow ones. The fields are in docs/maintenance-telemetry.md.
 */
import { sendToSink } from '#lib/telemetry/analyticsSink.ts';
import { deviceFor } from '#lib/telemetry/clientBuckets.ts';
import { deviceLimits } from '#lib/telemetry/deviceLimits.ts';
import { memoryBand, pageBand, sizeBand } from '#lib/telemetry/factBands.ts';
import type { SaveTimings } from './exportTrace.ts';
import { PRE_WARM_POLICY } from './preWarmPolicy.ts';
import { decidePreWarm, predictWait, type Measured, type SaveFacts } from './predictedWait.ts';
import { saveSteps, stageBand } from './slowSave.ts';

/** @testSeam */
export const MAX_SAVE_EVENTS = 30;
let sent = 0;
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
  lastSave = undefined;
}

/** Sends one made copy by beacon, a PDF once it is checked and a picture, which has no check, as it is, in the background; never throws and never more than the page's cap. */
export function reportSave(save: SaveTimings, checkMs: number, memory = deviceLimits.memory_gb): void {
  try {
    if (sent >= MAX_SAVE_EVENTS) return;
    const { total, slowest } = saveSteps(save, checkMs);
    // Only what had to be drawn: a page used again costs nothing (PDK-301).
    const { covered, blurs, solids } = save.reused;
    const facts = { pages: save.pages, covered: save.covered - covered, blurs: save.blurs - blurs, solids: save.solids - solids };
    const predicted = prediction(facts, save.pageMs);
    // Only what says how fast the computer is: not a tab out of view, not deletions, which have no part in `facts`, not one that used
    // pictures again, and not the wait for the export code, which comes once.
    if (!save.hidden && !save.deleted && covered === 0) lastSave = { facts, tookMs: total - (save.ms.load ?? 0) };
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
      ...predicted,
    };
    if (sendToSink({ name: 'tool_save', properties })) sent += 1;
  } catch {
    // expected: analytics must never alter the document workflow
  }
}
