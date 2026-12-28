import { describe, expect, it } from 'vitest';
import { blurLineChanges } from './blurLine.ts';
import type { RedactBoxElement } from './redactElements.ts';

const blur = { id: 'b', type: 'blur', pageIndex: 1, left: 10, top: 10, width: 30, height: 20, strength: 0.22, lineHeight: 2 } as RedactBoxElement;
const measure = () => 5;

describe('blurLineChanges', () => {
  it('measures again where the box went, and leaves the strength alone', () => {
    const asked: unknown[] = [];
    expect(blurLineChanges(blur, { top: 40 }, (page, box) => { asked.push([page, box.top, box.height]); return 5; })).toEqual({ lineHeight: 5 });
    expect(blurLineChanges(blur, { height: 60 }, measure)).toEqual({ lineHeight: 5 });
    expect(asked).toEqual([[1, 40, 20]]);
  });

  it('changes nothing for a new strength, or a press that did not move the box', () => {
    expect(blurLineChanges(blur, { strength: 0.1 }, measure)).toEqual({});
    expect(blurLineChanges(blur, { left: 10, top: 10 }, measure)).toEqual({});
  });

  it('keeps the line it had where the new place shows none', () => {
    expect(blurLineChanges(blur, { top: 40 }, () => null)).toEqual({});
  });

  it('leaves a box saved before boxes had a line, and other kinds, as they are', () => {
    const { lineHeight: _none, ...older } = blur as RedactBoxElement & { lineHeight?: number };
    expect(blurLineChanges(older as RedactBoxElement, { top: 40 }, measure)).toEqual({});
    expect(blurLineChanges({ ...older, type: 'blackout' } as RedactBoxElement, { top: 40 }, measure)).toEqual({});
  });
});
