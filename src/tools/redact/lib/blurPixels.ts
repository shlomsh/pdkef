/**
 * Blurs an opaque picture in place, as strongly as a CSS `blur(<radius>px)`. The size comes with the pixels, never from
 * the box they were cut for, whose edges fall between pixels.
 *
 * Painted by hand because Safari's canvas has no `filter`: it ignores the property without an error, so the
 * export once saved every blurred word sharp there (PDK-203). One path for every browser, so the saved blur is
 * the same everywhere and a test in one engine speaks for the others.
 *
 * Three box blurs each way come within a few percent of a Gaussian, and a running sum makes the cost the
 * same at any radius. Past an edge the edge pixel repeats, so a flat colour stays flat up to it.
 */
export function blurPixels({ data, width, height }: Pick<ImageData, 'data' | 'width' | 'height'>, radius: number): void {
  const other = new Uint8ClampedArray(data.length);
  for (const reach of boxReaches(radius)) {
    blurLines(data, other, { length: width, step: 4, lines: height, lineStep: width * 4 }, reach);
    blurLines(other, data, { length: height, step: width * 4, lines: width, lineStep: 4 }, reach);
  }
}

/** How far each of three box blurs reaches to add up to a Gaussian of this deviation; never a blur that does nothing. */
function boxReaches(deviation: number): number[] {
  const ideal = Math.sqrt(4 * deviation * deviation + 1);
  const short = Math.floor((ideal - 1) / 2);
  const size = 2 * short + 1;
  const shorts = Math.round((12 * deviation * deviation - 3 * size * size - 12 * size - 9) / (-4 * size - 4));
  return [0, 1, 2].map((pass) => Math.max(1, pass < shorts ? short : short + 1));
}

interface Lines {
  /** Pixels in a line, and the distance in the array from one to the next. */
  length: number;
  step: number;
  /** Lines in the picture, and the distance from one to the next. */
  lines: number;
  lineStep: number;
}

/** One box blur along every line: each pixel becomes the mean of the pixels within `reach` of it. */
function blurLines(from: ImageData['data'], to: ImageData['data'], { length, step, lines, lineStep }: Lines, reach: number): void {
  const span = 2 * reach + 1;
  for (let line = 0; line < lines; line += 1) {
    for (let channel = 0; channel < 3; channel += 1) {
      const first = line * lineStep + channel;
      const last = first + (length - 1) * step;
      let sum = from[first] * (reach + 1);
      for (let i = 1; i <= reach; i += 1) sum += from[Math.min(first + i * step, last)];
      for (let i = 0, at = first; i < length; i += 1, at += step) {
        to[at] = sum / span;
        sum += from[Math.min(at + (reach + 1) * step, last)] - from[Math.max(at - reach * step, first)];
      }
    }
    for (let at = line * lineStep + 3, i = 0; i < length; i += 1, at += step) to[at] = 255;
  }
}
