// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { drawnPageCanvas } from './drawnPageCanvas.ts';

const canvas = (width = 300, height = 400) => Object.assign(document.createElement('canvas'), { width, height });
const copy = () => {
  const node = document.createElement('div');
  node.setAttribute('data-page-copy', '');
  node.append(canvas());
  return node;
};
const page = (...children: Node[]) => {
  const node = document.createElement('div');
  node.append(...children);
  return node;
};

describe('drawnPageCanvas', () => {
  it('a soft copy alone is not the page', () => {
    expect(drawnPageCanvas(page(copy()))).toBeNull();
  });

  it('a page still being drawn under its soft copy is not drawn yet', () => {
    expect(drawnPageCanvas(page(copy(), canvas()))).toBeNull();
  });

  it('reads the page canvas once the soft copy is gone', () => {
    const emptied = copy();
    emptied.replaceChildren();
    const real = canvas();
    expect(drawnPageCanvas(page(emptied, real))).toBe(real);
  });

  it('a canvas with no pixels is not drawn', () => {
    expect(drawnPageCanvas(page(canvas(0, 400)))).toBeNull();
    expect(drawnPageCanvas(page(canvas(300, 0)))).toBeNull();
  });

  it('no root gives null', () => {
    expect(drawnPageCanvas(null)).toBeNull();
    expect(drawnPageCanvas(undefined)).toBeNull();
  });
});
