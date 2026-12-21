import { describe, it, expect } from 'vitest';
import { boxSolidity } from './boxSolidity.ts';
import type { CheckBox } from './types.ts';

const WIDTH = 100;
const HEIGHT = 100;

function makeImage(fill: [number, number, number]) {
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let i = 0; i < WIDTH * HEIGHT; i++) {
    data[i * 4] = fill[0];
    data[i * 4 + 1] = fill[1];
    data[i * 4 + 2] = fill[2];
    data[i * 4 + 3] = 255;
  }
  return { data, width: WIDTH, height: HEIGHT, scale: 1 };
}

function setPixel(image: { data: Uint8ClampedArray; width: number }, x: number, y: number, color: [number, number, number]) {
  const offset = (y * image.width + x) * 4;
  image.data[offset] = color[0];
  image.data[offset + 1] = color[1];
  image.data[offset + 2] = color[2];
  image.data[offset + 3] = 255;
}

const BLACKOUT_BOX: CheckBox = { pageIndex: 0, type: 'blackout', left: 10, top: 10, width: 50, height: 50 };
const WHITEOUT_BOX: CheckBox = { pageIndex: 0, type: 'whiteout', left: 10, top: 10, width: 50, height: 50 };
const BLUR_BOX: CheckBox = { pageIndex: 0, type: 'blur', left: 10, top: 10, width: 50, height: 50 };

