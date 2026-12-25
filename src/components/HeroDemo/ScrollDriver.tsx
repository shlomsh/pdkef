import { useEffect } from 'preact/hooks';
import { withIslandBoundary } from '#lib/telemetry/IslandErrorBoundary.tsx';
import { SIGN_END, CROSSFADE_START, CROSSFADE_END, SIGN_SVH, BILL_SVH } from './storySplit.ts';

/**
 * The tour plays by itself while it is on screen. Scrolling still works as a
 * scrubber: it jumps to the matching moment, holds long enough to inspect it,
 * then continues from there. This makes the story understandable for someone
 * who never discovers that the old version needed page scrolling to move.
 *
 * Writes only per-property CSSOM values onto the server-rendered demo,
 * preserving CSP and the real story artwork. Reduced motion remains manually
 * scrubbed; no-JS uses the CSS finished stills.
 */
type BeatRange = [number, number];

type TrackConfig = {
  /** Matches the `data-hero-track` value HeroDemo.astro renders. */
  key: string;
  beats: Record<string, BeatRange>;
};

// A complete pass is deliberately short enough to notice without asking a
// visitor to babysit the page, while each beat still has time to read. The
// scroll pause makes a wheel/touch gesture feel like direct control rather
// than a fight with an independently moving demo.
const AUTOPLAY_CYCLE_MS = 21_000;
const SCRUB_HOLD_MS = 1_800;

// Beats are written in svh of scroll from the start of their own story, the
// unit they were paced in (1svh is about 34ms of autoplay).
const inSvh = (length: number, beats: Record<string, BeatRange>): Record<string, BeatRange> => (
  Object.fromEntries(Object.entries(beats).map(([beat, [start, end]]) => [beat, [start / length, end / length]]))
);

const TRACKS: TrackConfig[] = [
  {
    // The trip's own details are printed by the school and never change; the
    // blanks are the parent's. Nothing here resizes a laid-out box: pdkef draws
    // fields over a page that cannot reflow, and so does this.
    key: 'sign',
    beats: inSvh(SIGN_SVH, {
      enter: [0, 10],
      // Already complete at scroll 0; the chat then holds to be read.
      msg: [-10, 0],
      open: [42, 66],
      // One cascade: each field starts before the last one ends.
      'fill-name': [66, 86],
      'fill-guardian': [78, 98],
      'fill-phone': [90, 110],
      'fill-allergies': [102, 122],
      'check-1': [122, 134],
      'check-2': [130, 142],
      sign: [142, 192],
      // The signed page holds for 10svh, then slides away over the chat.
      send: [202, 224],
      sent: [216, 234],
    }),
  },
  {
    // The request is already in the inbox when the story slides in.
    key: 'blur',
    beats: inSvh(BILL_SVH, {
      // A tap is a beat in its own right, so the bill opening reads as its
      // consequence. It follows 34svh of reading the request.
      tap: [34, 48],
      open: [48, 70],
      blur: [82, 110],
      blackout: [110, 138],
      whiteout: [138, 166],
      delete: [166, 194],
      send: [206, 230],
      // The cleaned attachment holds for 18svh before it is sent, and the sent
      // reply for 42svh before the loop starts over.
      sent: [248, 270],
    }),
  },
];

function clamp01(n: number): number {
  return n < 0 ? 0 : n > 1 ? 1 : n;
}

// Exported so heroDemoStageDefaults.test.js can compute exactly what a
// mounted ScrollDriver writes onto [data-hero-stage] at any global scroll
// progress, using this same logic rather than a hand-copied re-derivation
// that could quietly drift from it. `update()` below calls these too, so
// there is only one implementation of the beat math, not two that happen to
// agree today.
export { TRACKS };

/** Which fraction of *this* track's own span `progress` (0-1 over the whole
 * tour) falls at. Mirrors `update()`'s `isFirst` branch. */
export function localProgressForTrack(key: string, progress: number): number {
  return key === 'sign'
    ? clamp01(progress / SIGN_END)
    : clamp01((progress - CROSSFADE_END) / (1 - CROSSFADE_END));
}

