/**
 * Fill mode (PDK-208): which element paints over which, so the page on screen matches the file.
 *
 * The export draws elements in the order they were made. Fill mode keeps the page's text in
 * reading order in the DOM, after everything else, because the iPhone's arrows, Tab and VoiceOver
 * follow the DOM, and that alone painted every text over a whiteout drawn on top of it. So an
 * element made after a text it can touch goes one layer (z-index) above that text, and a text made
 * later still shares or passes that layer. Nothing in the DOM moves.
 *
 * Only elements whose heights on the page meet are compared, so the numbers count what is piled
 * up in one place, not what is on the page, and stay well under the selected element's own 50.
 */
import type { EditorElement } from '#editor/model/editorModel.ts';
import { DEFAULT_FONT_SIZE_PT, TEXT_BOX_LINE_HEIGHT_EM } from '#editor/model/signGeometry.js';

/** The part of the page's height an element takes, in page percent. */
function rowsOf(element: EditorElement, pageHeightPoints: number): [top: number, bottom: number] {
  if (element.type === 'line') return [Math.min(element.y1, element.y2), Math.max(element.y1, element.y2)];
  if (element.type === 'text') {
    const lines = element.text.split('\n').length;
    const height = lines * (element.fontSize ?? DEFAULT_FONT_SIZE_PT) * TEXT_BOX_LINE_HEIGHT_EM;
    return [element.top, element.top + (height / pageHeightPoints) * 100];
  }
  return [element.top, element.top + (element.height ?? 100)];
}

/** One page's elements, in the order they were made, each with the layer it paints on (1 is the lowest). */
export function paintLayers(elements: EditorElement[], pageHeightPoints: number): Map<string, number> {
  const layers = new Map<string, number>();
  const below: { rows: [number, number]; isText: boolean; layer: number }[] = [];
  for (const element of elements) {
    const rows = rowsOf(element, pageHeightPoints);
    const isText = element.type === 'text';
    let layer = 1;
    for (const under of below) {
      if (under.rows[0] > rows[1] || under.rows[1] < rows[0]) continue;
      // Text comes last in the DOM, so on the same layer it is already above everything but text.
      layer = Math.max(layer, under.isText && !isText ? under.layer + 1 : under.layer);
    }
    layers.set(element.id, layer);
    below.push({ rows, isText, layer });
  }
  return layers;
}
