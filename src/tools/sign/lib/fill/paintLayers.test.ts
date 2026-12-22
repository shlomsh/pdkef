import { describe, expect, it } from 'vitest';
import type { EditorElement, EllipseElement, LineElement, MarkElement, SignatureElement, TextElement, WhiteoutElement } from '#editor/model/editorModel.ts';
import { MAX_LAYER, paintLayers } from './paintLayers.ts';

const text = (id: string, top: number, overrides: Partial<TextElement> = {}): TextElement => (
  { id, type: 'text', pageIndex: 0, left: 10, top, text: 'Ann', fontSize: 12, ...overrides }
);
const whiteout = (id: string, top: number, height = 3): WhiteoutElement => (
  { id, type: 'whiteout', pageIndex: 0, left: 10, top, width: 30, height, color: '#ffffff' }
);

/** What paints over what, from the lowest: by layer, then everything but text, then text. */
function paintOrder(elements: EditorElement[], solidPictures?: ReadonlySet<string>): string[] {
  const layers = paintLayers(elements, 800, solidPictures);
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

  const line = { id: 'line', type: 'line', pageIndex: 0, x1: 5, y1: 30, x2: 50, y2: 10, color: '#000000', strokeWidth: 1 } as LineElement;
  const mark = { id: 'mark', type: 'symbol', pageIndex: 0, left: 10, top: 18, width: 5 } as MarkElement;
  const ellipse = { id: 'ellipse', type: 'ellipse', pageIndex: 0, left: 8, top: 18, width: 30, height: 6 } as EllipseElement;
  const signature = { id: 'signature', type: 'signature', pageIndex: 0, left: 8, top: 18, width: 30, height: 6, dataUrl: '' } as SignatureElement;

  // They hide nothing, and above the text they would take its clicks and drop it from the iPhone's arrows.
  it.each([line, mark, ellipse, signature])('what does not cover the text it is drawn over stays below it: $type', (element) => {
    expect(paintOrder([text('name', 20), element])).toEqual([element.id, 'name']);
  });

  it.each([line, mark, ellipse, signature])('but shows over a whiteout made before it: $type', (element) => {
    expect(paintOrder([text('name', 20), whiteout('w', 19), element])).toEqual(['name', 'w', element.id]);
  });

  // A picture uploaded with its paper kept hides what is under it, as in the file.
  it('a solid signature picture covers the text it was placed over, and not the text typed after it', () => {
    const photo = { ...signature, id: 'photo', dataUrl: 'data:image/png;base64,photo' };
    expect(paintOrder([text('name', 20), photo], new Set([photo.dataUrl]))).toEqual(['name', 'photo']);
    expect(paintOrder([photo, text('name', 20)], new Set([photo.dataUrl]))).toEqual(['photo', 'name']);
    expect(paintOrder([text('name', 20), signature], new Set([photo.dataUrl])), 'an ink one beside it does not').toEqual(['signature', 'name']);
  });

  it('a whiteout beside it in the same row does not lift it over a text the whiteout never touched', () => {
    const page = [text('right', 20, { left: 60 }), text('left', 20), whiteout('w', 19), { ...signature, left: 58 }];
    const layers = paintLayers(page, 800);
    expect(layers.get('w')).toBeGreaterThan(layers.get('left')!);
    expect(layers.get('signature')).toBe(layers.get('right'));
  });

  it('however high the pile, it stays under the page\'s own controls', () => {
    const pile = Array.from({ length: 60 }, (_, i) => [text(`t${i}`, 20), whiteout(`w${i}`, 19)]).flat();
    expect(Math.max(...paintLayers(pile, 800).values())).toBe(MAX_LAYER);
  });

  it('a filled form with nothing on top of anything stays on one layer, however long it is', () => {
    const rows = Array.from({ length: 30 }, (_, i) => [text(`t${i}`, i * 3), whiteout(`w${i}`, i * 3 + 2.3, 0.5)]).flat();
    expect(new Set(paintLayers(rows, 800).values())).toEqual(new Set([1]));
  });
});
