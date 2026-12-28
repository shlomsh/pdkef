import { describe, expect, it } from 'vitest';
import { blurBasisChanges, readBases, withBases, withBlurBasis } from './blurBasis.ts';
import type { RedactBoxElement } from './redactElements.ts';

const blur = { id: 'b', type: 'blur', pageIndex: 1, left: 10, top: 10, width: 30, height: 20, strength: 0.22, blurBasis: 2 } as RedactBoxElement;
const measure = () => 5;

describe('blurBasisChanges', () => {
  it('measures again where the box went, and leaves the strength alone', () => {
    const asked: unknown[] = [];
    expect(blurBasisChanges(blur, { top: 40 }, (page, box) => { asked.push([page, box.top, box.height]); return 5; })).toEqual({ blurBasis: 5 });
    expect(blurBasisChanges(blur, { height: 60 }, measure)).toEqual({ blurBasis: 5 });
    expect(asked).toEqual([[1, 40, 20]]);
  });

  it('changes nothing for a new strength, or a press that did not move the box', () => {
    expect(blurBasisChanges(blur, { strength: 0.1 }, measure)).toEqual({});
    expect(blurBasisChanges(blur, { left: 10, top: 10 }, measure)).toEqual({});
  });

  it('goes back to the box itself where the new place has no words, and is measured again after that', () => {
    expect(blurBasisChanges(blur, { top: 40 }, () => null)).toEqual({ blurBasis: null });
    expect(blurBasisChanges({ ...blur, blurBasis: null } as RedactBoxElement, { top: 40 }, measure)).toEqual({ blurBasis: 5 });
  });

  it('waits on a page that is not drawn, and never keeps the old place\'s basis', () => {
    expect(blurBasisChanges(blur, { top: 40 }, () => undefined)).toEqual({ blurBasis: 'unread' });
  });

  it('leaves a box saved before boxes had a basis, and other kinds, as they are', () => {
    const { blurBasis: _none, ...older } = blur as RedactBoxElement & { blurBasis?: number };
    expect(blurBasisChanges(older as RedactBoxElement, { top: 40 }, measure)).toEqual({});
    expect(blurBasisChanges({ ...older, type: 'blackout' } as RedactBoxElement, { top: 40 }, measure)).toEqual({});
  });
});

describe('withBlurBasis', () => {
  it('measures a new blur box on its own page, a copy too', () => {
    const asked: number[] = [];
    expect(withBlurBasis({ ...blur, pageIndex: 7 }, (page) => { asked.push(page); return 5; })).toMatchObject({ strength: 0.22, blurBasis: 5 });
    expect(asked).toEqual([7]);
    expect(withBlurBasis(blur, () => null)).toMatchObject({ blurBasis: null });
  });

  it('waits for a page not drawn yet, and leaves a brush copy and other kinds as they came', () => {
    expect(withBlurBasis(blur, () => undefined)).toMatchObject({ blurBasis: 'unread' });
    for (const other of [{ ...blur, roundEnds: [0.1, 0.1] }, { ...blur, type: 'blackout' }] as RedactBoxElement[]) expect(withBlurBasis(other, measure)).toBe(other);
  });
});

describe('readBases and withBases', () => {
  const waiting = { ...blur, id: 'w', blurBasis: 'unread' } as RedactBoxElement;
  it('fill in only the boxes that wait, once their page is drawn', () => {
    const bases = readBases([blur, waiting], measure);
    expect([...bases]).toEqual([['w', 5]]);
    expect(withBases([blur, waiting], bases)).toEqual([blur, { ...waiting, blurBasis: 5 }]);
    expect(readBases([waiting], () => undefined).size).toBe(0);
    const settled = [blur];
    expect(withBases(settled, new Map([[blur.id, 9]]))).toBe(settled);
  });
});