/** The full set of `--p-*` custom properties ScrollDriver writes onto one
 * track's [data-hero-stage] element for a given local (0-1, already mapped
 * through localProgressForTrack) progress - everything `update()`'s per-track
 * loop computes, minus the DOM writes themselves. `reducedMotion` mirrors
 * `mql.matches`. */
export function computeStageBeats(
  beats: Record<string, BeatRange>,
  localProgress: number,
  reducedMotion: boolean,
): Record<string, number> {
  const result: Record<string, number> = { track: localProgress };
  let openLocal = 0;
  let tapLocal: number | null = null;
  for (const [beat, [start, end]] of Object.entries(beats)) {
    const value = clamp01((localProgress - start) / (end - start));
    const local = reducedMotion ? Number(value >= 0.5) : value;
    result[beat] = local;
    if (beat === 'open') openLocal = local;
    if (beat === 'tap') tapLocal = local;
  }
  // Sign uses its attachment-opening beat as the tap. The mail story has a
  // dedicated tap beat so a reader can see the request press and settle
  // before the bill view begins to replace it. This assignment always wins
  // over any `tap` key the loop above already wrote from a `beats` entry -
  // matching `update()`, which sets `--p-tap` a second time after its loop
  // for the same reason.
  const interactionLocal = tapLocal ?? openLocal;
  result.tap = reducedMotion ? 0 : 1 - Math.abs(interactionLocal * 2 - 1);
  return result;
}

/** Returns the `--story-slide` / `--caption-opacity` / `--story-opacity`
 * trio `update()` writes onto one track's `[data-hero-track]` element for a
 * given global tour progress. Exported so heroDemoStageDefaults.test.js can
 * check the CSS defaults against this real formula. `storySlide` is
 * unsigned; the CSS applies `--hero-dir` to mirror it under RTL. */
export function computeTrackVisibility(
  key: string,
  progress: number,
): { storySlide: number; storyVisible: number } {
  const crossfade = clamp01((progress - CROSSFADE_START) / (CROSSFADE_END - CROSSFADE_START));
  const isFirst = key === 'sign';
  return {
    storySlide: isFirst ? -100 * crossfade : 100 * (1 - crossfade),
    storyVisible: isFirst ? Number(crossfade < 1) : Number(crossfade > 0),
  };
}

// Resolves which element is actually pinned right now. Desktop pins the
// whole hero (header, launcher, demo and dock hold still together);
// mobile pins only the demo frame once the first screen has scrolled past
// (see index.astro's two .home-hero grids and their [data-demo-pin]
// elements). Both candidates are always in the DOM - only one of them is
// ever `position: sticky` at a given breakpoint - so the live one is found
// by asking the computed style rather than guessing from viewport width,
// which would drift the moment a breakpoint number changed in only one place.
function resolvePin(): { pin: HTMLElement; track: HTMLElement } | null {
  const pin = [...document.querySelectorAll<HTMLElement>('[data-demo-pin]')]
    .find(el => getComputedStyle(el).position === 'sticky');
  const track = pin && document.querySelector<HTMLElement>(`[data-demo-track="${pin.dataset.demoPin}"]`);
  return pin && track ? { pin, track } : null;
}

