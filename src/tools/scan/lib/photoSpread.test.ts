import { describe, expect, it } from 'vitest';
import type { GrayImage, Quad } from '#lib/pageEnhance/quad.ts';
import { paperHalves, paperLines, photoQuestion, sheetQuestion, spineMiddle, turnedSpine } from './photoSpread.ts';
import { shortLineCounts } from './lineEnds.ts';
import { turnedQuad, unturnedQuad } from './quad.ts';

const W = 1000;
const H = 700;
const blank = (): GrayImage => ({ width: W, height: H, data: new Uint8ClampedArray(W * H).fill(255) });

/** Justified rows between `left` and `right`; every fourth is short and pushed to `side`. */
function page(img: GrayImage, left: number, right: number, side: 'left' | 'right'): void {
  for (let row = 0, y = 40; y < H - 40; row += 1, y += 14) {
    const short = row % 4 === 3;
    const from = short && side === 'right' ? right - (right - left) * 0.4 : left;
    const to = short && side === 'left' ? left + (right - left) * 0.4 : right;
    for (let dy = 0; dy < 7; dy += 1) img.data.fill(0, (y + dy) * W + Math.round(from), (y + dy) * W + Math.round(to));
  }
}

const fold = (img: GrayImage): void => {
  for (let y = 0; y < H; y += 1) img.data.fill(0, y * W + 499, y * W + 502);
};

const spread = (side: 'left' | 'right'): GrayImage => {
  const img = blank();
  page(img, 60, 440, side);
  page(img, 560, 940, side);
  fold(img);
  return img;
};

describe('photoQuestion', () => {
  it('asks about a landscape photo with a dark fold in the middle and print either side, and reads Latin lines as left to right', () => {
    const question = photoQuestion(spread('left'));
    expect(question?.axis).toBe('x');
    expect(spineMiddle(question!.spine)).toBeCloseTo(0.5, 1);
    expect(question!.rightToLeft).toBe(false);
  });

  it('reads short lines against the right as right to left', () => {
    expect(photoQuestion(spread('right'))?.rightToLeft).toBe(true);
  });

  it('asks nothing of a plain page', () => {
    const img = blank();
    page(img, 60, 940, 'left');
    expect(photoQuestion(img)).toBeNull();
  });

  it('asks nothing when the spine is not sure: a crease with print beside it', () => {
    const img = blank();
    page(img, 60, 940, 'left');
    fold(img);
    expect(photoQuestion(img)).toBeNull();
  });
});

/** The spread lying on a dark table, `left` and `top` px in from the photo's corner: the way a phone sees a book. */
function onTable(left: number, top: number): { photo: GrayImage; quad: Quad } {
  const pw = W + left + 150;
  const ph = H + top + 90;
  const photo: GrayImage = { width: pw, height: ph, data: new Uint8ClampedArray(pw * ph).fill(70) };
  const sheet = spread('left');
  for (let y = 0; y < H; y += 1) photo.data.set(sheet.data.subarray(y * W, (y + 1) * W), (y + top) * pw + left);
  const [x0, y0, x1, y1] = [left / pw, top / ph, (left + W) / pw, (top + H) / ph];
  return { photo, quad: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }] };
}

describe('sheetQuestion', () => {
  it('reads the spine inside the sheet, so the table around a book does not count as print beside it', () => {
    const { photo, quad } = onTable(60, 140);
    expect(photoQuestion(photo)).toBeNull();
    const question = sheetQuestion(photo, quad);
    expect(question?.axis).toBe('x');
    expect(question!.rightToLeft).toBe(false);
    // The fold sits at 500 of the sheet's 1000 px, 60 px in from the photo's left edge.
    expect(spineMiddle(question!.spine)).toBeCloseTo((60 + 500) / photo.width, 2);
  });

  it('reads the whole photo when no sheet was found', () => {
    expect(sheetQuestion(spread('left'), null)).toEqual(photoQuestion(spread('left')));
  });
});

