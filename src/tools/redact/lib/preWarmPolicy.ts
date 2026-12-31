import type { ClientBuckets } from '#lib/telemetry/clientBuckets.ts';

export type DeviceClass = ClientBuckets['device'];

/**
 * Every number behind the predicted wait of a save (PDK-300), apart from the code that uses them (predictedWait.ts) so they
 * can follow what production shows. Changing one is a change to this file, a higher `version`, and the saves it is
 * scored against (preWarmPolicy.test.ts). How: docs/redact-predicted-wait.md. Data only: no logic, no import that runs.
 */
export interface PreWarmPolicy {
  /** Sent with every save, so two sets of numbers can be told apart in the analytics. */
  version: number;
  /** A save predicted to take longer than this is worth drawing pages ahead for. */
  startAboveMs: number;
  /** Where that may happen at all. */
  devices: readonly DeviceClass[];
  /** What each part of a save takes on a typical computer. */
  typicalMs: {
    /** Any save, whatever is in it. */
    save: number;
    /** Each page of the file, covered or not: written to the copy and read by the check. */
    filePage: number;
    /** Each page turned into a picture. */
    coveredPage: number;
    blur: number;
    solid: number;
  };
  /** How much slower or faster than typical this computer, with this file, may be taken to be. */
  speed: {
    /** What drawing one page on screen takes on a typical computer; null until `page_ms` says, and then it is not used. */
    typicalPageMs: number | null;
    slowest: number;
    fastest: number;
    /** How many of the pages last drawn on screen count. */
    pagesKept: number;
  };
  /** The drawing itself (hooks/useDrawAhead.ts). It has no part in the prediction. */
  ahead: {
    /** How long the person must have left the page alone before a page is drawn, and before it goes on after a touch. */
    quietMs: number;
  };
}

/**
 * Version 1, 2026-12-30. `typicalMs` fits two long saves of that day (about 20 s and 7 s), and quick saves of long files with
 * few pages covered. `startAboveMs` is what a slow save already is (slowSave.ts): 89% of saves since 21 December were under it.
 * The numbers under `speed` and `ahead` are guesses.
 */
export const PRE_WARM_POLICY: PreWarmPolicy = {
  version: 1,
  startAboveMs: 4000,
  devices: ['desktop'],
  typicalMs: { save: 200, filePage: 5, coveredPage: 90, blur: 11, solid: 1 },
  speed: { typicalPageMs: null, slowest: 8, fastest: 0.25, pagesKept: 20 },
  ahead: { quietMs: 1500 },
};
