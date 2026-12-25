import { describe, expect, it } from 'vitest';
import compactBarFor from './compactBar.ts';

function base() {
  return { isText: true, isEditing: true, coarse: true, phone: true, hasFieldNav: true, fillMode: false };
}

describe('compactBarFor', () => {
  it('is true for the production case: text, editing, coarse, fieldNav, no fill mode', () => {
    expect(compactBarFor(base())).toBe(true);
  });

  it('is true in fill mode even with no fieldNav', () => {
    expect(compactBarFor({ ...base(), hasFieldNav: false, fillMode: true })).toBe(true);
  });

  it('is false with neither fieldNav nor fill mode', () => {
    expect(compactBarFor({ ...base(), hasFieldNav: false, fillMode: false })).toBe(false);
  });

  it('is false on a fine pointer, regardless of fieldNav or fill mode', () => {
    expect(compactBarFor({ ...base(), coarse: false, phone: false })).toBe(false);
    expect(compactBarFor({ ...base(), coarse: false, phone: false, hasFieldNav: false, fillMode: true })).toBe(false);
  });

  it('is false in fill mode on an iPad, which has room for the full bar (PDK-122)', () => {
    expect(compactBarFor({ ...base(), phone: false, hasFieldNav: false, fillMode: true })).toBe(false);
  });

  it('keeps Previous and Next on an iPad outside fill mode', () => {
    expect(compactBarFor({ ...base(), phone: false })).toBe(true);
  });

  it('is false when not editing', () => {
    expect(compactBarFor({ ...base(), isEditing: false })).toBe(false);
    expect(compactBarFor({ ...base(), isEditing: false, hasFieldNav: false, fillMode: true })).toBe(false);
  });

  it('is false for a non-text element', () => {
    expect(compactBarFor({ ...base(), isText: false })).toBe(false);
    expect(compactBarFor({ ...base(), isText: false, hasFieldNav: false, fillMode: true })).toBe(false);
  });
});
