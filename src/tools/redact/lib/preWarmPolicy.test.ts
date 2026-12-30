import { describe, expect, it } from 'vitest';
import { PRE_WARM_POLICY as POLICY, type DeviceClass } from './preWarmPolicy.ts';
import { decidePreWarm, predictWait, type SaveFacts } from './predictedWait.ts';

/** What counts as a wait, and where, whatever the policy says: moving its own line must never improve its score. */
const SLOW_MS = 4000;
const SCORED_ON: readonly DeviceClass[] = ['desktop'];

/**
 * Saves seen in production, which the policy is scored against. Tuned together with the policy: docs/redact-predicted-wait.md says
 * how. A count here is never the real one: analytics gives a band, and the row takes the end of it that is hardest on the policy, the
 * fewest pages and marks for a slow save and the most for a quick one. Nothing in a row can tell a person or a file apart.
 */
interface SeenSave {
  what: string;
  seen: string;
  build: string;
  device: DeviceClass;
  facts: SaveFacts;
  /** The save before this one in the same page load, when there was one. */
  before?: { facts: SaveFacts; tookMs: number };
  /** The band it reported: above the first, up to the second. */
  took: [aboveMs: number, upToMs: number];
}

const scans: SaveFacts = { pages: 2, covered: 2, blurs: 11, solids: 0 };

const SEEN_SAVES: readonly SeenSave[] = [
  { what: 'a long file, nearly every page covered, hundreds of blurs', seen: '2026-12-30', build: 'bbe05b3', device: 'desktop', facts: { pages: 51, covered: 51, blurs: 800, solids: 0 }, took: [10_000, 30_000] },
  { what: 'a file of 21 to 30 pages, all covered, hundreds of blurs', seen: '2026-12-30', build: 'bbe05b3', device: 'desktop', facts: { pages: 21, covered: 21, blurs: 300, solids: 0 }, took: [4000, 10_000] },
  { what: 'a file of 11 to 20 scanned pages', seen: '2026-12-29', build: 'f510a53', device: 'desktop', facts: { pages: 11, covered: 11, blurs: 31, solids: 0 }, took: [4000, 10_000] },
  { what: 'a short file on a computer with 2 cores', seen: '2026-12-30', build: 'f510a53', device: 'desktop', facts: { pages: 2, covered: 2, blurs: 2, solids: 0 }, took: [4000, 10_000] },
  { what: 'the same again after a reload', seen: '2026-12-30', build: 'f510a53', device: 'desktop', facts: { pages: 2, covered: 2, blurs: 2, solids: 0 }, took: [4000, 10_000] },
  { what: 'a short file, most likely scans, on a slower computer', seen: '2026-12-30', build: 'bbe05b3', device: 'desktop', facts: scans, took: [4000, 10_000] },
  { what: 'that file saved again', seen: '2026-12-30', build: 'bbe05b3', device: 'desktop', facts: scans, before: { facts: scans, tookMs: 6000 }, took: [4000, 10_000] },
  { what: 'one page with a few blurs, the everyday save', seen: '2026-12-30', build: 'bbe05b3', device: 'desktop', facts: { pages: 1, covered: 1, blurs: 10, solids: 0 }, took: [250, 1000] },
  { what: 'a short file with up to 20 blurs', seen: '2026-12-30', build: 'fdea82f', device: 'desktop', facts: { pages: 10, covered: 10, blurs: 20, solids: 0 }, took: [250, 1000] },
  { what: 'a short file with over 50 solid boxes', seen: '2026-12-30', build: 'fdea82f', device: 'desktop', facts: { pages: 10, covered: 10, blurs: 0, solids: 200 }, took: [250, 1000] },
  { what: 'a long file with few pages covered', seen: '2026-12-30', build: 'b1b10bd', device: 'desktop', facts: { pages: 200, covered: 10, blurs: 0, solids: 20 }, took: [250, 1000] },
  { what: 'a short file on a computer with 4 GB', seen: '2026-12-30', build: 'f5e21ef', device: 'desktop', facts: { pages: 10, covered: 10, blurs: 0, solids: 10 }, took: [2500, 4000] },
  { what: 'one page on a phone', seen: '2026-12-30', build: 'bbe05b3', device: 'phone', facts: { pages: 1, covered: 1, blurs: 1, solids: 0 }, took: [1000, 2500] },
];

/**
 * How many of them the policy gets wrong, exactly. A number goes down when the policy improves, and up only together with
 * new rows that explain it. `missed`: they waited and nothing would have been drawn ahead. `wasted`: they would not have waited.
 */
const WRONG = { missed: 4, wasted: 0 };

const decided = ({ facts, before, device }: SeenSave) => decidePreWarm(predictWait(facts, { lastSave: before }, POLICY).ms, facts, device, POLICY);
const names = (saves: readonly SeenSave[]) => saves.map(({ what }) => what);

// The numbers themselves are free to change: these say what any set of them must still do.
describe('the pre-warm policy', () => {
  it('holds numbers a prediction can be made with', () => {
    const { save, filePage, coveredPage, blur, solid } = POLICY.typicalMs;
    for (const ms of [save, filePage, coveredPage, blur, solid, POLICY.speed.pagesKept]) expect(ms).toBeGreaterThan(0);
    expect(Number.isInteger(POLICY.version)).toBe(true);
    expect(POLICY.speed.fastest).toBeLessThanOrEqual(1);
    expect(POLICY.speed.slowest).toBeGreaterThanOrEqual(1);
  });

  it('leaves the everyday save alone', () => {
    const facts = { pages: 1, covered: 1, blurs: 5, solids: 5 };
    expect(decidePreWarm(predictWait(facts, {}, POLICY).ms, facts, 'desktop', POLICY)).toBe('short');
  });

  it('misses as many of the slow saves seen in production as agreed', () => {
    const missed = SEEN_SAVES.filter((save) => SCORED_ON.includes(save.device) && save.took[0] >= SLOW_MS && decided(save) !== 'yes');
    expect(names(missed), 'slow saves nothing would be drawn ahead for').toHaveLength(WRONG.missed);
  });

  it('draws ahead for as many of the quick ones as agreed', () => {
    const wasted = SEEN_SAVES.filter((save) => save.took[1] <= SLOW_MS && decided(save) === 'yes');
    expect(names(wasted), 'quick saves pages would be drawn ahead for').toHaveLength(WRONG.wasted);
  });
});
