import { describe, expect, it } from 'vitest';
import { MAX_REPORT_BYTES } from './errorReportSchema.js';
import { MAX_COMMENT_LENGTH, RATING_TOOLS, REPORT_BYTE_LIMIT, isMeaningfulComment, parseRatingChangeEvent, parseRatingCommentEvent, parseRatingEvent } from './ratingSchema.js';
import { ANALYTICS_TOOLS } from './usageEventSchema.js';

const ok = { name: 'tool_rating', properties: { tool: 'merge', stars: 4 } };

describe('parseRatingEvent', () => {
  it('accepts a valid rating', () => {
    expect(parseRatingEvent(ok)).toEqual(ok);
  });
  it('rejects extra keys, comments and unknown tools', () => {
    expect(parseRatingEvent({ ...ok, extra: 1 })).toBeNull();
    expect(parseRatingEvent({ ...ok, properties: { ...ok.properties, comment: 'hi' } })).toBeNull();
    expect(parseRatingEvent({ ...ok, properties: { tool: 'nope', stars: 4 } })).toBeNull();
    expect(parseRatingEvent({ ...ok, name: 'other' })).toBeNull();
  });
  it.each([0, 6, 3.5, '3'])('rejects stars %s', (stars) => {
    expect(parseRatingEvent({ ...ok, properties: { tool: 'merge', stars } })).toBeNull();
  });
  it('lists the same tools as ANALYTICS_TOOLS', () => {
    expect([...RATING_TOOLS]).toEqual([...ANALYTICS_TOOLS]);
  });
});

const note = { name: 'tool_rating_comment', properties: { tool: 'redact', stars: 5, comment: '  Worked great  ' } };

describe('parseRatingCommentEvent', () => {
  it('keeps a person\'s OK to show the words, and accepts nothing but true', () => {
    const shared = { ...note, properties: { ...note.properties, share: true } };
    expect(parseRatingCommentEvent(shared)?.properties.share).toBe(true);
    expect(parseRatingCommentEvent(note)?.properties).not.toHaveProperty('share');
    expect(parseRatingCommentEvent({ ...note, properties: { ...note.properties, share: false } })).toBeNull();
    expect(parseRatingCommentEvent({ ...note, properties: { ...note.properties, share: 'yes' } })).toBeNull();
  });
  it('accepts a comment and trims it', () => {
    expect(parseRatingCommentEvent(note)).toEqual({ ...note, properties: { ...note.properties, comment: 'Worked great' } });
  });
  it('keeps a comment of exactly 500 characters, counted as characters not bytes', () => {
    const comment = `${'שלום '.repeat(99)}שלומי`; // 500 characters, 1,000 bytes: counted as characters, not bytes
    expect(MAX_COMMENT_LENGTH).toBe(500);
    expect(parseRatingCommentEvent({ ...note, properties: { ...note.properties, comment } })?.properties.comment).toBe(comment);
  });
  it.each(['', '   ', 'x'.repeat(501), 7, null])('rejects comment %s', (comment) => {
    expect(parseRatingCommentEvent({ ...note, properties: { ...note.properties, comment } })).toBeNull();
  });
  it.each(['d', 'Hhhhhhh', 'asdfgh', '👌 😁', '1234', 'ok', '  ....  '])('rejects the meaningless comment %s', (comment) => {
    expect(parseRatingCommentEvent({ ...note, properties: { ...note.properties, comment } })).toBeNull();
  });
  it('mirrors the endpoint body limit', () => {
    expect(REPORT_BYTE_LIMIT).toBe(MAX_REPORT_BYTES);
  });
  it('fits the 4,096-byte report limit even for the worst-encoding comment', () => {
    const control = `good job${'\u0001'.repeat(MAX_COMMENT_LENGTH - 8)}`; // 6 bytes each once JSON-encoded: about 2,950
    expect(parseRatingCommentEvent({ ...note, properties: { ...note.properties, comment: control } })).not.toBeNull();
    const cjk = `${'很好用'.repeat(166)}很好`; // 500 characters, 1,500 bytes
    expect(parseRatingCommentEvent({ ...note, properties: { ...note.properties, comment: cjk } })).not.toBeNull();
  });
  it('rejects extra keys, bad stars and unknown tools', () => {
    expect(parseRatingCommentEvent({ ...note, extra: 1 })).toBeNull();
    expect(parseRatingCommentEvent({ ...note, properties: { ...note.properties, country: 'IL' } })).toBeNull();
    expect(parseRatingCommentEvent({ ...note, properties: { ...note.properties, stars: 6 } })).toBeNull();
    expect(parseRatingCommentEvent({ ...note, properties: { ...note.properties, tool: 'nope' } })).toBeNull();
  });
  it('is not a rating, and a rating is not a comment', () => {
    expect(parseRatingEvent(note)).toBeNull();
    expect(parseRatingCommentEvent(ok)).toBeNull();
  });
});

