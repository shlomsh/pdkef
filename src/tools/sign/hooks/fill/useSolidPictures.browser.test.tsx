import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import type { EditorElement, SignatureElement } from '#editor/model/editorModel.ts';
import { useSolidPictures } from './useSolidPictures.ts';

/** A 300 x 100 picture, drawn by `draw`, as the signature dialog saves one. */
function picture(draw: (ctx: CanvasRenderingContext2D) => void): string {
  const canvas = document.createElement('canvas');
  canvas.width = 300;
  canvas.height = 100;
  draw(canvas.getContext('2d')!);
  return canvas.toDataURL('image/png');
}
const scrawl = (ctx: CanvasRenderingContext2D) => {
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(8, 80);
  ctx.bezierCurveTo(80, -60, 120, 160, 292, 20);
  ctx.stroke();
};
const paper = (colour: string) => (ctx: CanvasRenderingContext2D) => {
  ctx.fillStyle = colour;
  ctx.fillRect(0, 0, 300, 100);
  scrawl(ctx);
};
const signature = (id: string, dataUrl: string): SignatureElement => (
  { id, type: 'signature', pageIndex: 0, left: 10, top: 10, width: 30, height: 10, dataUrl }
);

describe('useSolidPictures (PDK-208)', () => {
  let host: HTMLElement | null = null;
  afterEach(() => {
    if (host) act(() => render(null, host!));
    host?.remove();
    host = null;
  });

  /** The solid pictures once `expected` of them are known. */
  const solidOnes = async (elements: EditorElement[], expected: number): Promise<ReadonlySet<string>> => {
    host = document.createElement('div');
    document.body.appendChild(host);
    return new Promise((resolve) => {
      function Probe() {
        const solid = useSolidPictures(elements, true);
        if (solid.size === expected) resolve(solid);
        return null;
      }
      act(() => render(<Probe />, host!));
    });
  };

  it('knows a picture that kept its paper, white or grey, from ink on a clear ground', async () => {
    const ink = picture(scrawl);
    const white = picture(paper('#ffffff'));
    const grey = picture(paper('#b4b4b0'));
    const solid = await solidOnes([signature('ink', ink), signature('white', white), signature('grey', grey)], 2);
    expect(solid).toEqual(new Set([white, grey]));
  });
});
