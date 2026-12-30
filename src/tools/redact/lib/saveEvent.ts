/**
 * Every copy Redact makes, fast or slow: how long it took and what there was to do, in bands, so a slow save can be read beside
 * the fast ones like it. `reportSlowSave` says more, but only about the slow ones. The fields are in docs/maintenance-telemetry.md.
 */
import { sendToSink } from '#lib/telemetry/analyticsSink.ts';
import { deviceLimits } from '#lib/telemetry/deviceLimits.ts';
import { memoryBand, pageBand, sizeBand } from '#lib/telemetry/factBands.ts';
import type { SaveTimings } from './exportTrace.ts';
import { saveSteps, stageBand } from './slowSave.ts';

/** @testSeam */
export const MAX_SAVE_EVENTS = 30;
let sent = 0;

/** @testSeam */
export function resetSaveEventsForTests(): void {
  sent = 0;
}

/** Sends one made copy by beacon, a PDF once it is checked and a picture, which has no check, as it is, in the background; never throws and never more than the page's cap. */
export function reportSave(save: SaveTimings, checkMs: number, memory = deviceLimits.memory_gb): void {
  try {
    if (sent >= MAX_SAVE_EVENTS) return;
    const { total, slowest } = saveSteps(save, checkMs);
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
    };
    if (sendToSink({ name: 'tool_save', properties })) sent += 1;
  } catch {
    // expected: analytics must never alter the document workflow
  }
}
