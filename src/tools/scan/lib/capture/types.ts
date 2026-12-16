// The contract of the live-capture decision logic (docs/scan-next.md, SCAN-07):
// frame observations in, at most one "capture" event out. Pure: no DOM, no timers.
import type { Quad } from '#lib/pageEnhance/quad.ts';

/** One analysed camera frame. */
export interface FrameObservation {
  /** ms, monotonic, supplied by the caller. */
  t: number;
  /** Normalized; null = no page. */
  quad: Quad | null;
  /** 0..1. */
  confidence: number;
  /** Laplacian variance inside the quad. */
  sharpness: number;
  /** Normalized quad area, 0..1. */
  area: number;
  /** 16 hex chars, 64-bit average hash of the page flattened through its quad (the whole frame without one). */
  hash: string;
  /** How much the page's hash cells spread (hash.ts pageLook): under `plainDetail` the page is too plain to be told by
   * its hash and is told by where it lies (SCAN-23). Absent counts as a page with detail. */
  detail?: number;
  /** focusMeasure of the centre crop; 0 when there is no crop. */
  focus: number;
  // The guidance's signals (SCAN-24, lib/capture/pageSignals.ts). Optional: a recorded sequence without them gets the
  // plain hints. The capture machine reads `keystone` (the auto shutter waits for a page seen steeply); an observation
  // without it counts as not steep.
  /** 0..1, how far the page's border steps in brightness from what it lies on; absent without a page or a view past it. */
  contrast?: number;
  /** 0..1, the shorter over the longer of each pair of opposite sides, the smaller pair; 1 is seen straight on. */
  keystone?: number;
  /** Paper carries on past a side of the found quad to the frame's edge (runsOff): the page is cut off though no corner is
   * near the edge. Absent counts as not cut off; false for a page found by faint edges. The shutter waits, the hint says fit. */
  cutOff?: boolean;
  /** 0..1, the 20th-percentile brightness of the whole frame: high when nothing dark is in view. */
  light?: number;
}

/** `duplicate` (SCAN-23): a page that matches one already taken is in view; nothing fires until it changes. */
export type CapturePhase = 'searching' | 'locked' | 'holding' | 'waitingForChange' | 'duplicate';

export interface CaptureState {
  phase: CapturePhase;
  /** Corners smoothed across frames; null when no page is being followed. */
  smoothed: Quad | null;
  /** When the current still-and-sharp stretch began; null when not holding. */
  holdSince: number | null;
  /** Hash of the page taken last; the same page is not taken twice. */
  lastCaptureHash: string | null;
  /** Hashes of every page taken in this camera session, oldest first, bounded (SCAN-23): a frame matching
   * any of them never fires. Optional so a state written before SCAN-23 still reads; absent = none taken. */
  takenHashes?: readonly string[];
  /** Where each plain page taken lay (SCAN-23), by its hash, oldest first, bounded: a plain page found again near one of
   * these, its hash still among `takenHashes`, is taken already whatever its hash reads now. Absent = none. */
  plainPlaces?: readonly PlainPlace[];
  /** t of the previous frame, to spot dropped frames. */
  lastT: number | null;
  /** The previous frame's raw quad, to measure jitter. */
  prevQuad: Quad | null;
  /** Since when the page has been missing (waitingForChange and duplicate only). */
  lostSince: number | null;
  /** The focus at the start of the settle window; null when not holding. */
  focusAnchor: number | null;
  /** Since when focus has been settled in this hold; null when not holding. */
  settledSince: number | null;
}

/** A plain page taken, and the corners it was taken at. */
export interface PlainPlace {
  hash: string;
  quad: Quad;
}

/** First guesses, to be tuned on recorded sequences (SCAN-05). */
export interface CaptureParams {
  /** Lowest detector confidence that counts as a page. */
  minConfidence: number;
  /** Smallest normalized quad area worth taking. */
  minArea: number;
  /** Lowest Laplacian variance that counts as in focus. */
  minSharpness: number;
  /** How long the page must stay still and sharp before the shot. */
  holdMs: number;
  /** A frame's focus must stay within this fraction of the hold's best, and not improve past it, to count as settled. */
  settleRatio: number;
  /** How long focus must stay settled before the shot. */
  settleMs: number;
  /** Largest corner movement (normalized, per frame) that still counts as still. */
  jitterThreshold: number;
  /** A corner farther than this from its smoothed place is a new page position: smoothing and hold restart. */
  jumpThreshold: number;
  /** Weight of the newest frame in the per-corner moving average, 0..1. */
  smoothingAlpha: number;
  /** A gap between frames longer than this interrupts the hold. */
  maxGapMs: number;
  /** The page must be missing this long to re-arm after a shot. */
  leaveMs: number;
  /** A corner this close to the frame's edge (normalized) is cut off: the auto shutter waits (the hint says fit). */
  edgeMargin: number;
  /** A keystone under this is a page seen too steeply: the auto shutter waits (the hint says flatter). */
  minKeystone: number;
  /** A hash more than this many bits away from every page taken is a different page. */
  changeDistance: number;
  /** A page whose `detail` is under this is plain: its hash follows the light, so it is told by where it lies. */
  plainDetail: number;
  /** A page found where a plain page was taken stays plain up to this detail, so a light that lifts a plain page's
   * detail a little does not flip it back to the hash rule. */
  plainDetailHeld: number;
  /** A plain page whose every corner is within this (normalized) of a plain page taken lies in the same place. */
  samePlace: number;
}

export const DEFAULT_CAPTURE_PARAMS: CaptureParams = {
  minConfidence: 0.6,
  minArea: 0.2,
  minSharpness: 100,
  holdMs: 800,
  settleRatio: 0.8,
  settleMs: 400,
  jitterThreshold: 0.01,
  jumpThreshold: 0.12,
  smoothingAlpha: 0.5,
  maxGapMs: 250,
  leaveMs: 800,
  changeDistance: 12,
  // Measured (hash.test.ts): a real blank form 0.02, drawn grid forms 0.04, dense text 0.10, text with a figure 0.18+.
  plainDetail: 0.06,
  // Halfway to dense text's 0.10.
  plainDetailHeld: 0.08,
  // A tenth of the frame: the page lifted and put back, or the phone drifting in the hand, stays the same place; a
  // first guess for the phone check.
  samePlace: 0.1,
  // 2% is 6 px of the 320 px analysis frame. A found page fully inside at 3% reads 0.028 at the nearest; a cut-off
  // page is usually not found at all (guidance's edgeMemoryMs covers that).
  edgeMargin: 0.02,
  // Under 0.6 the far side has under 60% of the near side's pixels: about 20 degrees of tilt with the page filling
  // the frame, 35 with it at half. A slightly tilted phone (0.75 to 0.95) is left alone.
  minKeystone: 0.6,
};

/** capture = the smoothed quad to take, on the one frame that fires; null otherwise. */
export interface CaptureStep {
  state: CaptureState;
  capture: Quad | null;
}
