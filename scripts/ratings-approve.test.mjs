import { describe, expect, it } from 'vitest';
import { MAX_COMMENT_LENGTH as WIRE_MAX_COMMENT_LENGTH } from '../src/lib/telemetry/ratingSchema.ts';
import { NOTES_KEY as WIRE_NOTES_KEY, parseNote } from '../src/site-lib/pinnedNote.ts';
import { approvedRows, candidates, declinedLine, declinedRows, DECLINED_KEY, declineRecord, MAX_COMMENT_LENGTH, noteFrom, NOTES_KEY } from './ratings-approve.mjs';

describe('NOTES_KEY', () => {
  it('names the list the site reads, so an approval lands where it is served', () => {
    expect(NOTES_KEY).toBe(WIRE_NOTES_KEY);
  });

  it('keeps the comment limit the site reads', () => {
    expect(MAX_COMMENT_LENGTH).toBe(WIRE_MAX_COMMENT_LENGTH);
  });
});

const entry = (comment, extra = {}) => ({ day: '2026-11-06', tool: 'merge', stars: 5, country: 'KE', comment, share: true, ...extra });

describe('candidates', () => {
  it('keeps only comments a person agreed to show', () => {
    const list = candidates([entry('a'), entry('b', { share: false }), entry('c', { share: undefined }), { tool: 'merge', stars: 4 }], []);
    expect(list.map((c) => c.comment)).toEqual(['a']);
  });

  it('leaves out comments already approved', () => {
    const list = candidates([entry('a'), entry('b')], [{ comment: 'a' }]);
    expect(list.map((c) => c.comment)).toEqual(['b']);
  });

  it('lists oldest first, numbered from 1 in the returned list', () => {
    // the store appends with RPUSH, so it already lists oldest first
    const list = candidates([entry('old'), entry('mid'), entry('new')], []);
    expect(list.map((c) => [c.n, c.comment])).toEqual([[1, 'old'], [2, 'mid'], [3, 'new']]);
  });
});

describe('candidate numbers', () => {
  it('stay put when another comment is approved', () => {
    const list = candidates([entry('a'), entry('b'), entry('c')], [{ comment: 'b' }]);
    expect(list.map((c) => [c.n, c.comment])).toEqual([[1, 'a'], [3, 'c']]);
  });
});

describe('approvedRows', () => {
  it('keeps the raw position when an unparseable string is skipped', () => {
    const rows = approvedRows(['{"comment":"x","place":"p"}', 'not json', '{"comment":"y","place":"q"}']);
    expect(rows.map((r) => r.id)).toEqual(['a1', 'a3']);
    expect(rows[1].raw).toBe('{"comment":"y","place":"q"}');
    expect(rows[1].note.place).toBe('q');
  });
});

describe('noteFrom', () => {
  it('is exactly tool, stars, comment and place, with the place trimmed', () => {
    const note = noteFrom(entry('lovely', { n: 1, day: 'x', country: undefined }), '  Nakuru, Kenya ');
    expect(note).toEqual({ tool: 'merge', stars: 5, comment: 'lovely', place: 'Nakuru, Kenya' });
    expect(Object.keys(note)).toEqual(['tool', 'stars', 'comment', 'place']);
  });

  it("keeps the vote's day, for the date on the note, and the site accepts it", () => {
    const note = noteFrom(entry('lovely', { day: '2026-11-11' }), 'Nakuru, Kenya');
    expect(note.day).toBe('2026-11-11');
    expect(parseNote(note)).toEqual(note);
  });

  it('keeps the country, for the flag, and the site accepts it', () => {
    const note = noteFrom(entry('lovely'), 'Nakuru, Kenya');
    expect(note.country).toBe('KE');
    expect(parseNote(note)).toEqual(note);
  });

  it('throws on an empty place or one over 60 characters', () => {
    expect(() => noteFrom(entry('x'), '   ')).toThrow();
    expect(() => noteFrom(entry('x'), 'a'.repeat(61))).toThrow();
    expect(noteFrom(entry('x'), 'a'.repeat(60)).place).toHaveLength(60);
  });

  it('refuses what the site would silently drop, and what it accepts the site serves', () => {
    expect(() => noteFrom(entry('x', { tool: 'gone' }), 'Haifa')).toThrow();
    expect(() => noteFrom(entry('x', { stars: 0 }), 'Haifa')).toThrow();
    expect(() => noteFrom(entry('   '), 'Haifa')).toThrow();
    expect(() => noteFrom(entry('a'.repeat(501)), 'Haifa')).toThrow();
    expect(parseNote(noteFrom(entry('a'.repeat(500)), 'Haifa'))).not.toBeNull();
  });
});

describe('declined comments', () => {
  it('leave the candidates, and their vote stays in the entries untouched', () => {
    const entries = [entry('a'), entry('b'), entry('c')];
    const list = candidates(entries, [], [{ comment: 'b' }]);
    expect(list.map((c) => [c.n, c.comment])).toEqual([[1, 'a'], [3, 'c']]);
    expect(entries).toHaveLength(3);
  });

  it('are kept in their own list, never in the notes the site serves', () => {
    expect(DECLINED_KEY).toBe('rating:declined');
    expect(DECLINED_KEY).not.toBe(NOTES_KEY);
  });

  it('record the comment to match on, plus the vote facts to show, so a decline can be taken back', () => {
    expect(JSON.parse(declineRecord(entry('so-so', { n: 4 })))).toEqual({ comment: 'so-so', tool: 'merge', stars: 5, day: '2026-11-06', country: 'KE' });
  });

  it('list by raw position with stars only, no comment text', () => {
    const rows = declinedRows([
      JSON.stringify({ comment: 'x', tool: 'redact', stars: 5, day: '2026-11-17', country: 'US' }),
      'not json',
      JSON.stringify({ comment: 'y', tool: 'merge', stars: 4, day: '2026-11-23', country: 'IN' }),
    ]);
    expect(rows.map((r) => r.id)).toEqual(['d1', 'd3']);
    expect(rows[1].raw).toContain('"y"');
  });

  it('prints stars only, never the comment text', () => {
    const [row] = declinedRows([JSON.stringify({ comment: 'secret words', tool: 'redact', stars: 5, day: '2026-11-17', country: 'US' })]);
    const line = declinedLine(row);
    expect(line).toBe('d1  2026-11-17  redact  5★  US');
    expect(line).not.toContain('secret');
  });

  it('survive a stored string that is not an object', () => {
    expect(() => candidates([entry('a')], [], ['null', '5'].flatMap((x) => declinedRows([x]).map((r) => r.record)))).not.toThrow();
    expect(() => candidates([entry('a')], [], [null])).not.toThrow();
  });

  it('hide every comment with the same text, because the match is on the text', () => {
    const list = candidates([entry('Great!'), entry('Great!', { country: 'IN' })], [], [{ comment: 'Great!' }]);
    expect(list).toEqual([]);
  });
});