describe('paperLines', () => {
  it('counts the short lines on the paper only, so notes on the table beside a book do not decide its order', () => {
    const { photo, quad } = onTable(60, 140);
    // Notes on the table right of the book: justified rows with every fourth short and pushed right.
    for (let row = 0, y = 150; y < 820; row += 1, y += 14) {
      const from = row % 4 === 3 ? 1130 : 1075;
      for (let dy = 0; dy < 7; dy += 1) photo.data.fill(0, (y + dy) * photo.width + from, (y + dy) * photo.width + 1200);
    }
    const spine = { top: (60 + 500) / photo.width, bottom: (60 + 500) / photo.width };
    expect(shortLineCounts(photo, spineMiddle(spine)), 'the whole picture counts the notes').not.toEqual(shortLineCounts(spread('left'), 0.5));
    expect(paperLines(photo, quad, spine)).toEqual(shortLineCounts(spread('left'), 0.5));
  });
});

describe('paperHalves', () => {
  const near = (actual: Quad, expected: Quad) => actual.forEach((p, i) => {
    expect(p.x).toBeCloseTo(expected[i].x, 6);
    expect(p.y).toBeCloseTo(expected[i].y, 6);
  });
  // A book on a table, the paper inside the photo with the table all round.
  const paper: Quad = [{ x: 0.1, y: 0.2 }, { x: 0.9, y: 0.2 }, { x: 0.9, y: 0.8 }, { x: 0.1, y: 0.8 }];

  it('cuts the paper at a line down, the left page first, so no half carries the table', () => {
    const [left, right] = paperHalves(paper, { top: 0.5, bottom: 0.5 }, 0, 'x');
    near(left, [{ x: 0.1, y: 0.2 }, { x: 0.5, y: 0.2 }, { x: 0.5, y: 0.8 }, { x: 0.1, y: 0.8 }]);
    near(right, [{ x: 0.5, y: 0.2 }, { x: 0.9, y: 0.2 }, { x: 0.9, y: 0.8 }, { x: 0.5, y: 0.8 }]);
  });

  it('follows a slanted line where it crosses the paper\'s top and bottom edges', () => {
    const [left] = paperHalves(paper, { top: 0.4, bottom: 0.6 }, 0, 'x');
    // The line runs x = 0.4 + 0.2y: 0.44 at the paper's top (y 0.2), 0.56 at its bottom (y 0.8).
    near(left, [{ x: 0.1, y: 0.2 }, { x: 0.44, y: 0.2 }, { x: 0.56, y: 0.8 }, { x: 0.1, y: 0.8 }]);
  });

  it('cuts at a line across, the top document first', () => {
    const [top, bottom] = paperHalves(paper, { top: 0.5, bottom: 0.5 }, 0, 'y');
    near(top, [{ x: 0.1, y: 0.2 }, { x: 0.9, y: 0.2 }, { x: 0.9, y: 0.5 }, { x: 0.1, y: 0.5 }]);
    near(bottom, [{ x: 0.1, y: 0.5 }, { x: 0.9, y: 0.5 }, { x: 0.9, y: 0.8 }, { x: 0.1, y: 0.8 }]);
  });

  it('cuts a turned page as it is shown and hands the corners back on the photo as photographed', () => {
    const halves = paperHalves(paper, { top: 0.3, bottom: 0.3 }, 1, 'x');
    const shown = paperHalves(turnedQuad(paper, 1), { top: 0.3, bottom: 0.3 }, 0, 'x');
    halves.forEach((half, i) => near(half, unturnedQuad(shown[i], 1)));
  });
});

describe('turnedSpine', () => {
  it('turns the ends of a line across into the ends of a line down, one quarter clockwise', () => {
    expect(turnedSpine({ top: 0.25, bottom: 0.75 })).toEqual({ top: 0.75, bottom: 0.25 });
    expect(turnedSpine({ top: 0.5, bottom: 0.5 })).toEqual({ top: 0.5, bottom: 0.5 });
  });
});

describe('spineMiddle', () => {
  it('is where the line crosses the middle row', () => {
    expect(spineMiddle({ top: 0.4, bottom: 0.6 })).toBeCloseTo(0.5, 10);
  });
});