describe('boxSolidity', () => {
  it('passes a solid black blackout box', () => {
    const image = makeImage([0, 0, 0]);
    const results = boxSolidity(image, [BLACKOUT_BOX]);
    expect(results).toEqual([{ boxIndex: 0, solid: true }]);
  });

  it('fails when a bright pixel sits inside the inset area', () => {
    const image = makeImage([0, 0, 0]);
    // Box spans x:[10,60), y:[10,60). Inset default is 2px, so (30, 30) is
    // well inside the checked area.
    setPixel(image, 30, 30, [255, 255, 255]);
    const results = boxSolidity(image, [BLACKOUT_BOX]);
    expect(results).toEqual([{ boxIndex: 0, solid: false }]);
  });

  it('passes when the bright pixel is only in the inset margin', () => {
    const image = makeImage([0, 0, 0]);
    // Box top-left corner is (10, 10); a pixel right at the edge falls
    // inside the default 2px inset margin and is skipped.
    setPixel(image, 10, 10, [255, 255, 255]);
    const results = boxSolidity(image, [BLACKOUT_BOX]);
    expect(results).toEqual([{ boxIndex: 0, solid: true }]);
  });

  it('passes a solid white whiteout box', () => {
    const image = makeImage([255, 255, 255]);
    const results = boxSolidity(image, [WHITEOUT_BOX]);
    expect(results).toEqual([{ boxIndex: 0, solid: true }]);
  });

  it('fails a whiteout box with a dark pixel inside', () => {
    const image = makeImage([255, 255, 255]);
    setPixel(image, 30, 30, [0, 0, 0]);
    const results = boxSolidity(image, [WHITEOUT_BOX]);
    expect(results).toEqual([{ boxIndex: 0, solid: false }]);
  });

  it('skips blur boxes entirely', () => {
    const image = makeImage([128, 128, 128]);
    const results = boxSolidity(image, [BLUR_BOX]);
    expect(results).toEqual([]);
  });

  it('checks multiple boxes and reports each by its index', () => {
    const image = makeImage([0, 0, 0]);
    const boxes: CheckBox[] = [
      BLUR_BOX,
      BLACKOUT_BOX,
      { ...BLACKOUT_BOX, left: 60, top: 60, width: 30, height: 30 },
    ];
    setPixel(image, 70, 70, [255, 255, 255]);
    const results = boxSolidity(image, boxes);
    expect(results).toEqual([
      { boxIndex: 1, solid: true },
      { boxIndex: 2, solid: false },
    ]);
  });

  it('respects a custom color and tolerance', () => {
    const image = makeImage([10, 10, 10]);
    const box: CheckBox = { ...BLACKOUT_BOX, color: '#0a0a0a' };
    const results = boxSolidity(image, [box], { tolerance: 5 });
    expect(results).toEqual([{ boxIndex: 0, solid: true }]);
  });

  describe('under a mark drawn later (PDK-182)', () => {
    type Rgb = [number, number, number];
    const WHITE: Rgb = [255, 255, 255];
    const fill = (image: ReturnType<typeof makeImage>, [x0, y0, x1, y1]: number[], colour: Rgb) => {
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) setPixel(image, x, y, colour);
    };
    // Black spans 10..60 both ways; the later mark spans 40..80 by 10..60.
    const later: CheckBox = { ...WHITEOUT_BOX, left: 40, width: 40 };
    const painted = () => { const image = makeImage([0, 0, 0]); fill(image, [40, 10, 80, 60], WHITE); return image; };
    const solid = (image: ReturnType<typeof makeImage>, boxes: CheckBox[]) => boxSolidity(image, boxes).map((entry) => entry.solid);

    it('the later colour is right where it lies, whatever the box under it is', () => {
      expect(solid(painted(), [BLACKOUT_BOX, later])).toEqual([true, true]);
    });

    it('a pixel that is neither colour fails both, inside the overlap', () => {
      const image = painted();
      setPixel(image, 50, 30, [200, 0, 0]);
      expect(solid(image, [BLACKOUT_BOX, later])).toEqual([false, false]);
    });

    it('the later colour outside the later mark is a gap in the box', () => {
      const image = painted();
      setPixel(image, 20, 30, WHITE);
      expect(solid(image, [BLACKOUT_BOX, later])).toEqual([false, true]);
    });

    it('a mark drawn before the box excuses nothing', () => {
      expect(solid(painted(), [later, BLACKOUT_BOX])).toEqual([false, false]);
    });

    it('only the topmost of several marks counts', () => {
      const red: CheckBox = { ...later, type: 'blackout', color: '#ff0000' };
      // White shows where red, drawn last, should be on top: wrong for every box there.
      expect(solid(painted(), [BLACKOUT_BOX, later, red])).toEqual([false, false, false]);
      const image = painted();
      fill(image, [40, 10, 80, 60], [255, 0, 0]);
      expect(solid(image, [BLACKOUT_BOX, later, red])).toEqual([true, true, true]);
    });

    it('a blur over the box excuses nothing', () => {
      expect(solid(painted(), [BLACKOUT_BOX, { ...later, type: 'blur' }])).toEqual([false]);
    });

    /** A brush along y=35 from `x0` to `x1`, painted where a round brush of that radius passes. */
    const brushOf = (x0: number, x1: number, sizePt: number): CheckBox => ({
      pageIndex: 0, type: 'blur', left: x0 - sizePt / 2, top: 35 - sizePt / 2, width: x1 - x0 + sizePt, height: sizePt,
      stroke: { color: '#ffffff', points: x0 === x1 ? [[x0, 35]] : [[x0, 35], [x1, 35]], sizePt },
    });
    const paintBrush = (image: ReturnType<typeof makeImage>, x0: number, x1: number, radius: number, colour: Rgb) => {
      for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) {
        const cx = x + 0.5;
        if (Math.hypot(cx - Math.min(x1, Math.max(x0, cx)), y + 0.5 - 35) <= radius) setPixel(image, x, y, colour);
      }
    };

    it('a white stroke excuses what the brush passed over, not the rest of its bounds', () => {
      const image = makeImage([0, 0, 0]);
      paintBrush(image, 30, 60, 10, WHITE);
      expect(solid(image, [BLACKOUT_BOX, brushOf(30, 60, 20)])).toEqual([true]);
      // The corner of the stroke's bounds, outside its round end.
      setPixel(image, 21, 26, WHITE);
      expect(solid(image, [BLACKOUT_BOX, brushOf(30, 60, 20)])).toEqual([false]);
    });

    it('the stroke\'s width follows the image\'s scale, and one point is a round dot', () => {
      const image = makeImage([0, 0, 0]);
      paintBrush(image, 35, 35, 10, WHITE);
      expect(solid({ ...image, scale: 2 }, [BLACKOUT_BOX, brushOf(35, 35, 10)])).toEqual([true]);
      expect(solid(image, [BLACKOUT_BOX, brushOf(35, 35, 10)])).toEqual([false]);
    });

    it('black ink on white paper under a stroke is not the box and the stroke', () => {
      // Neither mark was painted: a striped page shows, in just the two colours the marks would have.
      const image = makeImage(WHITE);
      for (let y = 0; y < HEIGHT; y += 6) fill(image, [0, y, WIDTH, y + 3], [0, 0, 0]);
      expect(solid(image, [BLACKOUT_BOX, brushOf(0, 100, 100)])).toEqual([false]);
    });

    it('a brush thinner than its own soft edge does not excuse page colours beside it', () => {
      const image = makeImage([0, 0, 0]);
      paintBrush(image, 0, 100, 1, WHITE);
      const thin = brushOf(0, 100, 2);
      expect(solid(image, [BLACKOUT_BOX, thin])).toEqual([true]);
      // Between black and white is the blend along the edge; red is something else.
      setPixel(image, 40, 36, [128, 128, 128]);
      expect(solid(image, [BLACKOUT_BOX, thin])).toEqual([true]);
      setPixel(image, 40, 36, [200, 0, 0]);
      expect(solid(image, [BLACKOUT_BOX, thin])).toEqual([false]);
    });

    it('a tight thin scribble does not excuse a page showing between its passes', () => {
      // Passes 8 apart with a brush 4 wide: every pixel is near some edge.
      const points = Array.from({ length: 14 }, (_, i) => [[0, i * 8], [100, i * 8]] as [number, number][]).flatMap((pass, i) => (i % 2 ? pass.reverse() : pass));
      const scribble: CheckBox = { ...brushOf(0, 100, 4), stroke: { color: '#ffffff', points, sizePt: 4 } };
      const image = makeImage([0, 0, 0]);
      for (let y = 0; y < HEIGHT; y++) if (y % 8 < 2 || y % 8 >= 6) fill(image, [0, y, WIDTH, y + 1], WHITE);
      expect(solid(image, [{ ...BLACKOUT_BOX, left: 4, width: 92 }, scribble])).toEqual([true]);
      // Neither was painted: white paper with a line of black ink.
      const page = makeImage(WHITE);
      fill(page, [20, 30, 50, 33], [0, 0, 0]);
      expect(solid(page, [{ ...BLACKOUT_BOX, left: 4, width: 92 }, scribble])).toEqual([false]);
    });

    it.each([[[0, 0, 90]], [[30, 40, 110]], [[120, 70, 40]], [[200, 140, 150]]] as [Rgb][])('ink of colour %s on the edge of a white mark over black is page content', (ink) => {
      const image = painted();
      setPixel(image, 40, 30, ink);
      expect(solid(image, [BLACKOUT_BOX, later])).toEqual([false, true]);
    });

    it('a tint at the edge of a later mark of the same colour is still a gap', () => {
      const image = makeImage(WHITE);
      setPixel(image, 40, 30, [255, 255, 170]);
      expect(solid(image, [WHITEOUT_BOX, later])[0]).toBe(false);
    });
  });
});
