import { describe, expect, it } from 'vitest';
import type { EditorElement, LineElement, MarkElement, TextElement, WhiteoutElement } from '#editor/model/editorModel.ts';
import { paintLayers } from './paintLayers.ts';

const text = (id: string, top: number, overrides: Partial<TextElement> = {}): TextElement => (
  { id, type: 'text', pageIndex: 0, left: 10, top, text: 'Ann', fontSize: 12, ...overrides }
);
const whiteout = (id: string, top: number, height = 3): WhiteoutElement => (
  { id, type: 'whiteout', pageIndex: 0, left: 10, top, width: 30, height, color: '#ffffff' }
);

/** What paints over what, from the lowest: by layer, then everything but text, then text. */
function paintOrder(elements: EditorElement[]): string[] {
  const layers = paintLayers(elements, 800);
  const dom = [...elements.filter((el) => el.type !== 'text'), ...elements.filter((el) => el.type === 'text').reverse()];
  return dom.sort((a, b) => layers.get(a.id)! - layers.get(b.id)!).map((el) => el.id);
}

describe('paintLayers', () => {
  it('a whiteout covers the text it was drawn over', () => {
    expect(paintOrder([text('name', 20), whiteout('w', 19)])).toEqual(['name', 'w']);
  });

  it('text typed over an older whiteout shows', () => {
    expect(paintOrder([whiteout('w', 19), text('name', 20)])).toEqual(['w', 'name']);
  });

  it('a pile in one place paints in the order it was made', () => {
    const pile = [text('a', 20), whiteout('w1', 19), text('b', 20), whiteout('w2', 19), text('c', 20)];
    expect(paintOrder(pile)).toEqual(['a', 'w1', 'b', 'w2', 'c']);
  });

  it('a long text is covered on its last line too', () => {
    const lines = text('lines', 20, { text: 'one\ntwo\nthree\nfour' });
    expect(paintOrder([lines, whiteout('w', 25, 1)])).toEqual(['lines', 'w']);
  });

  it('a line and an element with no height of its own count too', () => {
    const line: LineElement = { id: 'line', type: 'line', pageIndex: 0, x1: 5, y1: 30, x2: 50, y2: 10, color: '#000000', strokeWidth: 1 } as LineElement;
    const mark = { id: 'mark', type: 'symbol', pageIndex: 0, left: 10, top: 18, width: 5 } as MarkElement;
    expect(paintOrder([text('name', 20), line])).toEqual(['name', 'line']);
    expect(paintOrder([text('name', 20), mark])).toEqual(['name', 'mark']);
  });

  it('a filled form with nothing on top of anything stays on one layer, however long it is', () => {
    const rows = Array.from({ length: 30 }, (_, i) => [text(`t${i}`, i * 3), whiteout(`w${i}`, i * 3 + 2.3, 0.5)]).flat();
    expect(new Set(paintLayers(rows, 800).values())).toEqual(new Set([1]));
  });
});