// PDK-143: a browser's random vote key, and changing a vote later from the same browser.
const KEY = '0123456789abcdef0123456789abcdef';

describe('vote key (PDK-143)', () => {
  it('a rating and a comment may carry a 32-hex key, and nothing else in its place', () => {
    expect(parseRatingEvent({ ...ok, properties: { ...ok.properties, key: KEY } })?.properties.key).toBe(KEY);
    expect(parseRatingCommentEvent({ ...note, properties: { ...note.properties, key: KEY } })?.properties.key).toBe(KEY);
    for (const key of ['', 'ABCDEF0123456789abcdef0123456789', KEY.slice(1), `${KEY}0`, 42]) {
      expect(parseRatingEvent({ ...ok, properties: { ...ok.properties, key } })).toBeNull();
      expect(parseRatingCommentEvent({ ...note, properties: { ...note.properties, key } })).toBeNull();
    }
  });
});

describe('parseRatingChangeEvent (PDK-143)', () => {
  const change = (properties: Record<string, unknown>) => ({ name: 'tool_rating_change', properties });
  it('accepts new stars, a yes to showing the words, or both', () => {
    expect(parseRatingChangeEvent(change({ tool: 'merge', key: KEY, stars: 5 }))?.properties).toEqual({ tool: 'merge', key: KEY, stars: 5 });
    expect(parseRatingChangeEvent(change({ tool: 'merge', key: KEY, share: true }))?.properties).toEqual({ tool: 'merge', key: KEY, share: true });
    expect(parseRatingChangeEvent(change({ tool: 'merge', key: KEY, stars: 3, share: true }))).not.toBeNull();
  });
  it('rejects a change with nothing to change, no key, a bad key, a share that is not true, or extra keys', () => {
    expect(parseRatingChangeEvent(change({ tool: 'merge', key: KEY }))).toBeNull();
    expect(parseRatingChangeEvent(change({ tool: 'merge', stars: 5 }))).toBeNull();
    expect(parseRatingChangeEvent(change({ tool: 'merge', key: 'x', stars: 5 }))).toBeNull();
    expect(parseRatingChangeEvent(change({ tool: 'merge', key: KEY, share: false }))).toBeNull();
    expect(parseRatingChangeEvent(change({ tool: 'merge', key: KEY, stars: 6 }))).toBeNull();
    expect(parseRatingChangeEvent(change({ tool: 'nope', key: KEY, stars: 5 }))).toBeNull();
    expect(parseRatingChangeEvent(change({ tool: 'merge', key: KEY, stars: 5, comment: 'hi' }))).toBeNull();
    expect(parseRatingChangeEvent({ ...change({ tool: 'merge', key: KEY, stars: 5 }), extra: 1 })).toBeNull();
  });
  it('is not a rating and a rating is not a change', () => {
    expect(parseRatingEvent(change({ tool: 'merge', key: KEY, stars: 5 }))).toBeNull();
    expect(parseRatingChangeEvent({ ...ok })).toBeNull();
  });
});

describe('isMeaningfulComment', () => {
  it.each([
    'first time and i lve it',
    'Worked great',
    'soooo good',
    'nice',
    'מעולה',
    'बहुत अच्छा',
    'ممتاز جدا',
    '很好用',
    '很好',
    'strengths: fast, free',
  ])('accepts %s', (comment) => {
    expect(isMeaningfulComment(comment)).toBe(true);
  });
  it.each([
    '', '   ', 'd', 'ok', 'abc', '1234', '!!!!!!', '👌 😁',
    'Hhhhhhh', 'aaaaaaaa', 'abab', 'ababab',
    '好', '好好好好好', 'asdfgh', 'qwerty', 'zxcvbn', 'hjkl', 'xxbcdfghjklm',
  ])('rejects %s', (comment) => {
    expect(isMeaningfulComment(comment)).toBe(false);
  });
  it('counts letters after normalising, so full-width and decorated junk gets no credit', () => {
    expect(isMeaningfulComment('ｄｄｄｄｄ')).toBe(false);
    expect(isMeaningfulComment('ｇｏｏｄ ａｐｐ')).toBe(true);
  });
  it('a run of one letter counts as two, so a stretched word still passes', () => {
    expect(isMeaningfulComment('goooooood')).toBe(true);
    expect(isMeaningfulComment('hhhhhhhhhh')).toBe(false);
  });
});
