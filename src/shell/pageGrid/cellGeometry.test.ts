import { describe, expect, it } from 'vitest';
import { cellGeometry, spansTwo } from './cellGeometry.ts';

const base = { w: 72, h: 96 };

describe('cellGeometry', () => {
  it('keeps the portrait box for a portrait page and for one of unknown size', () => {
    for (const aspect of [0.7, undefined]) {
      const { cellStyle, thumbStyle } = cellGeometry({ rotation: 0 }, aspect, 1, base);
      expect(cellStyle).toEqual({ '--cell-w': '72px', '--cell-h': '96px', gridColumn: undefined });
      expect(thumbStyle).toBeUndefined();
    }
  });

  it('gives a landscape page two columns at the same height, and turns a half-rotation', () => {
    const { cellStyle, thumbStyle } = cellGeometry({ rotation: 180 }, 1.5, 2, base);
    expect(cellStyle).toEqual({ '--cell-w': '144px', '--cell-h': '96px', gridColumn: 'span 2' });
    expect(thumbStyle).toEqual({ transform: 'rotate(180deg)' });
  });

  it('swaps the shape on a quarter turn, turning the image inside the box', () => {
    const { cellStyle, thumbStyle } = cellGeometry({ rotation: 90 }, 0.5, 2, base);
    expect(cellStyle).toEqual({ '--cell-w': '192px', '--cell-h': '96px', gridColumn: 'span 2' });
    expect(thumbStyle).toEqual({ width: 'var(--cell-h)', height: 'var(--cell-w)', transform: 'rotate(90deg)' });
    expect(cellGeometry({ rotation: 270 }, 1.5, 1, base).cellStyle).toEqual({ '--cell-w': '72px', '--cell-h': '96px' });
  });

  it('draws a landscape page with one column to itself at that width, lifted onto the row', () => {
    expect(cellGeometry({ rotation: 90 }, 0.5, 1, base).cellStyle).toEqual({ '--cell-w': '72px', '--cell-h': '36px', '--cell-lift': '60px' });
  });

  it('spansTwo follows the shape on screen', () => {
    expect([spansTwo(0, 1.5), spansTwo(90, 1.5), spansTwo(90, 0.7), spansTwo(0, undefined)]).toEqual([true, false, true, false]);
  });
});
