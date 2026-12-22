/**
 * Fill mode (PDK-208): whether a signature's picture hides what is under it.
 *
 * The pixels decide, not the dialog's "Remove white background": a transparent PNG is ink with the box
 * off, and a photo on grey paper keeps its paper with the box on. Ink fills a small part of its
 * picture and kept paper nearly all of it, so half is far from both.
 */
const SOLID_SHARE = 0.5;

/** The picture is measured at this size: enough for a share, and nothing to read back. */
const SAMPLE_PX = 64;

/** @testSeam */
export function isMostlySolid(rgba: Uint8ClampedArray): boolean {
  let alpha = 0;
  for (let i = 3; i < rgba.length; i += 4) alpha += rgba[i];
  return alpha / 255 > (rgba.length / 4) * SOLID_SHARE;
}

export async function isSolidPicture(dataUrl: string): Promise<boolean> {
  const image = new Image();
  image.src = dataUrl;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = SAMPLE_PX;
  canvas.height = SAMPLE_PX;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(image, 0, 0, SAMPLE_PX, SAMPLE_PX);
  return isMostlySolid(ctx.getImageData(0, 0, SAMPLE_PX, SAMPLE_PX).data);
}
