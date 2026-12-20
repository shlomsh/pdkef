import { describe, expect, it } from 'vitest';
import { hasUnreadColour, pageColourChanges, readColours } from './unreadColour.ts';
import type { RedactElement } from './redactElements.ts';

const box = (over: Record<string, unknown> = {}) => ({
  id: 'a', pageIndex: 3, type: 'whiteout', left: 10, top: 10, width: 20, height: 5, color: '#eeeeee', colorMode: 'auto', ...over,
}) as RedactElement & { type: 'whiteout' };

describe('hasUnreadColour', () => {
  it('is only a whiteout that follows its page and has no colour yet', () => {
    expect(hasUnreadColour(box({ color: undefined }))).toBe(true);
    expect(hasUnreadColour(box())).toBe(false);
    expect(hasUnreadColour(box({ color: undefined, colorMode: 'custom' }))).toBe(false);
    expect(hasUnreadColour(box({ color: undefined, type: 'blur' }))).toBe(false);
  });
});

describe('pageColourChanges', () => {
  it('takes the colour of a page that is drawn', () => {
    expect(pageColourChanges(box(), { left: 40 }, () => '#123456')).toEqual({ color: '#123456' });
  });

  it('forgets the old colour on a page that is not drawn, so it is read later and never kept from elsewhere', () => {
    const changes = pageColourChanges(box(), { left: 40 }, () => undefined);
    expect(changes).toHaveProperty('color', undefined);
    expect(hasUnreadColour({ ...box(), ...changes } as RedactElement)).toBe(true);
  });

  it('keeps the last colour when a drawn page cannot be read', () => {
    expect(pageColourChanges(box(), { left: 40 }, () => null)).not.toHaveProperty('color');
  });

  it('leaves a box that did not move, and a chosen colour, alone', () => {
    expect(pageColourChanges(box(), { left: 10 }, () => null)).toEqual({});
    expect(pageColourChanges(box({ colorMode: 'custom' }), { left: 40 }, () => null)).toEqual({});
  });

  it('keeps a brush stroke\'s colour, which a saved stroke cannot be without', () => {
    expect(pageColourChanges(box({ type: 'whiteoutStroke' }), { left: 40 }, () => undefined)).toEqual({});
  });
});

describe('readColours', () => {
  it('reads each unread box once and skips what cannot be read', () => {
    const elements = [box({ id: 'a', color: undefined }), box({ id: 'b' }), box({ id: 'c', color: undefined, left: 50 })];
    const asked: number[] = [];
    const read = readColours(elements, (element) => { asked.push(element.left); return element.left === 50 ? null : '#abcdef'; });
    expect(asked).toEqual([10, 50]);
    expect([...read]).toEqual([['a', '#abcdef']]);
  });
});
