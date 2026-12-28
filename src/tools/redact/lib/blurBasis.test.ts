import { describe, expect, it } from 'vitest';
import { blurBasisChanges } from './blurBasis.ts';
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

  it('keeps the basis it had where the new place shows none', () => {
    expect(blurBasisChanges(blur, { top: 40 }, () => null)).toEqual({});
  });

  it('leaves a box saved before boxes had a basis, and other kinds, as they are', () => {
    const { blurBasis: _none, ...older } = blur as RedactBoxElement & { blurBasis?: number };
    expect(blurBasisChanges(older as RedactBoxElement, { top: 40 }, measure)).toEqual({});
    expect(blurBasisChanges({ ...older, type: 'blackout' } as RedactBoxElement, { top: 40 }, measure)).toEqual({});
  });
});
