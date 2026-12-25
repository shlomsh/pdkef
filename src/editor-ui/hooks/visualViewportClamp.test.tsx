import { describe, expect, it, afterEach } from 'vitest';
import visualViewportClamp, { originFromPlacement, toolbarScaleOriginCss, getStickyToolShellRect } from './visualViewportClamp.ts';

/**
 * Unit-level coverage of the pure clamp math, independent of a real Floating
 * UI pipeline or a real browser - the actual containment-under-pinch claim is
 * what `src/tools/sign/e2e/toolbar-zoom-physical-size.spec.js` proves in a
 * real engine (real `getBoundingClientRect()`, real CSS transforms, a real
 * CDP pinch). This file is for the arithmetic itself: given a
 * `MiddlewareState`-shaped object and a mocked `visualViewport`, does
 * `visualViewportClamp` return an x/y whose resulting *visible* rect
 * (post counter-scale, from the correct anchor corner) actually lands inside
 * `visualViewport`, rather than asserting the internal offsetParent-relative
 * numbers by hand (fragile, and would just re-derive the source's own
 * arithmetic instead of checking its result).
 */

type Scenario = {
  x: number;
  y: number;
  floatingWidth: number;
  floatingHeight: number;
  referenceRect: { x: number; y: number };
  referenceViewportRect: { left: number; top: number; width: number; height: number };
  placement?: string;
};

/** `pageLeft`/`pageTop` default to what the spec says they are - the offset
 * plus the page's scroll (0 in jsdom) - so only a test about an engine that
 * breaks that rule (iOS with the keyboard up) passes them explicitly. */
function installVisualViewport(rect: { scale: number; offsetLeft: number; offsetTop: number; width: number; height: number; pageLeft?: number; pageTop?: number }) {
  const value = {
    ...rect,
    pageLeft: rect.pageLeft ?? rect.offsetLeft + window.scrollX,
    pageTop: rect.pageTop ?? rect.offsetTop + window.scrollY,
  };
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no visualViewport.
  Object.defineProperty(window, 'visualViewport', { value, configurable: true, writable: true });
}

function setScrollY(y: number) {
  Object.defineProperty(window, 'scrollY', { value: y, configurable: true, writable: true });
}

function setScrollX(x: number) {
  Object.defineProperty(window, 'scrollX', { value: x, configurable: true, writable: true });
}

function removeVisualViewport() {
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no visualViewport, so its absence is set by hand.
  Object.defineProperty(window, 'visualViewport', { value: undefined, configurable: true, writable: true });
}

/** A real DOM element whose `getBoundingClientRect()` is stubbed to a fixed
 * rect - the pattern `editor.md` calls for ("Geometry tests must mock a
 * realistic page rect"); jsdom's own layout always reports 0x0. */
function elementAt(rect: { left: number; top: number; width: number; height: number }): Element {
  const el = document.createElement('div');
  Object.defineProperty(el, 'getBoundingClientRect', {
    value: () => ({ ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height, x: rect.left, y: rect.top }),
  });
  return el;
}

/** Builds a minimal Floating UI `MiddlewareState`-shaped object: only the
 * fields `visualViewportClamp.fn` actually reads. */
function middlewareState({ x, y, floatingWidth, floatingHeight, referenceRect, referenceViewportRect, placement = 'top-start' }: Scenario) {
  return {
    x,
    y,
    placement,
    rects: {
      floating: { width: floatingWidth, height: floatingHeight },
      reference: { ...referenceRect, width: 0, height: 0 },
    },
    elements: {
      reference: elementAt(referenceViewportRect),
      floating: document.createElement('div'),
    },
  } as unknown as Parameters<NonNullable<ReturnType<typeof visualViewportClamp>['fn']>>[0];
}

function runClamp(scenario: Scenario, opts: Parameters<typeof visualViewportClamp>[0] = {}) {
  return visualViewportClamp(opts).fn(middlewareState(scenario)) as { x?: number; y?: number };
}

