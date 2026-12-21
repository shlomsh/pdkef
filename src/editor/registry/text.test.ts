import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib';
import * as fontkit from 'fontkit';
import { embeddedFontFile } from '../text/fonts.js';
import { applyCombWidth, applyTextPosition, applyTextResize, combWidthFloor, textDefinition } from './text.ts';
import './textPdf.ts';

describe('applyCombWidth', () => {
  const start = { left: 20, width: 30 };

  it('widens from the free edge without moving the anchor', () => {
    expect(applyCombWidth({ handle: 'right', delta: { x: 10 }, start, isRtl: false, minWidth: 2 }))
      .toEqual({ left: 20, width: 40, collapsed: false });
  });

  it('moves the anchor when the anchored edge is dragged', () => {
    expect(applyCombWidth({ handle: 'left', delta: { x: 5 }, start, isRtl: false, minWidth: 2 }))
      .toEqual({ left: 25, width: 25, collapsed: false });
  });

  it('mirrors both roles in RTL, where `left` is the box’s right edge', () => {
    expect(applyCombWidth({ handle: 'left', delta: { x: 10 }, start, isRtl: true, minWidth: 2 }))
      .toEqual({ left: 20, width: 20, collapsed: false });
    expect(applyCombWidth({ handle: 'right', delta: { x: 10 }, start, isRtl: true, minWidth: 2 }))
      .toEqual({ left: 30, width: 40, collapsed: false });
  });

  it('parks the anchor at the floor instead of sliding it past a box that stopped shrinking', () => {
    expect(applyCombWidth({ handle: 'left', delta: { x: 999 }, start, isRtl: false, minWidth: 2 }))
      .toEqual({ left: 48, width: 2, collapsed: true });
  });

  describe('collapsed: dragging the span past its floor signals "close this comb"', () => {
    it('is false right up to the floor, so an ordinary shrink never triggers it', () => {
      // Raw width lands exactly on minWidth - clamping never even engages.
      expect(applyCombWidth({ handle: 'left', delta: { x: 28 }, start, isRtl: false, minWidth: 2 }).collapsed)
        .toBe(false);
    });

    it('is true the instant the raw (pre-clamp) width would go past the floor, from either handle', () => {
      expect(applyCombWidth({ handle: 'left', delta: { x: 28.01 }, start, isRtl: false, minWidth: 2 }).collapsed)
        .toBe(true);
      // The free-edge handle can collapse it too - it isn't special to the
      // anchored edge.
      expect(applyCombWidth({ handle: 'right', delta: { x: -28.01 }, start, isRtl: false, minWidth: 2 }).collapsed)
        .toBe(true);
    });

    it('is not a proximity check against any particular width - only the fixed, predictable floor matters', () => {
      // A wide starting span dragged down to *near* (but not past) the floor
      // must not collapse just because it's numerically close to something -
      // there is no "something" here, only the floor itself.
      expect(applyCombWidth({ handle: 'left', delta: { x: 500 - 2.01 }, start: { left: 0, width: 500 }, isRtl: false, minWidth: 2 }).collapsed)
        .toBe(false);
    });
  });
});