function ScrollDriver({ rootSelector }: { rootSelector: string }) {
  useEffect(() => {
    const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
    const root = document.querySelector(rootSelector);
    let resolved = resolvePin();
    if (!root || !resolved) return;
    const tracks = TRACKS.map(({ key, beats }) => ({
      key, beats,
      trackEl: root.querySelector<HTMLElement>(`[data-hero-track="${key}"]`),
      stageEl: root.querySelector<HTMLElement>(`[data-hero-track="${key}"] [data-hero-stage]`),
    }));

    function scrollProgress() {
      if (!resolved) return;
      const { pin, track } = resolved;
      const top = parseFloat(getComputedStyle(pin).top) || 0;
      const travel = Math.max(1, track.offsetHeight - pin.offsetHeight);
      return clamp01((top - track.getBoundingClientRect().top) / travel);
    }

    function update(progress: number) {
      // The two beat maps share one page-scroll-compatible span; see the
      // split constants above. Autoplay feeds that same span so scroll and
      // time always describe exactly the same frame. Each track's own
      // crossfade fraction is computed inside computeTrackVisibility below,
      // not re-derived here.
      for (const {key, beats, trackEl, stageEl} of tracks) {
        if (!trackEl || !stageEl) continue;
        const localProgress = localProgressForTrack(key, progress);
        // Treat story two as a distinct screen, not a crossfade. The first
        // complete panel travels out to the left as the second travels in
        // from the right, carrying its caption, progress rail and phone as
        // one object. That is easier to parse than two unrelated phone UIs
        // ghosting through one another.
        const { storySlide, storyVisible } = computeTrackVisibility(key, progress);
        trackEl.style.setProperty('--story-slide', `${storySlide}%`);
        trackEl.style.setProperty('--caption-opacity', String(storyVisible));
        trackEl.style.setProperty('--story-opacity', String(storyVisible));
        const stageVars = computeStageBeats(beats, localProgress, mql.matches);
        for (const [prop, value] of Object.entries(stageVars)) {
          stageEl.style.setProperty(`--p-${prop}`, String(value));
        }
      }
    }

    let autoplayProgress = scrollProgress() ?? 0;
    // Once the tour has been scrolled past, the demo holds its finished second
    // story instead of autoplaying on: the loop would wrap back to the first
    // story while the demo is still leaving the screen under the next section,
    // which reads as the second demo appearing and then vanishing.
    let tourComplete = autoplayProgress >= 1;
    let pausedUntil = 0;
    let lastFrameAt = performance.now();
    let isVisible = root.getBoundingClientRect().bottom > 0 && root.getBoundingClientRect().top < window.innerHeight;
    let ticking = false;

    function scrubToScrollPosition() {
      const progress = scrollProgress();
      if (progress === undefined) return;
      autoplayProgress = progress;
      tourComplete = progress >= 1;
      pausedUntil = performance.now() + SCRUB_HOLD_MS;
      update(progress);
    }

    function onScroll() {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(() => {
        scrubToScrollPosition();
        ticking = false;
      });
    }

    function onResize() {
      // The pinned element itself changes at the desktop/mobile breakpoint
      // (see resolvePin above), so a resize crossing it must re-resolve
      // before the next scroll/autoplay frame reads a now-unpinned element's
      // stale `position: sticky` top.
      resolved = resolvePin();
      update(autoplayProgress);
    }

    function onMotionPreferenceChange() {
      autoplayProgress = scrollProgress() ?? autoplayProgress;
      update(autoplayProgress);
    }

    let frame = 0;
    function play(now: number) {
      const elapsed = now - lastFrameAt;
      lastFrameAt = now;
      if (!mql.matches && isVisible && !tourComplete && document.visibilityState === 'visible' && now >= pausedUntil) {
        autoplayProgress = (autoplayProgress + elapsed / AUTOPLAY_CYCLE_MS) % 1;
        update(autoplayProgress);
      }
      frame = window.requestAnimationFrame(play);
    }

    const visibilityObserver = new IntersectionObserver(([entry]) => {
      isVisible = entry.isIntersecting;
      // Do not count the time the demo was off-screen as playback time.
      lastFrameAt = performance.now();
    }, { threshold: 0.15 });

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize);
    mql.addEventListener('change', onMotionPreferenceChange);
    visibilityObserver.observe(root);
    update(autoplayProgress);
    frame = window.requestAnimationFrame(play);

    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      mql.removeEventListener('change', onMotionPreferenceChange);
      window.cancelAnimationFrame(frame);
      visibilityObserver.disconnect();
    };
  }, [rootSelector]);

  return null;
}

export default withIslandBoundary(ScrollDriver, 'ScrollDriver');
