/**
 * How long a save will take, before it starts, and whether that is long enough to draw its pages ahead (PDK-300). Pure, and
 * without a number of its own: they are all in preWarmPolicy.ts. hooks/useDrawAhead.ts draws by it, and each save reports what
 * was predicted beside what it took (saveEvent.ts).
 */
import type { DeviceClass, PreWarmPolicy } from './preWarmPolicy.ts';

/** What there is to do. */
export interface SaveFacts {
  /** Pages in the file. */
  pages: number;
  /** Pages that become pictures. */
  covered: number;
  blurs: number;
  /** Blackouts and whiteouts. */
  solids: number;
}

/** What is known of this computer's speed; the last save says most. */
export interface Measured {
  lastSave?: { facts: SaveFacts; tookMs: number };
  /** What a page on screen took to draw, from `pageMs`. */
  pageMs?: number | null;
}

/** What the prediction's speed came from. */
type SpeedFrom = 'last_save' | 'page' | 'typical';

function typicalWait({ pages, covered, blurs, solids }: SaveFacts, { typicalMs }: PreWarmPolicy): number {
  return typicalMs.save + pages * typicalMs.filePage + covered * typicalMs.coveredPage + blurs * typicalMs.blur + solids * typicalMs.solid;
}

function speedOf({ lastSave, pageMs }: Measured, policy: PreWarmPolicy): { times: number; from: SpeedFrom } {
  const { typicalPageMs, slowest, fastest } = policy.speed;
  const within = (times: number) => Math.min(slowest, Math.max(fastest, times));
  if (lastSave) return { times: within(lastSave.tookMs / typicalWait(lastSave.facts, policy)), from: 'last_save' };
  if (pageMs && typicalPageMs) return { times: within(pageMs / typicalPageMs), from: 'page' };
  return { times: 1, from: 'typical' };
}

export function predictWait(facts: SaveFacts, measured: Measured, policy: PreWarmPolicy): { ms: number; from: SpeedFrom } {
  const { times, from } = speedOf(measured, policy);
  return { ms: typicalWait(facts, policy) * times, from };
}

/** `yes`, or why not: there is `nothing` to draw, since no page becomes a picture or every one was used again; the wait is `short`; or the `device` is one the policy leaves alone. */
type PreWarm = 'yes' | 'nothing' | 'short' | 'device';

export function decidePreWarm(waitMs: number, { covered }: SaveFacts, device: DeviceClass, policy: PreWarmPolicy): PreWarm {
  if (covered === 0) return 'nothing';
  if (waitMs <= policy.startAboveMs) return 'short';
  return policy.devices.includes(device) ? 'yes' : 'device';
}

export interface DrawnPage { startedAt: number; endedAt: number }

/**
 * What one page took to draw, or null when none was. Pages are drawn side by side, so each one's own time holds the others'
 * too: this is the time anything was being drawn, shared between them.
 */
export function pageMs(drawn: readonly DrawnPage[]): number | null {
  if (drawn.length === 0) return null;
  let busy = 0;
  let until = -Infinity;
  for (const { startedAt, endedAt } of [...drawn].sort((a, b) => a.startedAt - b.startedAt)) {
    busy += Math.max(0, endedAt - Math.max(startedAt, until));
    until = Math.max(until, endedAt);
  }
  return busy / drawn.length;
}
