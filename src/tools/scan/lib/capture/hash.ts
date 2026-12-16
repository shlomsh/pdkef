// A 64-bit average hash of the page itself (SCAN-23): the page is flattened through its corners into 8x8
// cells, each cell one bit (brighter than the mean or not). Sampling through the perspective means the same
// page seen at another angle or distance lands a few bits apart; another page lands far away.
// That holds for a page with print on it. On a near-blank form the 64 cells sit within a grey or two of their mean,
// so the bits follow the light, not the print: a light ramp moved one real form 21-26 bits from itself. `detail` says
// how far a page's cells spread, so the capture machine can tell such a page by where it lies instead.
// Pure: no DOM.
import { applyHomography, homography, type Matrix3 } from '#lib/pageEnhance/homography.ts';
import { type GrayImage, type Quad } from '#lib/pageEnhance/quad.ts';
import { FULL_QUAD } from '../quad.ts';

const GRID = 8;
/** Samples per cell side: enough to average text into tone rather than alias on it. */
const SUB = 8;
/** Share of the page left out at each edge, so a corner found a little off does not pull the table in. */
const INSET = 0.05;

/** Bilinear gray value at pixel coordinates, clamped to the image. */
function sample({ width, height, data }: GrayImage, px: number, py: number): number {
  const x = Math.max(0, Math.min(width - 1, px));
  const y = Math.max(0, Math.min(height - 1, py));
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(width - 1, x0 + 1);
  const y1 = Math.min(height - 1, y0 + 1);
  const fx = x - x0;
  const fy = y - y0;
  const top = data[y0 * width + x0] * (1 - fx) + data[y0 * width + x1] * fx;
  const bottom = data[y1 * width + x0] * (1 - fx) + data[y1 * width + x1] * fx;
  return top * (1 - fy) + bottom * fy;
}

/** The unit square onto the quad, or null when the corners do not make a perspective. */
function pageMap(quad: Quad): Matrix3 | null {
  try {
    return homography(FULL_QUAD, quad);
  } catch {
    // expected: corners on a line or crossed have no perspective; the whole frame is hashed instead
    return null;
  }
}

/** The 8x8 cell means of the page inside the quad, flattened; of the whole image when there is no quad. */
function cellMeans(image: GrayImage, quad?: Quad | null): number[] {
  const map = quad ? pageMap(quad) : null;
  const lo = map ? INSET : 0;
  const span = map ? 1 - 2 * INSET : 1;
  const means = new Array<number>(GRID * GRID).fill(0);
  for (let cy = 0; cy < GRID; cy += 1) {
    for (let cx = 0; cx < GRID; cx += 1) {
      let sum = 0;
      for (let sy = 0; sy < SUB; sy += 1) {
        for (let sx = 0; sx < SUB; sx += 1) {
          const u = lo + (span * (cx + (sx + 0.5) / SUB)) / GRID;
          const v = lo + (span * (cy + (sy + 0.5) / SUB)) / GRID;
          const p = map ? applyHomography(map, { x: u, y: v }) : { x: u, y: v };
          sum += sample(image, p.x * image.width - 0.5, p.y * image.height - 0.5);
        }
      }
      means[cy * GRID + cx] = sum / (SUB * SUB);
    }
  }
  return means;
}

interface PageLook {
  /** 16 hex chars, one bit per cell: brighter than the mean or not. */
  hash: string;
  /** The cells' spread over their mean (standard deviation / mean): about 0.02 for a blank form, 0.1 and up for print. */
  detail: number;
}

/** The page's hash (16 hex chars, of the page inside the quad, flattened; of the whole image without one) and how much
 * detail it has to be told by, from one pass over its cells. */
export function pageLook(image: GrayImage, quad?: Quad | null): PageLook {
  const means = cellMeans(image, quad);
  const mean = means.reduce((a, b) => a + b, 0) / means.length;
  let hash = '';
  for (let nibble = 0; nibble < 16; nibble += 1) {
    let v = 0;
    for (let bit = 0; bit < 4; bit += 1) v = v * 2 + (means[nibble * 4 + bit] > mean ? 1 : 0);
    hash += v.toString(16);
  }
  const spread = Math.sqrt(means.reduce((a, m) => a + (m - mean) ** 2, 0) / means.length);
  return { hash, detail: mean > 0 ? spread / mean : 0 };
}

/** Hamming distance between two hashes, 0..64. */
export function hashDistance(a: string, b: string): number {
  let bits = 0;
  for (let i = 0; i < a.length; i += 1) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (x) {
      bits += x & 1;
      x >>= 1;
    }
  }
  return bits;
}
