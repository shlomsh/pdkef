import type { BlurStrength } from './blurStrength.ts';

// Shared element model for the Sign/Redact canvas editors, expressed as a
// discriminated union over the flat `type` field. This is the first TypeScript
// foothold (backlog E4.1) toward a framework-agnostic editor core (E4.2) and a
// per-type registry (E4.3). Nothing here runs — it's a types-only description of
// the plain objects the editors already produce and consume.
//
// Field shapes are read from reality, not invented:
//   - creation:  src/tools/sign/hooks/useWorkspaceGestures.ts (text/mark/line/shape/whiteout
//                factories) and PdfSignTool.tsx `placeSignatureAt` (signature).
//   - rendering: Sign's node components (passed to registry/renderers.ts's
//                createElementRenderers; see its own header comment).
//   - export:    src/tools/sign/lib/sign.js `signPdf` (the bake-out reads these fields).
//   - geometry:  DraggableWrapper.tsx drag/resize (left/top/width/height percents,
//                x1..y2 line endpoints, aspectRatio, fontSize).
//
// Repo conventions this encodes (see CLAUDE.md / project memory):
//   - `type` is the geometry discriminator directly; there is no nested "shape"
//     wrapper (the old shape/shapeType split is gone).
//   - box-like elements carry a bbox (top/left/width/height as percentages of the
//     page wrapper); a line carries ordered endpoints (x1,y1 -> x2,y2), also in
//     page-relative percentages, and no bbox.

/** The set of element kinds the editor knows how to place, render, and bake. */
export type ElementType =
  | 'text'
  | 'rectangle'
  | 'ellipse'
  | 'line'
  // Stored name: drafts and app style keep 'symbol' so a draft from any version still loads (SIGN-50).
  | 'symbol'
  | 'signature'
  | 'whiteout'
  | 'blackout'
  | 'blur'
  | 'blurStroke'
  | 'whiteoutStroke'
  | 'highlight'
  | 'comment';

/**
 * Element kinds the Sign workspace can arm for placement, plus `'date'`: not
 * a distinct element type (there is no `DateElement`), just another way to
 * arm the text tool - `useWorkspaceGestures.ts` resolves it to the `text`
 * registry definition and prefills the placed `TextElement`'s content. See
 * `dateFormatId`/`dateValue` below.
 */
export type SignToolType = Exclude<ElementType, 'blackout' | 'blur' | 'blurStroke' | 'whiteoutStroke'> | 'date';

/** Tool identifiers exposed by the destructive Redact workspace. */
export type RedactToolType = 'delete' | 'blackout' | 'blur' | 'whiteout';

/** Mark glyphs (MarkNode.tsx). `symbolType` is a legacy alias still tolerated. */
export type MarkGlyph = 'check' | 'x' | 'dot';

/** Text flow direction; `null`/absent means "auto-detect from content" (sign.js). */
export type TextDirection = 'ltr' | 'rtl';

/** Where text sits inside a box that has room to place it (textLayout's getTextAlign). */
export type TextAlign = 'left' | 'center' | 'right';

/**
 * Fields common to every element. Percentages are relative to the page wrapper
 * the element lives in; `pageIndex` selects which PDF page it's baked onto.
 */
interface ElementBase {
  id: string;
  type: ElementType;
  pageIndex: number;
  /** Hex color (e.g. `#1463ff`); each variant has its own default fallback. */
  color?: string;
}

/**
 * Axis-aligned bounding box shared by every non-line element. All four values
 * are percentages of the page wrapper (width for left/width, height for
 * top/height). For RTL text, `left` is the anchored *right* edge — see
 * DraggableWrapper.tsx's positioning comment — but the field name is unchanged.
 */
