import { describe, expect, it } from 'vitest';
import { passageScroll, sheetFrame, unsavedWords, writerSave } from './noteWriter.ts';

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

describe('unsavedWords', () => {
  it('is what was typed and not saved', () => {
    expect(unsavedWords(fresh, 'half a thought')).toBe('half a thought');
    expect(unsavedWords(old, 'was, and more')).toBe('was, and more');
  });
  it('is nothing for a blank or unchanged draft', () => {
    expect(unsavedWords(fresh, '  ')).toBeNull();
    expect(unsavedWords(old, 'was')).toBeNull();
    expect(unsavedWords(old, '')).toBeNull();
  });
});

describe('sheetFrame', () => {
  it('covers the visible slice, so the sheet at its foot sits on the keyboard', () => {
    // Measured in the iOS 27 Simulator: the keyboard leaves 411 of 714 px, and iOS had carried the fixed box 41 px up.
    expect(sheetFrame({ rectTop: -41, styleTop: 0, originTop: 0, height: 411, room: 714 })).toEqual({ top: 41, height: 411 });
  });
  it('stays put once placed', () => {
    expect(sheetFrame({ rectTop: 0, styleTop: 41, originTop: 0, height: 411, room: 714 })).toEqual({ top: 41, height: 411 });
  });
  it('returns to the whole screen when the keyboard goes and the page scrolls back', () => {
    expect(sheetFrame({ rectTop: 41, styleTop: 41, originTop: 0, height: 714, room: 714 })).toEqual({ top: 0, height: 714 });
  });
  it('follows a visible slice that starts lower in the frame', () => {
    expect(sheetFrame({ rectTop: 0, styleTop: 0, originTop: 120, height: 411, room: 714 })).toEqual({ top: 120, height: 411 });
  });
});

describe('sheetFrame while the keyboard rises', () => {
  it('never starts above the screen, whatever iOS reports halfway', () => {
    // Filmed in the iOS 27 Simulator: for a tenth of a second scrollY is 165 and pageTop still 0, and the sheet leapt up the screen.
    expect(sheetFrame({ rectTop: 0, styleTop: 0, originTop: -165, height: 411, room: 714 })).toEqual({ top: 0, height: 411 });
  });
  it('never ends below it', () => {
    expect(sheetFrame({ rectTop: 0, styleTop: 0, originTop: 500, height: 411, room: 714 })).toEqual({ top: 303, height: 411 });
  });
});

describe('passageScroll', () => {
  const band = { start: 100, end: 300 };
  it('leaves a passage that already shows where it is', () => {
    expect(passageScroll({ start: 120, end: 160 }, band)).toBe(0);
  });
  it('brings a passage under the sheet to the middle of the band', () => {
    expect(passageScroll({ start: 400, end: 440 }, band)).toBe(220);
  });
  it('brings a passage under the toolbar down', () => {
    expect(passageScroll({ start: 20, end: 60 }, band)).toBe(-160);
  });
  it('shows the start of a passage taller than the band', () => {
    expect(passageScroll({ start: 400, end: 900 }, band)).toBe(300);
  });
  it('moves nothing when no band is left, as on a phone on its side', () => {
    expect(passageScroll({ start: 400, end: 440 }, { start: 100, end: 90 })).toBe(0);
  });
});
