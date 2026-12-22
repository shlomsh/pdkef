/**
 * Fill mode (PDK-208): which element paints over which, so the page on screen matches the file.
 *
 * The export draws elements in the order they were made. Fill mode keeps the page's text in
 * reading order in the DOM, after everything else, because the iPhone's arrows, Tab and VoiceOver
 * follow the DOM, and that alone painted every text over a whiteout drawn on top of it. So what
 * hides a text it can touch, and was made after it, goes one layer (z-index) above that text, and
 * whatever is made on top of it later is at least as high. Nothing in the DOM moves.
 *
 * A whiteout hides, and so does a signature picture that kept its paper (solidPicture.ts). Shapes are
 * hollow, and lines, marks and other signatures are ink on a clear ground: they hide nothing, and
 * above a text they would take its clicks, and drop its field from the iPhone's arrows, which skip a
 * field whose centre something else covers.
 *
 * Only elements that can touch are compared, so the numbers count what is piled up in one place, not
 * what is on the page. How wide a text is drawn is only known on screen, so a text counts as the whole row.
 */
import type { EditorElement } from '#editor/model/editorModel.ts';
import { DEFAULT_FONT_SIZE_PT, TEXT_BOX_LINE_HEIGHT_EM } from '#editor/model/signGeometry.js';

interface Area { left: number; right: number; top: number; bottom: number }

/** The part of the page an element can take, in page percent. */
function areaOf(element: EditorElement, pageHeightPoints: number): Area {
  if (element.type === 'line') {
    const { x1, x2, y1, y2 } = element;
    return { left: Math.min(x1, x2), right: Math.max(x1, x2), top: Math.min(y1, y2), bottom: Math.max(y1, y2) };
  }
  const { top } = element;
  if (element.type === 'text') {
    const lines = element.text.split('\n').length;
    const height = lines * (element.fontSize ?? DEFAULT_FONT_SIZE_PT) * TEXT_BOX_LINE_HEIGHT_EM;
    return { left: 0, right: 100, top, bottom: top + (height / pageHeightPoints) * 100 };
  }
  return { left: element.left, right: element.left + (element.width ?? 100), top, bottom: top + (element.height ?? 100) };
}

const touch = (a: Area, b: Area): boolean =>
  a.left <= b.right && b.left <= a.right && a.top <= b.bottom && b.top <= a.bottom;

/**
 * Under the comment marker (18), the field being typed in (19) and the site header (20).
 * @testSeam
 */
export const MAX_LAYER = 17;

/**
 * One page's elements, in the order they were made, each with the layer it paints on (1 is the lowest).
 * `solidPictures` holds the data URLs of the signature pictures that hide what is under them.
 */
export function paintLayers(
  elements: EditorElement[], pageHeightPoints: number, solidPictures: ReadonlySet<string> = new Set(),
): Map<string, number> {
  const layers = new Map<string, number>();
  const below: { area: Area; type: EditorElement['type']; layer: number }[] = [];
  for (const element of elements) {
    const area = areaOf(element, pageHeightPoints);
    const hides = element.type === 'whiteout' || (element.type === 'signature' && solidPictures.has(element.dataUrl));
    let layer = 1;
    for (const under of below) {
      if (!touch(area, under.area)) continue;
      // Text comes last in the DOM, so on the same layer it is already above everything but text.
      layer = Math.max(layer, under.type === 'text' && hides ? under.layer + 1 : under.layer);
    }
    layer = Math.min(layer, MAX_LAYER);
    layers.set(element.id, layer);
    below.push({ area, type: element.type, layer });
  }
  return layers;
}