describe('combWidthFloor', () => {
  const text = (over = {}) => ({ id: 't', type: 'text', pageIndex: 0, left: 0, top: 0, text: '0382', fontSize: 12, ...over }) as never;

  it('sits within reach of the box’s own text width, so shrinking one back is a gesture and not an errand', () => {
    // 4 cells x 12px x 0.6em = 28.8px of a 600px page. The same four digits set
    // at 12px measure roughly 27px, so the floor lands just the far side of
    // "as narrow as this text has any business being" - which is where someone
    // shrinking a comb back down naturally stops.
    expect(combWidthFloor({ element: text(), fontSizePx: 12, pageWidthPx: 600 })).toBeCloseTo(4.8);
  });

  it('follows the cells rather than the page, because that is what decides when a comb has stopped being one', () => {
    // Twice the cells, or twice the type size, needs twice the span before the
    // characters would start colliding - a flat percentage could not say that.
    expect(combWidthFloor({ element: text({ combCells: 8 }), fontSizePx: 12, pageWidthPx: 600 })).toBeCloseTo(9.6);
    expect(combWidthFloor({ element: text(), fontSizePx: 24, pageWidthPx: 600 })).toBeCloseTo(9.6);
  });

  it('never drops below the absolute floor that keeps the box grabbable at all', () => {
    expect(combWidthFloor({ element: text({ text: '7' }), fontSizePx: 1, pageWidthPx: 600 })).toBe(2);
    // No layout to measure yet (an unrendered page) - fall back rather than
    // return a garbage percentage derived from a zero width.
    expect(combWidthFloor({ element: text(), fontSizePx: 12, pageWidthPx: 0 })).toBe(2);
  });

  describe('MOBI-31: the measured natural text width raises the floor past the cell-pitch minimum', () => {
    // 9 digits, matching the ID-comb field verified on real iOS Safari: the
    // cell-pitch floor alone (9 x 12px x 0.6em / 600px = 10.8%) let the box
    // narrow well past where the digits themselves still fit, so they
    // overflowed both edges of the box instead of the comb collapsing back
    // to plain text.
    const nineDigits = text({ text: '038212345' });

    it('is ignored (falls back to the cell floor) when nothing was measured', () => {
      expect(combWidthFloor({ element: nineDigits, fontSizePx: 12, pageWidthPx: 600 })).toBeCloseTo(10.8);
      expect(combWidthFloor({ element: nineDigits, fontSizePx: 12, pageWidthPx: 600, naturalWidthPx: 0 })).toBeCloseTo(10.8);
    });

    it('wins over the cell floor once it measures wider, minus the flicker tolerance', () => {
      // 90px of a 600px page is 15%, comfortably past the 10.8% cell floor.
      expect(combWidthFloor({ element: nineDigits, fontSizePx: 12, pageWidthPx: 600, naturalWidthPx: 90 }))
        .toBeCloseTo(14.8333, 3); // (90 - 1px tolerance) / 600 * 100
    });

    it('never beats the cell floor when it measures narrower (a short comb in a huge font)', () => {
      expect(combWidthFloor({ element: nineDigits, fontSizePx: 12, pageWidthPx: 600, naturalWidthPx: 5 }))
        .toBeCloseTo(10.8);
    });
  });
});

describe('MOBI-31: a comb collapses at its natural text width, not just the cell floor', () => {
  // Same 9-digit field and page as above: natural width (90px = 15%, minus
  // tolerance) is the higher, real floor.
  const nineDigits = { id: 't', type: 'text', pageIndex: 0, left: 0, top: 0, text: '038212345', fontSize: 12 } as never;
  const minWidth = combWidthFloor({ element: nineDigits, fontSizePx: 12, pageWidthPx: 600, naturalWidthPx: 90 });
  const start = { left: 0, width: 20 };

  it('narrowed to just below its natural width, it reports collapsed', () => {
    const overshoot = start.width - minWidth + 0.1;
    expect(applyCombWidth({ handle: 'right', delta: { x: -overshoot }, start, isRtl: false, minWidth }).collapsed)
      .toBe(true);
  });

  it('narrowed to just above its natural width, it does not', () => {
    const approach = start.width - minWidth - 0.1;
    expect(applyCombWidth({ handle: 'right', delta: { x: -approach }, start, isRtl: false, minWidth }).collapsed)
      .toBe(false);
  });
});

