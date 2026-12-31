import { describe, expect, it } from 'vitest';
import { decidePreWarm, pageMs, predictWait, type SaveFacts } from './predictedWait.ts';
import type { PreWarmPolicy } from './preWarmPolicy.ts';

// Numbers of its own, so tuning the real policy never breaks a test of the function.
const POLICY: PreWarmPolicy = {
  version: 7,
  startAboveMs: 4000,
  devices: ['desktop'],
  typicalMs: { save: 100, filePage: 10, coveredPage: 1000, blur: 50, solid: 5 },
  speed: { typicalPageMs: 100, slowest: 5, fastest: 0.5, pagesKept: 20 },
  ahead: { quietMs: 1000 },
};
const facts = (rest: Partial<SaveFacts> = {}): SaveFacts => ({ pages: 10, covered: 2, blurs: 4, solids: 2, ...rest });

describe('predictWait', () => {
  it('adds up the file, its covered pages and its marks for a typical computer', () => {
    expect(predictWait(facts(), {}, POLICY)).toEqual({ ms: 100 + 100 + 2000 + 200 + 10, from: 'typical' });
  });

  it('follows how fast this computer drew the pages on screen', () => {
    expect(predictWait(facts(), { pageMs: 200 }, POLICY)).toEqual({ ms: 4820, from: 'page' });
  });

  it('leaves the pages on screen out until the policy says what is typical for them', () => {
    expect(predictWait(facts(), { pageMs: 200 }, { ...POLICY, speed: { ...POLICY.speed, typicalPageMs: null } }).from).toBe('typical');
  });

  it('trusts a real save here over the pages on screen', () => {
    expect(predictWait(facts(), { pageMs: 50, lastSave: { facts: facts(), tookMs: 7230 } }, POLICY)).toEqual({ ms: 7230, from: 'last_save' });
  });

  it('keeps one odd measurement from running away with the prediction', () => {
    expect(predictWait(facts(), { pageMs: 100_000 }, POLICY).ms).toBe(2410 * 5);
    expect(predictWait(facts(), { pageMs: 1 }, POLICY).ms).toBe(2410 * 0.5);
  });
});

describe('decidePreWarm', () => {
  it.each([
    ['just past the line', 4001, 'desktop', 'yes'],
    ['at the line', 4000, 'desktop', 'short'],
    ['a long wait on a device the policy leaves alone', 9000, 'phone', 'device'],
  ] as const)('%s', (_, ms, device, decision) => {
    expect(decidePreWarm(ms, facts(), device, POLICY)).toBe(decision);
  });

  it('has nothing to draw ahead when no page becomes a picture, however long the file', () => {
    expect(decidePreWarm(60_000, facts({ covered: 0, blurs: 0, solids: 0 }), 'desktop', POLICY)).toBe('nothing');
  });
});

describe('pageMs', () => {
  it('is null until a page was drawn', () => {
    expect(pageMs([])).toBeNull();
  });

  it('counts the time pages were drawn side by side once', () => {
    expect(pageMs([{ startedAt: 0, endedAt: 300 }, { startedAt: 0, endedAt: 200 }, { startedAt: 100, endedAt: 300 }])).toBe(100);
  });

  it('leaves out the time nothing was being drawn', () => {
    expect(pageMs([{ startedAt: 5000, endedAt: 5100 }, { startedAt: 0, endedAt: 100 }])).toBe(100);
  });
});
