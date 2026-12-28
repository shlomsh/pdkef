import { h } from 'preact';
import { blurFraction, type BlurStrength } from '../model/blurStrength.ts';
import { strokeSvgInPoints } from '../model/strokeGeometry.ts';
import type { BlurStrokeElement, RoundEnds, WhiteoutStrokeElement } from '../model/editorModel.ts';

/**
 * Visual interior for a Redact box. Geometry, handles, and toolbars stay in
 * the workspace adapter; per-type fill/filter/border treatment belongs to the
 * type (E7.4 - this is the sole paint owner for fill/blur/border, so a host
 * component must never re-derive these from `element.type` itself).
 *
 * Whiteout has no border at all (RED-51): its outlines under
 * the mouse and when selected (PDK-188) are workspace chrome owned by PdfRedactTool.module.css's
 * `.redact-box--whiteout` (outlines, so they take no space), not a
 * redaction-surface visual.
 *
 * Blur's radius is a fraction of the box's own height, from blurStrength.ts, worked out from the size of the words it covers.
 * Applying it in container query units (`cqh`, against a `containerType:
 * 'size'` ancestor) means the on-screen blur scales with the box exactly as
 * the export does, at any zoom, instead of a fixed pixel radius that only
 * matched at one size.
 *
 * RED-24: the fraction itself now depends on the box's height in page
 * points (`boxHeightPt`), not just its strength, because of the 24pt floor
 * in blurStrength.ts - a box under the floor needs a bigger fraction of
 * itself blurred to reach the same absolute radius. When the caller doesn't
 * know the box's height in points yet, `boxHeightPt` is left undefined and
 * `blurFraction` falls back to the plain, unfloored factor.
 */
function blurFilter(strength: unknown, boxHeightPt?: number, basisPt?: number): string {
  // Rounded so boxes of the same size write the same string, whatever float
  // noise their percent geometry carries.
  const fraction = Number(blurFraction(strength, boxHeightPt ?? NaN, basisPt).toFixed(4));
  return `blur(calc(${fraction} * 100cqh))`;
}

/**
 * RED-30: the slider's live paint. While the knob moves, the box's blur layer
 * is rewritten straight in the DOM (the gesture golden rule: no state, no
 * store per input event); the one commit on release re-renders the same
 * string. The box is found by `data-redact-box-id`, so it works from a
 * toolbar portalled out of the box. Returns whether a layer was painted.
 */
export function paintBlurStrength(root: ParentNode, elementId: string, strength: number): boolean {
  const box = Array.from(root.querySelectorAll<HTMLElement>('[data-redact-box-id]'))
    .find((node) => node.dataset.redactBoxId === elementId);
  const layer = box?.querySelector<HTMLElement>('.redact-surface__blur');
  if (!layer) return false;
  const { boxHeightPt, basisPt } = layer.dataset;
  const filter = blurFilter(strength, boxHeightPt ? Number(boxHeightPt) : undefined, basisPt ? Number(basisPt) : undefined);
  layer.style.backdropFilter = filter;
  layer.style.setProperty('-webkit-backdrop-filter', filter);
  return true;
}

/**
 * RED-53: the colour picker's live paint, the same contract as
 * paintBlurStrength. While the native picker is open, a whiteout box's fill
 * (or a whiteout stroke's line) is rewritten straight in the DOM; the one
 * commit when it closes re-renders the same colour. Returns whether anything
 * was painted.
 */
export function paintWhiteoutColor(root: ParentNode, elementId: string, color: string): boolean {
  const box = Array.from(root.querySelectorAll<HTMLElement>('[data-redact-box-id]'))
    .find((node) => node.dataset.redactBoxId === elementId);
  const fill = box?.querySelector<HTMLElement>('.redact-surface--whiteout');
  if (fill) {
    fill.style.backgroundColor = color;
    return true;
  }
  const line = box?.querySelector('.redact-surface--whiteoutStroke path');
  if (!line) return false;
  line.setAttribute('stroke', color);
  return true;
}

function blurLayer(strength?: BlurStrength, boxHeightPt?: number, basisPt?: number) {
  const filter = blurFilter(strength, boxHeightPt, basisPt);
  return h('div', {
    class: 'redact-surface__blur',
    'data-box-height-pt': boxHeightPt === undefined ? undefined : String(boxHeightPt),
    'data-basis-pt': basisPt === undefined ? undefined : String(basisPt),
    style: {
      position: 'absolute',
      inset: 0,
      pointerEvents: 'none',
      borderRadius: 'inherit',
      backdropFilter: filter,
      WebkitBackdropFilter: filter,
    },
  });
}

/** A copy of a brush stroke: round at its ends, with no outline. redact.js traces the same shape on the export canvas. */
function brushLook([left, right]: RoundEnds) {
  const [l, r] = [`${left * 100}%`, `${right * 100}%`];
  return { border: 'none', borderRadius: `${l} ${r} ${r} ${l} / 50%` };
}

export function renderRedactionSurface(kind: 'blackout' | 'blur' | 'whiteout', color?: string, strength?: BlurStrength, boxHeightPt?: number, roundEnds?: RoundEnds, basisPt?: number) {
  const isBlur = kind === 'blur';
  const isWhiteout = kind === 'whiteout';
  return h('div', {
    class: `redact-surface redact-surface--${kind}`,
    style: {
      position: 'absolute',
      inset: 0,
      pointerEvents: 'none',
      containerType: 'size',
      backgroundColor: isBlur ? 'rgba(255,255,255,0.1)' : (color || (isWhiteout ? '#ffffff' : '#000000')),
      backdropFilter: 'none',
      WebkitBackdropFilter: 'none',
      border: isBlur ? '1px solid rgba(0,0,0,0.2)' : (isWhiteout ? 'none' : '1px solid #333'),
      ...(roundEnds && brushLook(roundEnds)),
    },
  }, isBlur ? blurLayer(strength, boxHeightPt, basisPt) : null);
}

