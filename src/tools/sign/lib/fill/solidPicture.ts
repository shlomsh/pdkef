/**
 * Fill mode (PDK-208): whether a signature's picture hides what is under it.
 *
 * The pixels decide, not the dialog's "Remove white background": a transparent PNG is ink with the box
 * off, and paper in a shadow stays with the box on, whole or in patches. Paper is a block, and ink is
 * strokes, so a picture hides once a solid square a fifth of its longer side fits in it: far thicker
 * than any pen, and enough to cover a word.
 */

/** The picture is measured with its longer side at this many samples. */
const LONG_SIDE = 60;
const BLOCK = LONG_SIDE / 5;
/** Averaged, so paper with cleared specks in it still counts. */
const SOLID_ALPHA = 128;

/**
 * A square BLOCK samples wide, or as tall as a picture lower than that.
 * @testSeam
 */
export function hasSolidBlock(rgba: Uint8ClampedArray, width: number): boolean {
  const height = rgba.length / 4 / width;
  const wanted = Math.min(BLOCK, width, height);
  /** The side of the largest solid square that ends at each sample of the row above. */
  let above = new Array<number>(width).fill(0);
  for (let y = 0; y < height; y += 1) {
    const row = new Array<number>(width).fill(0);
    for (let x = 0; x < width; x += 1) {
      if (rgba[(y * width + x) * 4 + 3] < SOLID_ALPHA) continue;
      row[x] = 1 + (x > 0 ? Math.min(row[x - 1], above[x], above[x - 1]) : 0);
      if (row[x] >= wanted) return true;
    }
    above = row;
  }
  return false;
}

export async function isSolidPicture(dataUrl: string): Promise<boolean> {
  const image = new Image();
  image.src = dataUrl;
  await image.decode();
  const scale = LONG_SIDE / Math.max(image.naturalWidth, image.naturalHeight);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return hasSolidBlock(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width);
}