/** The bar's true on-screen (visible, post counter-scale) rect for a given
 * (x, y) - reimplements only the geometry, not the clamp/shift logic itself,
 * so it is a meaningful check of the middleware's *output* rather than a
 * restatement of its algorithm. */
function visibleRect(scenario: Scenario, x: number, y: number, scale: number) {
  const deltaX = scenario.referenceViewportRect.left - scenario.referenceRect.x;
  const deltaY = scenario.referenceViewportRect.top - scenario.referenceRect.y;
  const origin = originFromPlacement(scenario.placement ?? 'top-start');
  const visibleWidth = scenario.floatingWidth / scale;
  const visibleHeight = scenario.floatingHeight / scale;
  const left = x + deltaX + origin.x * (scenario.floatingWidth - visibleWidth);
  const top = y + deltaY + origin.y * (scenario.floatingHeight - visibleHeight);
  return { left, top, right: left + visibleWidth, bottom: top + visibleHeight };
}

describe('originFromPlacement / toolbarScaleOriginCss', () => {
  it('anchors the bottom-left corner for top-start (LTR bar above its element)', () => {
    expect(originFromPlacement('top-start')).toEqual({ x: 0, y: 1 });
    expect(toolbarScaleOriginCss('top-start')).toBe('0% 100%');
  });

  it('anchors the bottom-right corner for top-end (RTL bar above its element)', () => {
    expect(originFromPlacement('top-end')).toEqual({ x: 1, y: 1 });
    expect(toolbarScaleOriginCss('top-end')).toBe('100% 100%');
  });

  it("anchors the top-center for plain bottom (Redact's flip() fallback)", () => {
    expect(originFromPlacement('bottom')).toEqual({ x: 0.5, y: 0 });
    expect(toolbarScaleOriginCss('bottom')).toBe('50% 0%');
  });
});