/**
 * Paint for the in-progress drag-draw preview, before a box becomes a real
 * element - deliberately not identical to renderRedactionSurface's committed
 * look (translucent, dashed, reads as "not final yet"), but the same module
 * should decide that for every type. This used to be a second copy living in
 * PdfRedactTool.tsx that re-derived fill/blur/border from `drawingState.type`
 * with its own raw color literals, in the one file the sole-owner comment
 * above does not reach.
 */
export function redactionDrawingPreviewStyle(kind: 'blackout' | 'blur' | 'whiteout', color?: string) {
  const isBlur = kind === 'blur';
  const isWhiteout = kind === 'whiteout';
  return {
    backgroundColor: isBlur ? 'rgba(255,255,255,0.1)' : (isWhiteout ? color : 'rgba(0, 0, 0, 0.7)'),
    opacity: isWhiteout && color !== '#000000' ? 0.7 : 1,
    containerType: isBlur ? 'size' : undefined,
    backdropFilter: 'none',
    WebkitBackdropFilter: 'none',
    border: isBlur || isWhiteout ? '2px dashed #000' : '2px dashed #ff4757',
  };
}

/**
 * The preview's blur layer content, or null for non-blur kinds.
 *
 * `boxHeightPt` is normally left undefined here: the drag-draw preview's own
 * geometry is written straight to the DOM during the gesture (the golden
 * rule - see controller.ts), never through this component's own re-render,
 * so no render of this preview ever has a live, correct box height to give
 * `blurFraction`. `blurFraction` reads that absence as "not known yet" and
 * falls back to the plain factor, which is what the preview showed before
 * RED-24 too.
 */
export function renderRedactionDrawingPreviewContent(kind: 'blackout' | 'blur' | 'whiteout', strength?: BlurStrength, boxHeightPt?: number) {
  return kind === 'blur' ? blurLayer(strength, boxHeightPt) : null;
}

/**
 * RED-32: a brush stroke's paint. Both kinds draw the same round-capped,
 * round-joined polyline that redact.js strokes on the export canvas, in page
 * points inside the stroke's own bbox, so the brush stays round at any zoom.
 *
 * A whiteout stroke is an inline SVG path in its color. A blur stroke is the
 * blur box's backdrop-filter, masked to the stroke shape with `mask-image`
 * (an SVG data URI of the same path; img-src already allows `data:`), its
 * radius the blur rule applied to the brush diameter. The page's size in
 * points is needed to convert percent geometry to points; a host that does
 * not know the width yet (Redact once passed 0) gets a US Letter ratio from
 * the height rather than a wrong-shaped brush.
 */
export function renderStrokeSurface(
  stroke: BlurStrokeElement | WhiteoutStrokeElement,
  pageWidthPt?: number,
  pageHeightPt?: number,
) {
  const heightPt = pageHeightPt && pageHeightPt > 0 ? pageHeightPt : 792;
  const widthPt = pageWidthPt && pageWidthPt > 0 ? pageWidthPt : heightPt * (612 / 792);
  const svg = strokeSvgInPoints(stroke, widthPt, heightPt);

  if (stroke.type === 'whiteoutStroke') {
    return h('svg', {
      class: 'redact-surface redact-surface--whiteoutStroke',
      viewBox: svg.viewBox,
      preserveAspectRatio: 'none',
      'aria-hidden': 'true',
      style: { position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' },
    }, h('path', {
      d: svg.d,
      fill: 'none',
      stroke: stroke.color || '#ffffff',
      'stroke-width': svg.strokeWidth,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    }));
  }

  const maskSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${svg.viewBox}" preserveAspectRatio="none">`
    + `<path d="${svg.d}" fill="none" stroke="#000" stroke-width="${svg.strokeWidth}" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const mask = `url("data:image/svg+xml,${encodeURIComponent(maskSvg)}")`;
  // Radius = blurFraction(strength, diameter) x diameter, in points; the
  // container's height in points turns it into the fraction of 100cqh.
  const bboxHeightPt = (stroke.height / 100) * heightPt;
  const radiusPt = blurFraction(stroke.strength, stroke.sizePt) * stroke.sizePt;
  const fraction = bboxHeightPt > 0 ? Number((radiusPt / bboxHeightPt).toFixed(4)) : 0;
  const filter = `blur(calc(${fraction} * 100cqh))`;
  return h('div', {
    class: 'redact-surface redact-surface--blurStroke',
    style: { position: 'absolute', inset: 0, pointerEvents: 'none', containerType: 'size' },
  }, h('div', {
    class: 'redact-surface__blur',
    style: {
      position: 'absolute',
      inset: 0,
      pointerEvents: 'none',
      backgroundColor: 'rgba(255,255,255,0.1)',
      backdropFilter: filter,
      WebkitBackdropFilter: filter,
      maskImage: mask,
      WebkitMaskImage: mask,
      maskSize: '100% 100%',
      WebkitMaskSize: '100% 100%',
      maskRepeat: 'no-repeat',
      WebkitMaskRepeat: 'no-repeat',
    },
  }));
}
