// The live camera's shutter decision. One frame observation in, the next state and, on the one
// frame that fires, the smoothed quad to take. Pure: no DOM, no timers; time is obs.t.
//
//   searching --good, sharp page--> locked --still--> holding --holdMs AND focus settled settleMs--> FIRE
//   holding/locked --jitter, jump, blur, dropped frame--> locked / searching (hold and settle restart)
//   locked --a corner on the frame's edge, paper running off a side, or the page seen steeply--> locked (unframed: followed, hold restarts)
//   holding stays holding while focus is still rising or has dropped: the settle restarts, the hold does not
//   FIRE --> waitingForChange --page gone leaveMs, or hash differs--> searching (the outline follows the page while it waits)
//   any phase --a page matching one taken this session (SCAN-23)--> duplicate: never fires, hold restarts
//   duplicate --page gone leaveMs, or hash matches no page taken--> searching
// The pages taken are remembered through every reset: one page, one shot, as long as the page stays in the scan.
import type { Point, Quad } from '#lib/pageEnhance/quad.ts';
import { isCutOff } from './framing.ts';
import { hashDistance } from './hash.ts';
import {
  DEFAULT_CAPTURE_PARAMS,
  type CaptureParams,
  type CaptureState,
  type CaptureStep,
  type FrameObservation,
  type PlainPlace,
} from './types.ts';

export const INITIAL_CAPTURE_STATE: CaptureState = {
  phase: 'searching',
  smoothed: null,
  holdSince: null,
  lastCaptureHash: null,
  takenHashes: [],
  plainPlaces: [],
  lastT: null,
  prevQuad: null,
  lostSince: null,
  focusAnchor: null,
  settledSince: null,
};

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const maxCornerDistance = (a: Quad, b: Quad) => Math.max(...a.map((p, i) => dist(p, b[i])));
const blend = (old: Quad, next: Quad, alpha: number): Quad =>
  old.map((p, i) => ({ x: p.x + (next[i].x - p.x) * alpha, y: p.y + (next[i].y - p.y) * alpha })) as Quad;
/** The outline on this frame: it follows the page, and starts over on it after a gap or a jump (`restart`). */
const follow = (state: CaptureState, quad: Quad, t: number, params: CaptureParams) => {
  const dropped = state.lastT !== null && t - state.lastT > params.maxGapMs;
  const jumped = state.smoothed !== null && maxCornerDistance(state.smoothed, quad) > params.jumpThreshold;
  const restart = state.smoothed === null || dropped || jumped;
  return { restart, smoothed: restart ? quad : blend(state.smoothed as Quad, quad, params.smoothingAlpha) };
};

/** How many pages taken in one camera session are remembered; the oldest go first.
 * @testSeam */
export const TAKEN_MEMORY = 50;
const remember = (taken: readonly string[] | undefined, hash: string) =>
  [...(taken ?? []).filter((h) => h !== hash), hash].slice(-TAKEN_MEMORY);
/** Each corner of `a` lies within `within` of some corner of `b`, whichever corner the detector started from. */
const samePlace = (a: Quad, b: Quad, within: number) => a.every((p) => b.some((q) => dist(p, q) <= within));
const isPlain = (seen: Pick<FrameObservation, 'detail'>, params: CaptureParams) =>
  seen.detail !== undefined && seen.detail < params.plainDetail;
/** Plain enough to be the plain page taken there: a looser bar than taking one as plain, so it does not flicker. */
const stillPlain = (seen: Pick<FrameObservation, 'detail'>, params: CaptureParams) =>
  seen.detail !== undefined && seen.detail < params.plainDetailHeld;
/** A plain page taken is remembered by where it lay, beside its hash (SCAN-23). */
const rememberPlace = (places: readonly PlainPlace[] | undefined, hash: string, quad: Quad) =>
  [...(places ?? []).filter((p) => p.hash !== hash), { hash, quad }].slice(-TAKEN_MEMORY);
/** Taken already: its hash is near a page taken, or it is plain and lies where a plain page taken (still in the scan)
 * lay, since a plain page's hash follows the light. */
const alreadyTaken = (state: CaptureState, obs: FrameObservation, params: CaptureParams) => {
  const taken = state.takenHashes ?? [];
  if (taken.some((hash) => hashDistance(obs.hash, hash) <= params.changeDistance)) return true;
  const quad = obs.quad;
  return quad !== null && stillPlain(obs, params)
    && (state.plainPlaces ?? []).some((p) => taken.includes(p.hash) && samePlace(quad, p.quad, params.samePlace));
};

/** The plain page just taken still lies where it was taken: a new hash is the light, not a turned page. */
const stillLies = (state: CaptureState, obs: FrameObservation, params: CaptureParams) => {
  const last = (state.plainPlaces ?? []).find((p) => p.hash === state.lastCaptureHash);
  return last !== undefined && obs.quad !== null && stillPlain(obs, params) && samePlace(obs.quad, last.quad, params.samePlace);
};

/** A fresh search that keeps the pages taken: after the page has been gone leaveMs, or when the camera restarts. */
export function searchAgain(state: CaptureState): CaptureState {
  return { ...INITIAL_CAPTURE_STATE, lastCaptureHash: state.lastCaptureHash, takenHashes: state.takenHashes ?? [], plainPlaces: state.plainPlaces ?? [] };
}

/** Only the pages still in the scan count as taken: one removed or being retaken can be taken again, and one brought
 * back by Undo is taken already. `kept` is their hashes. A wait on any other page ends here, even with the page in
 * view: that page has left the scan, or the machine fired on it while paused and nothing was taken. */