describe('applyTextResize', () => {
  it('scales by the measured box diagonal and clamps the font size', () => {
    expect(applyTextResize({ startFontSize: 12, delta: { x: 50, y: 0 }, startRect: { width: 100, height: 50 }, fallbackDeltaPoints: 0 }))
      .toEqual({ fontSize: 17 });
    expect(applyTextResize({ startFontSize: 12, delta: { x: -10_000, y: 0 }, startRect: { width: 100, height: 50 }, fallbackDeltaPoints: 0 }))
      .toEqual({ fontSize: 6 });
  });

  it('uses the point-based fallback when no measured box is available', () => {
    expect(applyTextResize({ startFontSize: 12, delta: { x: 0, y: 0 }, startRect: null, fallbackDeltaPoints: 20 }))
      .toEqual({ fontSize: 16 });
  });

  it('preserves the appropriate text anchor for LTR and RTL resizing', () => {
    expect(applyTextPosition({ start: { left: 20, top: 30 }, startSize: { width: 10, height: 5 }, nextSize: { width: 15, height: 8 }, isLeftHandle: true, isTopHandle: true, isRtl: false }))
      .toEqual({ left: 15, top: 27 });
    expect(applyTextPosition({ start: { left: 20, top: 30 }, startSize: { width: 10, height: 5 }, nextSize: { width: 15, height: 8 }, isLeftHandle: false, isTopHandle: false, isRtl: true }))
      .toEqual({ left: 25, top: 30 });
  });
});

describe('text serialize font choice', () => {
  // A real page and real fonts: the bundled face, or Helvetica, which pdf-lib draws whole, without shaping.
  async function serializeWith(element: Record<string, unknown>, { shaped = true } = {}) {
    const requested: string[] = [];
    const pdfDoc = await PDFDocument.create();
    pdfDoc.registerFontkit(fontkit);
    const loadCustomFont = async (family: string) => {
      requested.push(family);
      if (!shaped) return pdfDoc.embedFont(StandardFonts.Helvetica);
      return pdfDoc.embedFont(readFileSync(`${process.cwd()}/public/fonts/${embeddedFontFile(family, 'normal', 'normal')}`), { subset: true });
    };
    const page = pdfDoc.addPage([612, 792]);
    const drawText = vi.spyOn(page, 'drawText');
    await textDefinition.serialize(element as never, {
      page, pdfWidth: 612, pdfHeight: 792, pdfX: 100, pdfY: 700,
      loadCustomFont, baselineOffset: () => 0.85,
    } as never);
    return { requested, drawText };
  }

  const base = { type: 'text', id: 't1', pageIndex: 0, left: 10, top: 10, fontSize: 12, fontWeight: 'normal', fontStyle: 'normal', color: '#000000' };

  // The editor renders the substituted family too (TextNode), so embedding the
  // picked one here is exactly how Hebrew turned into empty rectangles.
  it('embeds the Hebrew stand-in when the picked font has no Hebrew glyphs', async () => {
    const { requested } = await serializeWith({ ...base, fontFamily: 'Caveat', text: 'שלומי' });
    expect(requested[0]).toBe('Gveret Levin');
  });

  it('embeds the picked font when it can render the text', async () => {
    const hebrew = await serializeWith({ ...base, fontFamily: 'Heebo', text: 'שלומי' });
    expect(hebrew.requested[0]).toBe('Heebo');
    const latin = await serializeWith({ ...base, fontFamily: 'Caveat', text: 'Shlomi' });
    expect(latin.requested[0]).toBe('Caveat');
  });

  it('draws nothing at all for a genuinely empty text value', async () => {
    const { drawText, requested } = await serializeWith({ ...base, fontFamily: 'Caveat', text: '' });
    expect(requested).toEqual([]);
    expect(drawText).not.toHaveBeenCalled();
  });

  it('keeps leading/trailing spaces and blank physical lines in export layout', async () => {
    const { drawText } = await serializeWith({ ...base, fontFamily: 'Arimo', text: ' lead \n\ntrail ' }, { shaped: false });
    // Helvetica leaves text whole, which makes the exact strings and their
    // baselines observable without duplicating fontkit's shaping in the test.
    expect(drawText.mock.calls.map(([value]) => value)).toEqual([' lead ', 'trail ']);
    const [first, second] = drawText.mock.calls.map(([, options]) => options!.y!);
    // One blank line remains between the two inked lines, so the baseline
    // advances twice at the shared 1.05em line height (12pt * 1.05 * 2).
    expect(first - second).toBeCloseTo(25.2);
  });
});

