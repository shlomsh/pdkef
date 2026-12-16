import { describe, expect, it } from 'vitest';
import { writerCancel, writerFrame, writerSave } from './noteWriter.ts';

const old = { id: 'a', comment: 'was', isNew: false };
const fresh = { id: 'b', comment: '', isNew: true };

describe('writerSave', () => {
  it('saves an edited note with a stamped patch', () => {
    expect(writerSave(old, 'now', 5)).toEqual({ kind: 'save', patch: { comment: 'now', commentedAt: 5 } });
  });
  it('blocks a blank draft on an old note', () => {
    expect(writerSave(old, '  ', 5)).toEqual({ kind: 'blocked' });
  });
  it('discards a blank new note', () => {
    expect(writerSave(fresh, '', 5)).toEqual({ kind: 'discard' });
  });
  it('does nothing when the old note is unchanged', () => {
    expect(writerSave(old, 'was', 5)).toEqual({ kind: 'none' });
  });
});

describe('writerCancel', () => {
  it('discards a new note', () => { expect(writerCancel(fresh)).toBe('discard'); });
  it('leaves an old note', () => { expect(writerCancel(old)).toBe('none'); });
});

describe('writerFrame', () => {
  it('pins the page to the visible slice when iOS scrolls it up behind the keyboard', () => {
    // Measured in the iOS 27 Simulator: the keyboard scrolled the page 41px and the fixed page rode up with it.
    expect(writerFrame({ rectTop: -41, styleTop: 0, originTop: 0, height: 369 })).toEqual({ top: 41, height: 369 });
  });
  it('stays put once pinned', () => {
    expect(writerFrame({ rectTop: 0, styleTop: 41, originTop: 0, height: 369 })).toEqual({ top: 41, height: 369 });
  });
  it('returns to the top when the keyboard goes and the page scrolls back', () => {
    expect(writerFrame({ rectTop: 41, styleTop: 41, originTop: 0, height: 699 })).toEqual({ top: 0, height: 699 });
  });
  it('follows a visible slice that starts lower in the frame', () => {
    expect(writerFrame({ rectTop: 0, styleTop: 0, originTop: 120, height: 400 })).toEqual({ top: 120, height: 400 });
  });
});