describe('visualViewportClamp', () => {
  afterEach(() => {
    removeVisualViewport();
    setScrollX(0);
    setScrollY(0);
    document.body.innerHTML = '';
  });

  it('is a no-op when there is no visualViewport at all', () => {
    removeVisualViewport();
    const scenario: Scenario = {
      x: 0, y: 0, floatingWidth: 100, floatingHeight: 40,
      referenceRect: { x: 0, y: 0 },
      referenceViewportRect: { left: 0, top: 0, width: 10, height: 10 },
    };
    expect(runClamp(scenario)).toEqual({});
  });

  it('is a no-op when the bar already sits fully inside the visible viewport', () => {
    installVisualViewport({ scale: 1, offsetLeft: 0, offsetTop: 0, width: 440, height: 956 });
    const scenario: Scenario = {
      x: 50, y: 50, floatingWidth: 100, floatingHeight: 40,
      referenceRect: { x: 50, y: 90 },
      referenceViewportRect: { left: 50, top: 90, width: 20, height: 10 },
    };
    expect(runClamp(scenario)).toEqual({});
  });

  // PDK-122: Floating UI hands a position reference over as a plain object, never the element itself, so the
  // font list, which is placed beside the element being styled, was never kept above an iPad's keyboard.
  it('keeps a box inside for a position reference that is not an Element', () => {
    installVisualViewport({ scale: 1, offsetLeft: 0, offsetTop: 0, width: 1194, height: 354 });
    const rect = { left: 415, top: 248, width: 336, height: 33 };
    const state = middlewareState({
      x: 759, y: 248, floatingWidth: 176, floatingHeight: 210,
      referenceRect: { x: 415, y: 248 }, referenceViewportRect: rect, placement: 'right-start',
    });
    state.elements.reference = { getBoundingClientRect: () => elementAt(rect).getBoundingClientRect() };
    expect(visualViewportClamp({ counterScaled: false }).fn(state)).toEqual({ x: 759, y: 354 - 4 - 210 });
  });

  it('pulls a bar hanging off the right edge back inside, using the VISIBLE (scaled-down) width, not the layout width', () => {
    // Reproduces the real repro this ticket is about: a wide (340px layout)
    // RTL bar, pinch-zoomed 3x so only a ~147px-wide slice is visible, its
    // right edge still anchored where shift()/size() left it (against the
    // whole unzoomed page) - see the file header and MOBI-17.md.
    const scale = 3;
    installVisualViewport({ scale, offsetLeft: 0, offsetTop: 300, width: 146.67, height: 300 });
    const scenario: Scenario = {
      x: 49.98, y: 378.23, floatingWidth: 340, floatingHeight: 80,
      referenceRect: { x: 58.98, y: 474.23 },
      referenceViewportRect: { left: 58.98, top: 474.23, width: 24, height: 8 },
      placement: 'top-end',
    };
    const before = visibleRect(scenario, scenario.x, scenario.y, scale);
    expect(before.right, 'non-vacuity: this really does hang off the right at rest').toBeGreaterThan(146.67);

    const result = runClamp(scenario);
    expect(result.x).not.toBeUndefined();
    const after = visibleRect(scenario, result.x!, scenario.y, scale);
    expect(after.left).toBeGreaterThanOrEqual(0 + 4 - 0.01);
    expect(after.right).toBeLessThanOrEqual(146.67 - 4 + 0.01);
  });

  it('clamps a bar overflowing the left edge back to the margin', () => {
    // At rest (scale ~1) the visible area's own left edge is 0 in this
    // frame, so the overflow is built from the reference sitting left of it.
    installVisualViewport({ scale: 1, offsetLeft: 0, offsetTop: 0, width: 300, height: 900 });
    const scenario: Scenario = {
      x: 10, y: 50, floatingWidth: 80, floatingHeight: 30,
      referenceRect: { x: 10, y: 90 },
      referenceViewportRect: { left: -40, top: 90, width: 10, height: 10 },
    };
    const result = runClamp(scenario);
    const after = visibleRect(scenario, result.x!, result.y ?? scenario.y, 1);
    expect(after.left).toBeCloseTo(0 + 4, 5);
    expect(after.top, 'the vertical edge never overflowed, so it stays put').toBeCloseTo(50, 5);
  });

  it('reads the visible slice from pageTop, not the offsetTop iOS misreports with the keyboard up (MOBI-17 follow-up)', () => {
    // Measured on a real iPhone 17 simulator, form 101, employer-phone
    // field: keyboard up, no pinch, page scrolled to 401. `offsetTop` read
    // 337 (the keyboard's height) while `pageTop` read 401 and the field
    // was on screen at a rect top of 184.5 - the visible slice starts at
    // `pageTop - scrollY` = 0 in this frame. Trusting `offsetTop` pushed
    // `minTop` to 341, past the bar's already-correct `top` of 148.5, and
    // clamped it down near the bottom of the visible slice - the reported
    // regression. This bar's `top` must be left alone.
    setScrollY(401);
    installVisualViewport({ scale: 1, offsetLeft: 0, offsetTop: 337, pageLeft: 0, pageTop: 401, width: 402, height: 377 });
    const scenario: Scenario = {
      x: 148.5, y: 148.5, floatingWidth: 129, floatingHeight: 36,
      referenceRect: { x: 111.6, y: 184.5 },
      referenceViewportRect: { left: 111.6, top: 184.5, width: 8.3, height: 8.3 },
    };
    // Non-vacuity: this bar really is already inside [0, 377] before the
    // clamp runs, so a real fix has something to leave alone.
    const before = visibleRect(scenario, scenario.x, scenario.y, 1);
    expect(before.top).toBeGreaterThanOrEqual(0);
    expect(before.bottom).toBeLessThanOrEqual(377);

    expect(runClamp(scenario)).toEqual({});
  });

  it('reads the origin from pageLeft when zoomed as well, never from offsetLeft', () => {
    // Pins the formula, not a device measurement: once pinched, the origin is
    // still `pageLeft - scrollX`, so an `offsetLeft` that disagrees with it is
    // ignored. The previous rule trusted `offsetLeft` whenever `scale > 1.01`,
    // and would have shoved this bar - already beside its box at the visible
    // slice's left edge - out to 79. The on-device reading behind it (1.5x,
    // iPhone 17): `offsetLeft` 75 with the box on screen at a rect left of
    // 12, which only an origin near 0 explains; `pageLeft` itself was not
    // captured.
    const scale = 1.5;
    setScrollX(75);
    installVisualViewport({ scale, offsetLeft: 75, offsetTop: 0, pageLeft: 75, pageTop: 0, width: 268, height: 476 });
    const scenario: Scenario = {
      x: 12, y: 300, floatingWidth: 129, floatingHeight: 36,
      referenceRect: { x: 12, y: 389.8 },
      referenceViewportRect: { left: 12, top: 389.8, width: 12, height: 8.3 },
    };
    const before = visibleRect(scenario, scenario.x, scenario.y, scale);
    expect(before.left, 'non-vacuity: the old offsetLeft rule would have moved this bar').toBeLessThan(75 + 4);

    expect(runClamp(scenario)).toEqual({});
  });

  it('never lets the bar render under the sticky tool strip, pushing its top down to clear it', () => {
    installVisualViewport({ scale: 1, offsetLeft: 0, offsetTop: 0, width: 440, height: 900 });
    const scenario: Scenario = {
      x: 20, y: 30, floatingWidth: 100, floatingHeight: 40,
      referenceRect: { x: 20, y: 80 },
      referenceViewportRect: { left: 20, top: 80, width: 20, height: 10 },
    };
    const result = runClamp(scenario, { getExcludedRect: () => ({ bottom: 60 }) as DOMRect });
    expect(result.y).not.toBeUndefined();
    const after = visibleRect(scenario, scenario.x, result.y!, 1);
    expect(after.top).toBeCloseTo(60 + 4, 5);
  });

  it('mainAxisGap on a top placement: the pill, after the host lifts it by the gap, still clears the strip', () => {
    installVisualViewport({ scale: 1, offsetLeft: 0, offsetTop: 0, width: 440, height: 900 });
    const scenario: Scenario = {
      x: 20, y: 30, floatingWidth: 100, floatingHeight: 40,
      referenceRect: { x: 20, y: 80 },
      referenceViewportRect: { left: 20, top: 80, width: 20, height: 10 },
    };
    const result = runClamp(scenario, { getExcludedRect: () => ({ bottom: 60 }) as DOMRect, mainAxisGap: 16 });
    const after = visibleRect(scenario, scenario.x, result.y!, 1);
    expect(after.top - 16).toBeGreaterThanOrEqual(60 + 4 - 1e-6);
    expect(after.top - 16).toBeCloseTo(60 + 4, 5);
  });

  it('mainAxisGap on a bottom placement: the pill, after the host pushes it down, stays above the bottom limit', () => {
    installVisualViewport({ scale: 1, offsetLeft: 0, offsetTop: 0, width: 440, height: 300 });
    const scenario: Scenario = {
      x: 20, y: 260, floatingWidth: 100, floatingHeight: 40,
      referenceRect: { x: 20, y: 200 },
      referenceViewportRect: { left: 20, top: 200, width: 20, height: 10 },
      placement: 'bottom',
    };
    const result = runClamp(scenario, { mainAxisGap: 16 });
    const after = visibleRect(scenario, scenario.x, result.y!, 1);
    expect(after.bottom + 16).toBeCloseTo(300 - 4, 5);
  });

  it('mainAxisGap at scale 2 (pinch zoom) on a top placement: the host adds gap / scale = 8 layout px, not 16 or 32', () => {
    installVisualViewport({ scale: 2, offsetLeft: 0, offsetTop: 0, width: 220, height: 450 });
    const scenario: Scenario = {
      x: 20, y: 30, floatingWidth: 100, floatingHeight: 40,
      referenceRect: { x: 20, y: 80 },
      referenceViewportRect: { left: 20, top: 80, width: 20, height: 10 },
    };
    const result = runClamp(scenario, { getExcludedRect: () => ({ bottom: 60 }) as DOMRect, mainAxisGap: 16 });
    // visible height 40 / 2 = 20, anchored at the bottom edge (origin y = 1), so the visible top
    // sits at y + 20; the host then lifts it 16 / 2 = 8. Want y + 20 - 8 = 60 + 4, so y = 52.
    expect(result.y).toBeCloseTo(52, 5);
    const after = visibleRect(scenario, scenario.x, result.y!, 2);
    expect(after.top - 8).toBeCloseTo(64, 5);
  });

  it('mainAxisGap at scale 2 on a bottom placement: the host pushes it down 8 layout px', () => {
    installVisualViewport({ scale: 2, offsetLeft: 0, offsetTop: 0, width: 220, height: 150 });
    const scenario: Scenario = {
      x: 20, y: 200, floatingWidth: 100, floatingHeight: 40,
      referenceRect: { x: 20, y: 200 },
      referenceViewportRect: { left: 20, top: 200, width: 20, height: 10 },
      placement: 'bottom',
    };
    const result = runClamp(scenario, { mainAxisGap: 16 });
    // visible height 20, origin y = 0, so the visible top sits at y; plus the host's 8 below it.
    // Want y + 8 + 20 = 150 - 4, so y = 118.
    expect(result.y).toBeCloseTo(118, 5);
  });

  it('mainAxisGap omitted gives the same result as 0 (unchanged behaviour)', () => {
    installVisualViewport({ scale: 1, offsetLeft: 0, offsetTop: 0, width: 440, height: 900 });
    const scenario: Scenario = {
      x: 20, y: 30, floatingWidth: 100, floatingHeight: 40,
      referenceRect: { x: 20, y: 80 },
      referenceViewportRect: { left: 20, top: 80, width: 20, height: 10 },
    };
    const excl = () => ({ bottom: 60 }) as DOMRect;
    // Pre-change behaviour, hard-coded: the bar is pulled down to excluded.bottom (60) + margin (4).
    expect(runClamp(scenario, { getExcludedRect: excl })).toEqual({ x: 20, y: 64 });
    expect(runClamp(scenario, { getExcludedRect: excl }).y).toBeCloseTo(64, 5);
  });

  it('leaves the sticky-strip check alone once the bar already clears it', () => {
    installVisualViewport({ scale: 1, offsetLeft: 0, offsetTop: 0, width: 440, height: 900 });
    const scenario: Scenario = {
      x: 20, y: 90, floatingWidth: 100, floatingHeight: 40,
      referenceRect: { x: 20, y: 140 },
      referenceViewportRect: { left: 20, top: 140, width: 20, height: 10 },
    };
    const result = runClamp(scenario, { getExcludedRect: () => ({ bottom: 60 }) as DOMRect });
    expect(result).toEqual({});
  });

  it('pins to the leading edge (rather than fighting itself) when the bar is wider than the visible slice', () => {
    installVisualViewport({ scale: 1, offsetLeft: 0, offsetTop: 0, width: 50, height: 900 });
    const scenario: Scenario = {
      x: 20, y: 30, floatingWidth: 400, floatingHeight: 40,
      referenceRect: { x: 20, y: 80 },
      referenceViewportRect: { left: 20, top: 80, width: 10, height: 10 },
    };
    const result = runClamp(scenario);
    const after = visibleRect(scenario, result.x!, scenario.y, 1);
    expect(after.left).toBeCloseTo(0 + 4, 5);
  });

  it('with counterScaled: false, uses the full layout size even at scale > 1 (SNG-17: an ordinary popover carries no counter-scale transform)', () => {
    // A box whose layout width (150) overflows the visible viewport (200,
    // minus margins) on its own. At the default counterScaled: true this
    // scale-3 mock would divide the layout width down to 50 before measuring
    // overflow, and 50 fits with room to spare - masking the very overflow
    // an uncounter-scaled popover actually has. counterScaled: false must
    // measure against the full 150 instead, and clamp accordingly.
    const scale = 3;
    installVisualViewport({ scale, offsetLeft: 0, offsetTop: 0, width: 200, height: 300 });
    const scenario: Scenario = {
      x: 100, y: 100, floatingWidth: 150, floatingHeight: 50,
      referenceRect: { x: 100, y: 100 },
      referenceViewportRect: { left: 100, top: 100, width: 10, height: 10 },
      placement: 'top-end',
    };
    // Non-vacuity: at counterScaled: false the box really does hang off the
    // right edge at rest (visible width = layout width here).
    const before = visibleRect(scenario, scenario.x, scenario.y, 1);
    expect(before.right).toBeGreaterThan(200);

    const result = runClamp(scenario, { counterScaled: false });
    expect(result.x).not.toBeUndefined();
    // visibleRect() always divides by the scale passed to it, so passing 1
    // here reimplements the counterScaled: false geometry (visible = layout).
    const after = visibleRect(scenario, result.x!, scenario.y, 1);
    expect(after.left).toBeGreaterThanOrEqual(0 + 4 - 0.01);
    expect(after.right).toBeLessThanOrEqual(200 - 4 + 0.01);
  });

  it('shifts a box placed left of the visible slice back into it (SNG-17: FontPickerMenu off screen to the left)', () => {
    // Reproduces the SNG-17 repro shape: a popover anchored near the
    // toolbar's leading edge ends up with a negative x once flip()/shift()
    // measure against a viewport iOS misreports with the keyboard up, so its
    // left edge sits to the left of the visible slice's own left edge (0 in
    // this frame).
    installVisualViewport({ scale: 1, offsetLeft: 0, offsetTop: 0, width: 400, height: 500 });
    const scenario: Scenario = {
      x: -60, y: 40, floatingWidth: 220, floatingHeight: 260,
      referenceRect: { x: -20, y: 30 },
      referenceViewportRect: { left: -20, top: 30, width: 28, height: 28 },
      placement: 'bottom-end',
    };
    const before = visibleRect(scenario, scenario.x, scenario.y, 1);
    expect(before.left, 'non-vacuity: this really starts left of the visible slice').toBeLessThan(0);

    const result = runClamp(scenario, { counterScaled: false });
    expect(result.x).not.toBeUndefined();
    const after = visibleRect(scenario, result.x!, scenario.y, 1);
    expect(after.left).toBeCloseTo(0 + 4, 5);
  });

  it('accounts for an offsetParent-relative/viewport delta (reference rects do not coincide)', () => {
    // Floating UI's own coordinate space (rects.reference / state.x/y) is
    // offset from getBoundingClientRect()'s viewport space by a constant -
    // e.g. the offset parent has scrolled, or sits below the top of the page.
    installVisualViewport({ scale: 1, offsetLeft: 0, offsetTop: 0, width: 200, height: 900 });
    const scenario: Scenario = {
      x: 500, y: 500, floatingWidth: 60, floatingHeight: 20, // offsetParent-relative, far from viewport-space numbers
      referenceRect: { x: 500, y: 540 }, // same offsetParent-relative space as x/y
      referenceViewportRect: { left: 20, top: 100, width: 10, height: 10 }, // viewport-relative: delta is (-480, -440)
    };
    // Un-clamped visible rect: left = x + deltaX = 500 + (20-500) = 20; top =
    // y + deltaY = 500 + (100-540) = 60 - both already well inside [0,200]x[0,900].
    expect(runClamp(scenario)).toEqual({});
  });
});

describe('getStickyToolShellRect', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('returns null when no [data-tool-shell] is mounted', () => {
    expect(getStickyToolShellRect()).toBeNull();
  });

  it('returns the rect of the mounted [data-tool-shell] element', () => {
    const el = document.createElement('div');
    el.setAttribute('data-tool-shell', '');
    Object.defineProperty(el, 'getBoundingClientRect', { value: () => ({ bottom: 77 }) });
    document.body.appendChild(el);
    expect(getStickyToolShellRect()?.bottom).toBe(77);
  });
});