describe('text serialize alignment in a field-spanned box', () => {
  // A 20%-wide cell on a 612pt page is 122.4pt across; the stub font makes
  // every string 42pt wide, so where each line starts is observable.
  async function serializeSpanned(element: Record<string, unknown>) {
    const page = { drawText: vi.fn() };
    await textDefinition.serialize(element as never, {
      page, pdfWidth: 612, pdfHeight: 792, pdfX: 100, pdfY: 700,
      loadCustomFont: async () => ({ widthOfTextAtSize: () => 42 }),
      baselineOffset: () => 0.85,
    } as never);
    return page.drawText.mock.calls.map(([, options]) => Number(options.x.toFixed(3)));
  }

  const base = { type: 'text', id: 't1', pageIndex: 0, left: 10, top: 10, fontSize: 12, fontFamily: 'Arimo', color: '#000000', minWidth: 20 };

  // A roomy cell sets its text in 0.25em (3pt at 12pt) off the aligned wall,
  // the same `fieldTextInset` the editor pads its textarea with.
  it('starts a phone number at the cell\'s right edge on a Hebrew form, where the editor shows it', async () => {
    expect(await serializeSpanned({ ...base, text: '0528200202', textDirection: 'rtl' })).toEqual([100 + 122.4 - 42 - 3]);
  });

  it('starts it at the left edge on an English form', async () => {
    expect(await serializeSpanned({ ...base, text: '0528200202', textDirection: 'ltr' })).toEqual([100 + 3]);
  });

  it('gives a tight cell only half the room it has left, never the whole inset', async () => {
    // A 44pt cell holding the 42pt line: 2pt spare, so 1pt off the wall.
    const tight = { ...base, minWidth: (44 / 612) * 100, text: '0528200202', textDirection: 'rtl' };
    expect(await serializeSpanned(tight)).toEqual([100 + 44 - 42 - 1]);
  });

  it('centres it in the cell when asked to', async () => {
    expect(await serializeSpanned({ ...base, text: '0528200202', textDirection: 'rtl', textAlign: 'center' })).toEqual([100 + (122.4 - 42) / 2]);
  });

  it('aligns against the box, not the cell, once a line has outgrown the cell', async () => {
    const wide = { ...base, minWidth: 5, text: 'Shlomi', textAlign: 'right' }; // 30.6pt cell, 42pt line
    expect(await serializeSpanned(wide)).toEqual([100]);
  });
});

describe('text serialize alignment in a free box', () => {
  // No minWidth, so the box is its own widest line. The stub font makes a
  // string's width its character count times 10pt, so two lines of
  // different length are distinguishable (20pt and 40pt). A strong-direction
  // first letter decides the box's own direction (getEffectiveTextDirection),
  // ahead of any `textDirection` seed - so the LTR case uses Latin ("AB" /
  // "ABCD") and the RTL case uses Hebrew ("אב" / "אבגד"), each two lines.
  async function serializeFree(element: Record<string, unknown>) {
    const page = { drawText: vi.fn() };
    await textDefinition.serialize(element as never, {
      page, pdfWidth: 612, pdfHeight: 792, pdfX: 100, pdfY: 700,
      loadCustomFont: async () => ({ widthOfTextAtSize: (text: string) => text.length * 10 }),
      baselineOffset: () => 0.85,
    } as never);
    return page.drawText.mock.calls.map(([, options]) => Number(options.x.toFixed(3)));
  }

  const base = { type: 'text', id: 't1', pageIndex: 0, left: 10, top: 10, fontSize: 12, fontFamily: 'Arimo', color: '#000000' };
  const ltr = { ...base, text: 'AB\nABCD' };
  const rtl = { ...base, text: 'אב\nאבגד' };

  it('aligns each line left within the widest line, LTR', async () => {
    expect(await serializeFree({ ...ltr, textAlign: 'left' })).toEqual([100, 100]);
  });

  it('centres each line within the widest line, LTR', async () => {
    expect(await serializeFree({ ...ltr, textAlign: 'center' })).toEqual([110, 100]);
  });

  it('aligns each line right within the widest line, LTR', async () => {
    expect(await serializeFree({ ...ltr, textAlign: 'right' })).toEqual([120, 100]);
  });

  it('aligns each line left within the widest line, RTL', async () => {
    expect(await serializeFree({ ...rtl, textAlign: 'left' })).toEqual([60, 60]);
  });

  it('centres each line within the widest line, RTL', async () => {
    expect(await serializeFree({ ...rtl, textAlign: 'center' })).toEqual([70, 60]);
  });

  it('aligns each line right within the widest line, RTL', async () => {
    expect(await serializeFree({ ...rtl, textAlign: 'right' })).toEqual([80, 60]);
  });

  it('with no textAlign, matches the previous behaviour: LTR lines start at pdfX', async () => {
    expect(await serializeFree({ ...ltr })).toEqual([100, 100]);
  });

  it('with no textAlign, matches the previous behaviour: RTL lines end at pdfX', async () => {
    expect(await serializeFree({ ...rtl })).toEqual([80, 60]);
  });
});

