/**
 * How the hero demo's one scroll span is divided between its two stories, in
 * svh of page scroll:
 *
 *   0 ...... 234   the permission slip, start to sent
 *   234 .... 276   rest on the signed slip in the chat, the frame the story
 *                  exists to arrive at
 *   276 .... 304   slide to the inbox
 *   304 .... 616   the utility bill, start to sent
 *
 * PDK-192 cut this from 1116svh (38s on autoplay): the four typed fields run
 * as one cascade, the ticks land together, and the share sheet, the near-empty
 * inbox and the message arriving in it are gone. All four cover tools stay, by
 * Shlomi's choice (2026-12-25).
 *
 * The same 616 is the pinned travel in HomeHero.astro (`.home-tour`, and the
 * mobile demo row, one screen longer because the pin itself takes a screen).
 * heroDemoStageDefaults.test.js holds the two together.
 *
 * Its own module because ScrollDriver.tsx maps a scroll position *forward* to a
 * per-track progress and e2e/demo/heroDemoHelpers.js maps a per-track fraction
 * *back* to a scroll position. Those two have to agree, so neither may carry a
 * copy of these numbers.
 */
/** @testSeam */
export const TOUR_SVH = 616;
export const SIGN_SVH = 234;
const SLIDE_START_SVH = 276;
const SLIDE_END_SVH = 304;
export const BILL_SVH = TOUR_SVH - SLIDE_END_SVH;

export const SIGN_END = SIGN_SVH / TOUR_SVH;
export const CROSSFADE_START = SLIDE_START_SVH / TOUR_SVH;
export const CROSSFADE_END = SLIDE_END_SVH / TOUR_SVH;

/** Global tour progress for `fraction` through the given track. The inverse of
 * the local-progress maps in ScrollDriver.tsx's update(). */
export function trackProgress(key: 'sign' | 'blur', fraction: number): number {
  return key === 'sign'
    ? fraction * SIGN_END
    : CROSSFADE_END + fraction * (1 - CROSSFADE_END);
}