interface BoxGeometry {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** A text box. Width/height are intrinsic (CSS `auto`), so they aren't stored. */
export interface TextElement extends ElementBase {
  type: 'text';
  left: number;
  top: number;
  /** Current text content; the source of truth for effective direction. */
  text: string;
  /** Font size in PDF points. */
  fontSize?: number;
  fontFamily?: string;
  /**
   * False until the person chooses a family in the font menu. A fresh field
   * can therefore follow the text's script without interrupting typing;
   * once a family is picked, that choice is preserved and any fallback stays
   * visible as an explanation rather than silently replacing it.
   *
   * Omitted is intentionally treated as an existing, deliberate choice so
   * older saved drafts retain their current review behaviour.
   */
  fontFamilyExplicit?: boolean;
  fontWeight?: 'normal' | 'bold';
  fontStyle?: 'normal' | 'italic';
  /** Explicit direction seed; absent lets sign.js auto-detect from `text`. */
  textDirection?: TextDirection;
  /** Height/width ratio used during resize (falls back to ASPECT_RATIO_TEXT). */
  aspectRatio?: number;
  /**
   * Comb layout: one character per cell, centred, across an explicit span.
   * For pre-printed forms whose boxes have a pitch no font happens to match.
   * Absent means intrinsically sized as normal - dragging a side handle is
   * the only thing that ever sets this (see comb.js's isComb, the single
   * place that treats "has a width" as "is a comb").
   */
  width?: number;
  /**
   * Explicit cell count. Absent means "follow the text", which is right
   * whenever the field has exactly as many boxes as there are characters;
   * set it only for a field with cells left blank.
   */
  combCells?: number;
  /**
   * A printed field's span, for a box placed on a detected free-text cell
   * (MOBI-11): the box is at least this wide, so it fills the cell from edge
   * to edge and its text aligns inside it - left for LTR, right for RTL -
   * the way a value written into a form's box does. Deliberately not `width`,
   * which is what makes a box a comb; this box lays its text out as plain
   * text and grows past the span if more is typed than fits, exactly as a
   * free box grows. Absent on a box placed by hand.
   */
  minWidth?: number;
  /**
   * Where the text sits, when the person has chosen: absent follows the
   * form's direction - see textLayout's getTextAlign. A field-spanned box
   * (`minWidth`) aligns within its cell; a free box's lines align within
   * its own widest line. A comb places one character per cell, so it has
   * nowhere for this to show.
   */
  textAlign?: TextAlign;
  /**
   * Set only on a box created by the 'date' tool: which of `dateFormat.ts`'s
   * `DateFormatId`s `text` was last rendered in, kept as a plain string here
   * (this model has no dependency on `editor/text/`) so a format switch
   * (ElementToolbar.tsx's cycling control) can regenerate `text` from
   * `dateValue` instead of guessing at the string the person is looking at.
   * Absent on an ordinary text box - a box is "date-flavored" exactly when
   * both this and `dateValue` are set.
   */
  dateFormatId?: string;
  /** The calendar day this box was placed with, `YYYY-MM-DD`, in local time. */
  dateValue?: string;
}

/** One covered line of a highlight, in percent of the highlight element's own box. */
export interface HighlightBand { left: number; top: number; width: number; height: number }

/** SIGN-46: the line band. The element's box is the bands' union, so a move moves them all. */
export interface HighlightElement extends ElementBase, BoxGeometry {
  type: 'highlight';
  color: string;
  bands: HighlightBand[];
  /** SIGN-44: the swiped text's reading direction, so the comment number sits where the passage starts. Absent is LTR. */
  direction?: 'ltr' | 'rtl';
  /** READ-03: absent is a highlight band; `'underline'` draws and exports a line at each band's bottom. READ-14: `'pencil'` hatches each band in the mark's color. */
  style?: 'underline' | 'pencil';
  /** READ-03: 0.3 to 1, absent is 1. */
  opacity?: number;
  /** READ-04: an underline's line width in PDF points, within UNDERLINE_WIDTH; absent is its default. */
  strokeWidth?: number;
  /** READ-11: absent is a clean band or line; `'sketch'` draws it as by hand (`#editor/geometry/sketchStroke.ts`), on screen, in print and in the PDF. */
  stroke?: 'sketch';
}

/** What a comment hangs on: a passage of page text, another element, or a spot on the page. */
export type CommentAnchor =
  | { kind: 'passage'; bands: HighlightBand[]; direction?: 'ltr' | 'rtl' } // bands in % of the element box, like a highlight
  | { kind: 'element'; elementId: string }
  | { kind: 'point' };

/** A comment, its own element parallel to a highlight (docs/sign-comments-model.md). */
export interface CommentElement extends ElementBase, BoxGeometry {
  type: 'comment';
  /** '' only while a new card is open; never saved blank. */
  comment: string;
  /** Epoch ms of the last saved edit, exported as /M, never shown. */
  commentedAt?: number;
  anchor: CommentAnchor;
}

/** A stroked rectangle outline. */
export interface RectangleElement extends ElementBase, BoxGeometry {
  type: 'rectangle';
  strokeWidth?: number;
  aspectRatio?: number;
}

/** A stroked ellipse outline. */
export interface EllipseElement extends ElementBase, BoxGeometry {
  type: 'ellipse';
  strokeWidth?: number;
  aspectRatio?: number;
}

/**
 * A straight line defined by two ordered endpoints (percentages of the page
 * wrapper). Lines carry no bbox — they render and bake straight from x1..y2.
 */
export interface LineElement extends ElementBase {
  type: 'line';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  strokeWidth?: number;
}

/** A check / cross / dot glyph placed as a square-ish box. */
export interface MarkElement extends ElementBase, BoxGeometry {
  type: 'symbol';
  /** Preferred glyph field. */
  mark?: MarkGlyph;
  /** Legacy glyph field still read by MarkNode.tsx (`cross` -> `x`). */
  symbolType?: string;
  aspectRatio?: number;
}

/** A rasterized (drawn/typed/uploaded) signature image. */
export interface SignatureElement extends ElementBase, BoxGeometry {
  type: 'signature';
  /** PNG data URL of the signature ink (recolored on export if tinted). */
  dataUrl: string;
  aspectRatio?: number;
}

/** Where a whiteout's colour comes from: 'auto' follows the page around the box, 'custom' keeps the chosen colour; absent means custom. */
export type ColorMode = 'auto' | 'custom';

/** The share of a box's width that is round at its left and at its right end. */
export type RoundEnds = readonly [number, number];

/** Redact's copy of a brush stroke is a box that looks like one: round ends, no outline (brushEnds.ts). Absent on a box that was drawn. */
interface BrushLook { roundEnds?: RoundEnds; }

/** An opaque fill box that covers underlying content (Redact reuses this). */
export interface WhiteoutElement extends ElementBase, BoxGeometry, BrushLook {
  type: 'whiteout';
  /** 'auto' follows the page colour around the box; absent or 'custom' keeps the chosen colour. */
  colorMode?: ColorMode;
}

/** Opaque destructive-redaction box, flattened by redact.js on export. */
export interface BlackoutElement extends ElementBase, BoxGeometry { type: 'blackout'; }

/** Blurred destructive-redaction box, flattened by redact.js on export.
 * `strength` picks the blur level (blurStrength.ts); absent means the default (0.4); a draft saved before RED-30 may still hold light|medium|strong, which blurStrength.ts resolves.
 * `blurBasis` is the height the strength is a share of, in percent of the page like `height`: it follows the size of the words covered (Redact's blurBasisUnder.ts). Null where there were none to measure, 'unread' until its page is drawn, and absent on older boxes: the box's own height counts. */
export interface BlurElement extends ElementBase, BoxGeometry, BrushLook { type: 'blur'; strength?: BlurStrength; blurBasis?: number | null | 'unread'; }

/**
 * RED-32: a brush stroke's own geometry. `points` are page percents (0..100,
 * x then y), already simplified on commit (strokeGeometry.ts). `sizePt` is
 * the brush DIAMETER in page points, so a stroke is the same width on the
 * page at any zoom. The element's BoxGeometry is the stroke's bbox including
 * the brush radius, so selection, hit-testing and history work unchanged.
 */
interface StrokeGeometry {
  points: [number, number][];
  sizePt: number;
}

/** A blur brush stroke; `strength` as on a blur box (blurStrength.ts). */
export interface BlurStrokeElement extends ElementBase, BoxGeometry, StrokeGeometry {
  type: 'blurStroke';
  strength?: BlurStrength;
}

/** A whiteout brush stroke, painted opaque in `color`. */
export interface WhiteoutStrokeElement extends ElementBase, BoxGeometry, StrokeGeometry {
  type: 'whiteoutStroke';
  color: string;
}

/**
 * The full editor element model: a discriminated union keyed on `type`. Narrow
 * with `el.type === '...'` to reach a variant's specific fields.
 */
export type EditorElement =
  | TextElement
  | RectangleElement
  | EllipseElement
  | LineElement
  | MarkElement
  | SignatureElement
  | WhiteoutElement
  | BlackoutElement
  | BlurElement
  | BlurStrokeElement
  | WhiteoutStrokeElement
  | HighlightElement
  | CommentElement;

/**
 * Mutable fields for an existing element. Identity, type, and page placement
 * deliberately cannot be changed through an ordinary editor update; callers
 * that need a different element kind must create a replacement explicitly.
 *
 * The conditional keeps a patch tied to its variant when a caller has already
 * narrowed an element (for example, a TextNode cannot submit line endpoints).
 */
export type EditorElementPatch<T extends EditorElement = EditorElement> =
  T extends unknown ? Partial<Omit<T, 'id' | 'type' | 'pageIndex'>> : never;
