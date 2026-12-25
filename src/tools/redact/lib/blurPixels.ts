/**
 * Blurs an opaque picture in place, as strongly as a CSS `blur(<radius>px)`. The size comes with the pixels, never from
 * the box they were cut for, whose edges fall between pixels.
 *
 * Painted by hand because Safari's canvas has no `filter`: it ignores the property without an error, so the
 * export once saved every blurred word sharp there (PDK-203). One path for every browser, so the saved blur is
 * the same everywhere and a test in one engine speaks for the others.
 *
 * Three box blurs each way come within a few percent of a Gaussian, and a running sum makes the cost the
 * same at any radius. Past an edge the edge pixel (of the smaller picture, for a wide blur) repeats, so a flat colour stays flat up to it.
 *
 * Both ways walk the pixels in the order memory holds them: going down one column at a time read a new row at every
 * step, and most of a page-sized box's time went there.
 *
 * A wide blur leaves no detail finer than itself, so it is worked out on a smaller picture and stretched back (PDK-249).
 */
export function blurPixels(picture: Picture, radius: number): void {
  const cell = Math.max(1, Math.floor(radius / CELLS_PER_RADIUS));
  if (cell === 1) { blurEveryPixel(picture, radius); return; }
  const small = shrink(picture, cell);
  blurEveryPixel(small, radius / cell);
  stretch(small, picture, cell);
}

type Picture = Pick<ImageData, 'data' | 'width' | 'height'>;

/**
 * How many of the smaller picture's pixels a radius spans at least. With 4, stripes about as wide as a pixel of the smaller
 * picture came back as a faint ripple (up to 9 levels of 255) that the full-size blur had removed.
 */
const CELLS_PER_RADIUS = 8;

function blurEveryPixel({ data, width, height }: Picture, radius: number): void {
  const other = new Uint8ClampedArray(data.length);
  for (const reach of boxReaches(radius)) {
    blurAcross(data, other, width, height, reach);
    blurDown(other, data, width, height, reach);
  }
}

/** The picture with every `cell` by `cell` square as one pixel, their mean; the last row and column may hold fewer. */
function shrink({ data, width, height }: Picture, cell: number): Picture {
  const small = { width: Math.ceil(width / cell), height: Math.ceil(height / cell) };
  const out = new Uint8ClampedArray(small.width * small.height * 4);
  const sums = new Uint32Array(small.width * 4);
  for (let y = 0; y < small.height; y += 1) {
    sums.fill(0);
    const bottom = Math.min(height, (y + 1) * cell);
    for (let from = y * cell; from < bottom; from += 1) {
      let at = from * width * 4;
      for (let x = 0; x < width; x += 1, at += 4) {
        const to = Math.floor(x / cell) * 4;
        sums[to] += data[at]; sums[to + 1] += data[at + 1]; sums[to + 2] += data[at + 2];
      }
    }
    for (let x = 0; x < small.width; x += 1) {
      const count = (Math.min(width, (x + 1) * cell) - x * cell) * (bottom - y * cell);
      const to = (y * small.width + x) * 4;
      for (let channel = 0; channel < 3; channel += 1) out[to + channel] = sums[x * 4 + channel] / count;
      out[to + 3] = 255;
    }
  }
  return { data: out, ...small };
}

/** Where a full-size row or column falls between two of the smaller picture's, and how far towards the second. */
function between(at: number, cell: number, count: number) {
  const place = Math.min(count - 1, Math.max(0, (at + 0.5) / cell - 0.5));
  const first = Math.floor(place);
  return { first, second: Math.min(count - 1, first + 1), share: place - first };
}

/** Draws `small` over the whole of `picture`, blending evenly from each of its pixels to the next, so no square shows. */
function stretch(small: Picture, picture: Picture, cell: number): void {
  const { data, width, height } = picture;
  const row = width * 4;
  const columns = Array.from({ length: width }, (_, x) => between(x, cell, small.width));
  /** One of the smaller picture's rows, as wide as the picture. */
  const widened = (y: number) => {
    const out = new Float32Array(row);
    const start = y * small.width * 4;
    columns.forEach(({ first, second, share }, x) => {
      for (let channel = 0; channel < 4; channel += 1) {
        const from = small.data[start + first * 4 + channel];
        out[x * 4 + channel] = from + (small.data[start + second * 4 + channel] - from) * share;
      }
    });
    return out;
  };
  let upper = widened(0);
  let lower = upper;
  let [upperAt, lowerAt] = [0, 0];
  for (let y = 0; y < height; y += 1) {
    const { first, second, share } = between(y, cell, small.height);
    if (first !== upperAt) { upper = first === lowerAt ? lower : widened(first); upperAt = first; }
    if (second !== lowerAt) { lower = second === upperAt ? upper : widened(second); lowerAt = second; }
    const at = y * row;
    for (let x = 0; x < row; x += 1) data[at + x] = upper[x] + (lower[x] - upper[x]) * share;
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
