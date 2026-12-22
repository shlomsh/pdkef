/**
 * Fill mode (PDK-208): whether a signature's picture hides what is under it.
 *
 * The pixels decide, not the dialog's "Remove white background": a transparent PNG is ink with the box
 * off, and paper in a shadow stays with the box on, whole or in patches. Paper is a block, and ink is
 * strokes, so a picture hides once a solid square a fifth of its longer side fits in it: far thicker
 * than any pen, and enough to cover a word.
 */

/** The picture is judged in cells, this many along its longer side. */
const LONG_SIDE = 60;
const BLOCK_SHARE = 1 / 5;
/** How much of a cell is solid when it is paper: some of its pixels may have been cleared. */
const SOLID_SHARE = 0.63;

/** Which cells of the picture are solid, row by row. Averaged here, as browsers shrink a picture each their own way. */
function solidCells(rgba: Uint8ClampedArray, width: number): boolean[][] {
  const height = rgba.length / 4 / width;
  const cell = Math.max(1, Math.max(width, height) / LONG_SIDE);
  const columns = Math.ceil(width / cell);
  const rows = Math.ceil(height / cell);
  const alpha = new Float64Array(columns * rows);
  const pixels = new Float64Array(columns * rows);
  for (let y = 0; y < height; y += 1) {
    const rowStart = Math.floor(y / cell) * columns;
    for (let x = 0; x < width; x += 1) {
      const at = rowStart + Math.floor(x / cell);
      alpha[at] += rgba[(y * width + x) * 4 + 3];
      pixels[at] += 1;
    }
  }
  return Array.from({ length: rows }, (_, row) => Array.from({ length: columns }, (__, column) => {
    const at = row * columns + column;
    return alpha[at] >= pixels[at] * 255 * SOLID_SHARE;
  }));
}

/**
 * A picture lower than the block is paper when it is solid all the way down.
 * @testSeam
 */
export function hasSolidBlock(rgba: Uint8ClampedArray, width: number): boolean {
  const cells = solidCells(rgba, width);
  const columns = cells[0].length;
  const wanted = Math.min(Math.round(Math.max(columns, cells.length) * BLOCK_SHARE), columns, cells.length);
  /** The side of the largest solid square that ends at each cell of the row above. */
  let above = new Array<number>(columns).fill(0);
  for (const row of cells) {
    const sides: number[] = [];
    row.forEach((solid, x) => {
      sides.push(solid ? 1 + Math.min(sides[x - 1] ?? 0, above[x], above[x - 1] ?? 0) : 0);
    });
    if (sides.some((side) => side >= wanted)) return true;
    above = sides;
  }
  return false;
}

export async function isSolidPicture(dataUrl: string): Promise<boolean> {
  const image = new Image();
  image.src = dataUrl;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(image, 0, 0);
  return hasSolidBlock(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width);
}
