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
 *
 * The picture is opaque going in and stays opaque.
 */
export function blurPixels(picture: Picture, radius: number): void {
  const cell = cellFor(radius);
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

/** How many pixels of the picture, each way, one pixel of the smaller picture stands for. */
function cellFor(radius: number): number {
  return Math.max(1, Math.floor(radius / CELLS_PER_RADIUS));
}

type Area = { x: number; y: number; w: number; h: number };

/**
 * Which marks can have their blur worked out once, over one area holding them all. Only marks next to each other in
 * painting order, of one radius, and only where that is less to blur than each on its own and no larger than `limit`
 * pixels. A wide blur is never shared: its smaller picture's squares start at the area's corner, so a mark's pixels
 * would depend on its neighbours.
 */
export function shareBlurs<Mark extends Area & { radius: number }>(marks: readonly Mark[], limit: number): { area: Area; radius: number; marks: Mark[] }[] {
  const groups: { area: Area; radius: number; marks: Mark[] }[] = [];
  for (const mark of marks) {
    const group = groups.at(-1);
    if (group && group.radius === mark.radius && cellFor(mark.radius) === 1) {
      const area = around(group.area, mark);
      const together = toBlur(area, mark.radius);
      if (together <= limit && together <= toBlur(group.area, mark.radius) + toBlur(mark, mark.radius)) {
        group.area = area;
        group.marks.push(mark);
        continue;
      }
    }
    groups.push({ area: mark, radius: mark.radius, marks: [mark] });
  }
  return groups;
}

/** The smallest area holding both. */
function around(a: Area, b: Area): Area {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

/** About how many pixels blurring an area takes: the area and the margin a blur draws from. */
function toBlur({ w, h }: Area, radius: number): number {
  return (w + 6 * radius) * (h + 6 * radius);
}

function blurEveryPixel({ data, width, height }: Picture, radius: number): void {
  const other = new Uint8ClampedArray(data.length);
  // One number for each pixel: red, green, blue and alpha from the low byte up, as every browser's machine holds them.
  const pixels = new Uint32Array(data.buffer, data.byteOffset, width * height);
  const blurred = new Uint32Array(other.buffer);
  for (const reach of boxReaches(radius)) {
    const means = meansOf(2 * reach + 1);
    blurAcross(pixels, blurred, width, height, reach, means);
    blurDown(blurred, pixels, width, height, reach, means);
  }
}

/** The mean for every sum of `span` values, rounded as writing it into the picture would round it. */
function meansOf(span: number): Uint8ClampedArray {
  const means = new Uint8ClampedArray(255 * span + 1);
  for (let sum = 0; sum < means.length; sum += 1) means[sum] = sum / span;
  return means;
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
      for (let x = 0, to = 0; x < width; to += 4) {
        let red = sums[to];
        let green = sums[to + 1];
        let blue = sums[to + 2];
        for (const end = Math.min(width, x + cell); x < end; x += 1, at += 4) {
          red += data[at]; green += data[at + 1]; blue += data[at + 2];
        }
        sums[to] = red; sums[to + 1] = green; sums[to + 2] = blue;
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
      for (let channel = 0; channel < 3; channel += 1) {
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
    for (let x = 0; x < row; x += 4) {
      data[at + x] = upper[x] + (lower[x] - upper[x]) * share;
      data[at + x + 1] = upper[x + 1] + (lower[x + 1] - upper[x + 1]) * share;
      data[at + x + 2] = upper[x + 2] + (lower[x + 2] - upper[x + 2]) * share;
    }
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

/**
 * One box blur along every row: each pixel becomes the mean of the pixels within `reach` of it. A row is walked in
 * three parts, so the long middle one never has to ask where the row ends.
 */
function blurAcross(from: Uint32Array, to: Uint32Array, width: number, height: number, reach: number, means: Uint8ClampedArray): void {
  for (let y = 0; y < height; y += 1) {
    const first = y * width;
    const last = first + width - 1;
    const left = from[first];
    const right = from[last];
    let red = (left & 255) * (reach + 1);
    let green = ((left >>> 8) & 255) * (reach + 1);
    let blue = ((left >>> 16) & 255) * (reach + 1);
    for (let i = 1; i <= reach; i += 1) {
      const pixel = from[Math.min(first + i, last)];
      red += pixel & 255; green += (pixel >>> 8) & 255; blue += (pixel >>> 16) & 255;
    }
    let at = first;
    for (const stop = Math.min(first + reach, last + 1); at < stop; at += 1) {
      to[at] = 0xff000000 | (means[blue] << 16) | (means[green] << 8) | means[red];
      const next = from[Math.min(at + reach + 1, last)];
      red += (next & 255) - (left & 255); green += ((next >>> 8) & 255) - ((left >>> 8) & 255); blue += ((next >>> 16) & 255) - ((left >>> 16) & 255);
    }
    for (const stop = last - reach - 1; at <= stop; at += 1) {
      to[at] = 0xff000000 | (means[blue] << 16) | (means[green] << 8) | means[red];
      const next = from[at + reach + 1];
      const gone = from[at - reach];
      red += (next & 255) - (gone & 255); green += ((next >>> 8) & 255) - ((gone >>> 8) & 255); blue += ((next >>> 16) & 255) - ((gone >>> 16) & 255);
    }
    for (; at <= last; at += 1) {
      to[at] = 0xff000000 | (means[blue] << 16) | (means[green] << 8) | means[red];
      const gone = from[Math.max(at - reach, first)];
      red += (right & 255) - (gone & 255); green += ((right >>> 8) & 255) - ((gone >>> 8) & 255); blue += ((right >>> 16) & 255) - ((gone >>> 16) & 255);
    }
  }
}

/** The same down every column, all columns together: a running sum of each colour for each column. */
function blurDown(from: Uint32Array, to: Uint32Array, width: number, height: number, reach: number, means: Uint8ClampedArray): void {
  const sums = new Int32Array(width * 3);
  const add = (row: number, times: number) => {
    for (let x = 0, sum = 0; x < width; x += 1, sum += 3) {
      const pixel = from[row * width + x];
      sums[sum] += (pixel & 255) * times; sums[sum + 1] += ((pixel >>> 8) & 255) * times; sums[sum + 2] += ((pixel >>> 16) & 255) * times;
    }
  };
  add(0, reach + 1);
  for (let i = 1; i <= reach; i += 1) add(Math.min(i, height - 1), 1);
  for (let y = 0; y < height; y += 1) {
    const at = y * width;
    const next = Math.min(y + reach + 1, height - 1) * width;
    const gone = Math.max(y - reach, 0) * width;
    for (let x = 0, sum = 0; x < width; x += 1, sum += 3) {
      const red = sums[sum];
      const green = sums[sum + 1];
      const blue = sums[sum + 2];
      to[at + x] = 0xff000000 | (means[blue] << 16) | (means[green] << 8) | means[red];
      const coming = from[next + x];
      const going = from[gone + x];
      sums[sum] = red + (coming & 255) - (going & 255);
      sums[sum + 1] = green + ((coming >>> 8) & 255) - ((going >>> 8) & 255);
      sums[sum + 2] = blue + ((coming >>> 16) & 255) - ((going >>> 16) & 255);
    }
  }
}
