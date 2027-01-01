import { afterAll, afterEach, expect } from 'vitest';
import { options } from 'preact';
import { createAfterPaintGuard } from './afterPaintGuard.ts';
import { cancelAllAnimationFrames, cancelAnimationFrame, requestAnimationFrame } from './animationFrames.ts';
import { filterKnownJsdomErrors, jsdomVirtualConsole } from './jsdomErrors.ts';
import { matchMedia, resetScreen } from './screen.ts';
import { sameFile } from './fileEquality.ts';

// Vitest global setup. jsdom doesn't implement every browser API the components
// legitimately use, so we provide minimal stubs here rather than weakening the
// production code to accommodate the test environment.

// Forced: jsdom has no ResizeObserver, used by DraggableOverlayElement to keep overlay scaling in sync
// with the page's rendered size. jsdom has no layout engine, so a no-op stub is
// sufficient — the components' one-shot synchronous measure still runs; only the
// ongoing "notify on resize" behavior (which jsdom can't produce anyway) is stubbed.
if (typeof globalThis.ResizeObserver === 'undefined') {
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no ResizeObserver, used by DraggableOverlayElement to keep overlay scaling in sync with the page's rendered size. jsdom has no layout engine, so a no-op stub is sufficient — the components' one-shot synchronous measure still runs; only the ongoing "notify on resize" behavior (which jsdom can't produce anyway) is stubbed.
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

// Forced: jsdom has no IntersectionObserver, used by useCurrentPage.js to track the fullscreen
// page indicator. Same reasoning as ResizeObserver above - a no-op keeps
// components that use it mountable; tests that care about the callback
// behavior install their own controllable mock instead.
if (typeof globalThis.IntersectionObserver === 'undefined') {
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no IntersectionObserver, used by useCurrentPage.js to track the fullscreen page indicator. Same reasoning as ResizeObserver above - a no-op keeps components that use it mountable; tests that care about the callback behavior install their own controllable mock instead.
  globalThis.IntersectionObserver = class IntersectionObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

// This one evaluates each query against the screen state a test sets with setScreen
// (src/test/support/screen.ts), a desktop by default. It replaces jsdom's own, new in 31.1, which a test
// cannot steer. A real browser (the browser project loads this file too) keeps its own.
if (typeof window !== 'undefined' && ('jsdom' in globalThis || typeof window.matchMedia === 'undefined')) {
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom's matchMedia has a fixed screen; tests set their own.
  window.matchMedia = matchMedia;
  afterEach(() => resetScreen());
}

// jsdom only, told by Vitest's `jsdom` global: ten files set their own user agent, so it cannot be told by
// `navigator.userAgent` (PDK-173).
if ('jsdom' in globalThis) {
  // PDK-173: jsdom's two known, benign "Not implemented" errors are dropped; every other one still prints
  // (src/test/support/jsdomErrors.ts). Throws if jsdom's console moves, so it cannot lapse again.
  filterKnownJsdomErrors(jsdomVirtualConsole(globalThis));

  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom's own frames stop under a faked setTimeout.
  Object.assign(window, { requestAnimationFrame, cancelAnimationFrame });
  afterAll(cancelAllAnimationFrames);

  // QUAL-58: Preact's after-paint flushes still pending when a file ends are cancelled here, so none fires
  // after jsdom is gone (src/test/support/afterPaintGuard.ts). jsdom only: a real browser outlives them.
  const guard = createAfterPaintGuard();
  options.requestAnimationFrame = guard.schedule;
  afterAll(() => guard.finish());
}

expect.addEqualityTesters([sameFile]);