export function keepTaken(state: CaptureState, kept: readonly string[]): CaptureState {
  const takenHashes = kept.slice(-TAKEN_MEMORY);
  const last = state.lastCaptureHash;
  return last !== null && !kept.includes(last) ? searchAgain({ ...state, lastCaptureHash: null, takenHashes }) : { ...state, takenHashes };
}

/** `shoots` false (auto off or paused): a fire still waits for the page to change, but no page was taken, so
 * none is remembered. */
export function stepCapture(
  state: CaptureState,
  obs: FrameObservation,
  params: CaptureParams = DEFAULT_CAPTURE_PARAMS,
  shoots = true,
): CaptureStep {
  const good = obs.quad !== null && obs.confidence >= params.minConfidence && obs.area >= params.minArea;
  const base: CaptureState = { ...state, lastT: obs.t, prevQuad: good ? obs.quad : null };
  let current = state;

  if (state.phase === 'waitingForChange' || state.phase === 'duplicate') {
    if (!good) {
      const lostSince = state.lostSince ?? obs.t;
      if (obs.t - lostSince >= params.leaveMs) return { state: { ...searchAgain(state), lastT: obs.t }, capture: null };
      return { state: { ...base, lostSince }, capture: null };
    }
    const differs = state.lastCaptureHash !== null && hashDistance(obs.hash, state.lastCaptureHash) > params.changeDistance
      && !stillLies(state, obs, params);
    // Still the page just taken: no shot, but the outline keeps following it as the phone moves.
    if (state.phase === 'waitingForChange' && !differs) {
      return { state: { ...base, smoothed: follow(state, obs.quad as Quad, obs.t, params).smoothed, lostSince: null }, capture: null };
    }
    // Carry on as if searching, with this frame; a page taken earlier is caught below and stays duplicate.
    // A duplicate keeps following its corners, so the outline does not snap back when it stays one.
    current = state.phase === 'duplicate' ? { ...state, phase: 'searching', lostSince: null } : searchAgain(state);
  }

  if (!good || !obs.quad) {
    return { state: { ...current, phase: 'searching', smoothed: null, holdSince: null, focusAnchor: null, settledSince: null, lastT: obs.t, prevQuad: null }, capture: null };
  }

  const { restart, smoothed } = follow(current, obs.quad, obs.t, params);
  const jittery = current.prevQuad !== null && maxCornerDistance(current.prevQuad, obs.quad) > params.jitterThreshold;
  const sharp = obs.sharpness >= params.minSharpness;
  const next = { ...current, smoothed, lastT: obs.t, prevQuad: obs.quad, lostSince: null };

  if (alreadyTaken(current, obs, params)) {
    return { state: { ...next, phase: 'duplicate', holdSince: null, focusAnchor: null, settledSince: null }, capture: null };
  }
  if (!sharp) return { state: { ...next, phase: 'searching', holdSince: null, focusAnchor: null, settledSince: null }, capture: null };
  // Cut off or seen steeply: the outline follows the page but the shot waits, and the hold starts over once framed.
  const unframed = isCutOff(obs, params.edgeMargin) || (obs.keystone !== undefined && obs.keystone < params.minKeystone);
  if (restart || jittery || unframed) return { state: { ...next, phase: 'locked', holdSince: null, focusAnchor: null, settledSince: null }, capture: null };

  const holdSince = current.holdSince ?? current.lastT ?? obs.t;
  // Settled: every frame since the anchor sits within settleRatio of it, either way. Leaving that band starts a new
  // window from this frame, so a slow climb keeps waiting and one stray frame costs one window, not the shot.
  const anchor = current.focusAnchor;
  const moved = anchor === null || obs.focus < anchor * params.settleRatio || obs.focus * params.settleRatio > anchor;
  const focusAnchor = moved ? obs.focus : anchor;
  const settledSince = moved ? obs.t : (current.settledSince as number);
  if (obs.t - holdSince >= params.holdMs && obs.t - settledSince >= params.settleMs) {
    const remembered = shoots ? { takenHashes: remember(current.takenHashes, obs.hash), plainPlaces: isPlain(obs, params) ? rememberPlace(current.plainPlaces, obs.hash, obs.quad) : current.plainPlaces } : {};
    return { state: { ...next, phase: 'waitingForChange', holdSince: null, focusAnchor: null, settledSince: null, lastCaptureHash: obs.hash, ...remembered }, capture: smoothed };
  }
  return { state: { ...next, phase: 'holding', holdSince, focusAnchor, settledSince }, capture: null };
}

/** A shot the shutter took by hand, whatever the phase (a duplicate too): remember the page and wait for it to
 * change, so auto does not take it again. `seen`, the frame it was taken on, places a plain page. */
export function markTaken(
  state: CaptureState,
  hash: string,
  seen?: Pick<FrameObservation, 'quad' | 'detail'>,
  params: CaptureParams = DEFAULT_CAPTURE_PARAMS,
): CaptureState {
  const plainPlaces = seen?.quad && isPlain(seen, params) ? rememberPlace(state.plainPlaces, hash, seen.quad) : state.plainPlaces;
  return {
    ...state, phase: 'waitingForChange', lastCaptureHash: hash, takenHashes: remember(state.takenHashes, hash), plainPlaces,
    holdSince: null, focusAnchor: null, settledSince: null, lostSince: null,
  };
}
