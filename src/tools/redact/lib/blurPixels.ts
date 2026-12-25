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
 *
 * Both ways walk the pixels in the order memory holds them: going down one column at a time read a new row at every
 * step, and most of a page-sized box's time went there.
 */
export function blurPixels({ data, width, height }: Pick<ImageData, 'data' | 'width' | 'height'>, radius: number): void {
  const other = new Uint8ClampedArray(data.length);
  for (const reach of boxReaches(radius)) {
    blurAcross(data, other, width, height, reach);
    blurDown(other, data, width, height, reach);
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

type Pixels = ImageData['data'];

/** One box blur along every row: each pixel becomes the mean of the pixels within `reach` of it. */
function blurAcross(from: Pixels, to: Pixels, width: number, height: number, reach: number): void {
  const span = 2 * reach + 1;
  for (let y = 0; y < height; y += 1) {
    const first = y * width * 4;
    const last = first + (width - 1) * 4;
    let red = from[first] * (reach + 1);
    let green = from[first + 1] * (reach + 1);
    let blue = from[first + 2] * (reach + 1);
    for (let i = 1; i <= reach; i += 1) {
      const at = Math.min(first + i * 4, last);
      red += from[at]; green += from[at + 1]; blue += from[at + 2];
    }
    for (let at = first; at <= last; at += 4) {
      to[at] = red / span; to[at + 1] = green / span; to[at + 2] = blue / span; to[at + 3] = 255;
      const next = Math.min(at + (reach + 1) * 4, last);
      const gone = Math.max(at - reach * 4, first);
      red += from[next] - from[gone]; green += from[next + 1] - from[gone + 1]; blue += from[next + 2] - from[gone + 2];
    }
  }
}

/** The same down every column, all columns together: one running sum for each value of a row. */
function blurDown(from: Pixels, to: Pixels, width: number, height: number, reach: number): void {
  const span = 2 * reach + 1;
  const row = width * 4;
  const sums = new Int32Array(row);
  for (let x = 0; x < row; x += 1) sums[x] = from[x] * (reach + 1);
  for (let i = 1; i <= reach; i += 1) {
    const at = Math.min(i, height - 1) * row;
    for (let x = 0; x < row; x += 1) sums[x] += from[at + x];
  }
  for (let y = 0; y < height; y += 1) {
    const at = y * row;
    const next = Math.min(y + reach + 1, height - 1) * row;
    const gone = Math.max(y - reach, 0) * row;
    for (let x = 0; x < row; x += 1) {
      to[at + x] = sums[x] / span;
      sums[x] += from[next + x] - from[gone + x];
    }
  }
}
