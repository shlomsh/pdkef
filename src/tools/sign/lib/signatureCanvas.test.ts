import { describe, expect, it } from 'vitest';
import { inkBox, removeWhiteBackground } from './signatureCanvas.ts';

/** RGBA pixels, clear except for the filled rectangle. */
const inkAt = (width: number, height: number, ink?: { x: number; y: number; width: number; height: number }, alpha = 255) => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = ink?.y ?? 0; ink && y < ink.y + ink.height; y++) {
    for (let x = ink.x; x < ink.x + ink.width; x++) data[(y * width + x) * 4 + 3] = alpha;
  }
  return data;
};

describe('the box a signature is trimmed to', () => {
  it('is the ink plus the margin on every side', () => {
    // Inked pixels run from 100, 80 to 159, 99.
    expect(inkBox(inkAt(300, 200, { x: 100, y: 80, width: 60, height: 20 }), 300, 200, 8))
      .toEqual({ x: 92, y: 72, width: 75, height: 35 });
  });

  it('stays inside the canvas when the ink touches its edge', () => {
    expect(inkBox(inkAt(50, 40, { x: 0, y: 0, width: 50, height: 40 }), 50, 40, 8))
      .toEqual({ x: 0, y: 0, width: 50, height: 40 });
  });

  it('is null when nothing is drawn, or only a trace too faint to see', () => {
    expect(inkBox(inkAt(30, 20), 30, 20, 8)).toBeNull();
    expect(inkBox(inkAt(30, 20, { x: 5, y: 5, width: 5, height: 5 }, 8), 30, 20, 8)).toBeNull();
  });
});

describe('removing a white background', () => {
  it('clears a pixel only when all three channels are near white', () => {
    const image = { data: new Uint8ClampedArray([255, 255, 255, 255, 216, 216, 215, 255, 0, 0, 0, 255]) };
    const ctx = { getImageData: () => image, putImageData: () => {} } as unknown as CanvasRenderingContext2D;
    removeWhiteBackground(ctx, 3, 1);
    expect([image.data[3], image.data[7], image.data[11]]).toEqual([0, 255, 255]);
  });
});