describe('comb serialize', () => {
  // A 10%-wide comb on a 612pt page is 61.2pt across; the stub font reports
  // every glyph as 42pt wide, so each x is its cell centre minus 21.
  async function serializeComb(element: Record<string, unknown>) {
    const page = { drawText: vi.fn() };
    await textDefinition.serialize(element as never, {
      page, pdfWidth: 612, pdfHeight: 792, pdfX: 61.2, pdfY: 700,
      loadCustomFont: async () => ({ widthOfTextAtSize: () => 42 }),
      baselineOffset: () => 0.85,
    } as never);
    return page.drawText.mock.calls.map(([char, options]) => [char, Number(options.x.toFixed(3))]);
  }

  const base = {
    type: 'text', id: 't1', pageIndex: 0, left: 10, top: 10, fontSize: 12,
    fontWeight: 'normal', fontStyle: 'normal', color: '#000000', fontFamily: 'Arimo',
    width: 10, // width alone is what makes a text element a comb - see comb.js's isComb
  };

  it('draws one character per cell, each centred on its cell rather than by font advance', () => {
    // Cell centres for 4 cells across 61.2pt starting at x=61.2: 68.85, 84.15, 99.45, 114.75.
    return expect(serializeComb({ ...base, text: '2705' })).resolves.toEqual([
      ['2', 47.85], ['7', 63.15], ['0', 78.45], ['5', 93.75],
    ]);
  });

  it('keeps the pitch fixed when cells are left blank, instead of respreading the text', async () => {
    const filled = await serializeComb({ ...base, text: '27', combCells: 4 });
    const full = await serializeComb({ ...base, text: '2705' });
    expect(filled).toEqual(full.slice(0, 2));
  });

  it('keeps the span fixed in RTL and mirrors only the reading order', async () => {
    // A comb has no growing edge to anchor: its span is fixed, by a side-handle
    // drag or by a printed field it was placed on (MOBI-04). So the box stays
    // at 61.2..122.4pt whichever way the text reads, and only the cell order
    // mirrors, so the *first* character typed lands in the rightmost cell.
    // This used to anchor the right edge instead, which put the box at
    // 0..61.2pt - a whole width to the left of where it is on screen, and far
    // enough off a 2-cell example to draw a character at x=-5.7.
    const [[firstChar, firstX], [, secondX]] = await serializeComb({ ...base, text: 'שר', textDirection: 'rtl' });
    // Cell centres across 61.2..122.4pt are 76.5 and 107.1; 'ש' takes the
    // second one, and each character is then centred on it.
    expect(firstChar).toBe('ש');
    expect(firstX).toBeCloseTo(86.1);
    expect(secondX).toBeCloseTo(55.5);
  });

  it('skips blank cells without shifting the ones after them', async () => {
    expect(await serializeComb({ ...base, text: '2 05' })).toEqual([
      ['2', 47.85], ['0', 78.45], ['5', 93.75],
    ]);
  });
});
