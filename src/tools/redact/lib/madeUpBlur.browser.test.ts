import { describe, expect, it } from 'vitest';
import type { BlurElement } from '#editor/model/editorModel.ts';
import { madeUpBlur, type Cover } from './madeUpBlur.ts';

const [W, H] = [400, 200];

/** A page whose two covered spots hold `secret`, drawn as it is: nothing covers them yet. */
function page(secret: string) {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [W, H];
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#004040';
  ctx.fillRect(10, 20, 300, 6);
  ctx.fillStyle = secret;
  ctx.fillRect(40, 60, 120, 40);
  ctx.fillRect(170, 60, 120, 40);
  return canvas;
}

const blur: BlurElement = { id: 'a', type: 'blur', pageIndex: 0, left: 10, top: 30, width: 30, height: 20, strength: 0.18 };
const beside = { left: 42.5, top: 30, width: 30, height: 20 };

describe('the blur on screen (coverHidesAll.browser.test.ts holds the saved one)', () => {
  // The screen makes it smaller than the page, straight from the page's own canvas, which still shows everything.
  it.each([1, 0.23])('holds nothing of its own words or of those another cover hides, at %s of the page', (size) => {
    for (const type of ['blur', 'blackout']) {
      const other: Cover = { id: 'b', type, ...beside, color: '#000000' };
      const [one, two] = ['#ffffff', '#e01020'].map((secret) => madeUpBlur(page(secret), blur, 1, { others: [other], size }).blurred.toDataURL());
      expect(one, type).toBe(two);
    }
    // The other cover does show in it, so the check above looks at the right place.
    const secrets = ['#ffffff', '#e01020'].map((secret) => madeUpBlur(page(secret), blur, 1, { size }).blurred.toDataURL());
    expect(secrets[0]).not.toBe(secrets[1]);
  });
});
