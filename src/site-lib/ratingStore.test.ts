import { describe, expect, it } from 'vitest';
import {
  RATING_DAILY_CAP,
  RATING_ENTRIES_KEEP,
  RATING_ENTRIES_KEY,
  ratingCapCommands,
  ratingCommands,
  ratingCountsFromResults,
  ratingChangeCommands,
  ratingEntryCommands,
  ratingGeo,
  ratingReadCommands,
  ratingTotalKey,
  voteKeyHash,
  notesFromResults,
  notesReadCommands,
} from './ratingStore.js';

describe('ratingStore', () => {
  it('caps at 300 a day under its own key', () => {
    expect(RATING_DAILY_CAP).toBe(300);
    expect(ratingTotalKey('2026-10-21')).toBe('rating:total:2026-10-21');
    expect(ratingCapCommands('2026-10-21')).toEqual([['INCR', 'rating:total:2026-10-21']]);
  });

  it('counts a vote with one HINCRBY and no expiry', () => {
    const cmds = ratingCommands({ name: 'tool_rating', properties: { tool: 'merge', stars: 4 } });
    expect(cmds).toEqual([['HINCRBY', 'rating:merge', '4', 1]]);
  });

  it('reads one HGETALL per tool', () => {
    expect(ratingReadCommands(['merge', 'sign'])).toEqual([['HGETALL', 'rating:merge'], ['HGETALL', 'rating:sign']]);
  });

  it('parses HGETALL replies and ignores junk', () => {
    const counts = ratingCountsFromResults(
      ['merge', 'sign', 'split', 'redact'],
      [
        { result: ['5', '12', '4', '3', '9', '1', 'x', '2', '2', 'many', '1'] },
        { result: [] },
        { result: 'nope' },
        {},
      ],
    );
    expect(counts.merge).toEqual({ 1: 0, 2: 0, 3: 0, 4: 3, 5: 12 });
    expect(counts.sign).toEqual({ 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 });
    expect(counts.split).toEqual({ 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 });
    expect(counts.redact).toEqual({ 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 });
  });

  describe('geo and entries (SEO-48)', () => {
    const headers = (h: Record<string, string>) => ({ get: (n: string) => h[n] ?? null });

    it('keeps a two-letter country and a short upper-case region', () => {
      expect(ratingGeo(headers({ 'x-vercel-ip-country': 'IL', 'x-vercel-ip-country-region': 'TA' }))).toEqual({ country: 'IL', region: 'TA' });
    });

    it('drops lowercase or garbage values, and missing headers, leaving the key absent', () => {
      const geo = ratingGeo(headers({ 'x-vercel-ip-country': 'il', 'x-vercel-ip-country-region': 'toolong' }));
      expect(geo).toEqual({});
      expect('country' in geo || 'region' in geo).toBe(false);
      expect(ratingGeo(headers({}))).toEqual({});
      expect(ratingGeo(headers({ 'x-vercel-ip-country': 'US' }))).toEqual({ country: 'US' });
    });

    it('pushes a rating entry then trims, never expires', () => {
      const event = { name: 'tool_rating', properties: { tool: 'merge', stars: 4 } } as const;
      const cmds = ratingEntryCommands(event, { country: 'IL', region: 'TA' }, '2026-10-26');
      expect(RATING_ENTRIES_KEY).toBe('rating:entries');
      expect(RATING_ENTRIES_KEEP).toBe(10000);
      expect(cmds).toEqual([
        ['RPUSH', 'rating:entries', '{"tool":"merge","stars":4,"day":"2026-10-26","country":"IL","region":"TA"}'],
        ['LTRIM', 'rating:entries', -10000, -1],
      ]);
    });

    it('records the OK to show a comment beside it', () => {
      const event = { name: 'tool_rating_comment', properties: { tool: 'sign', stars: 5, comment: 'lovely', share: true } } as const;
      expect(ratingEntryCommands(event, {}, '2026-11-06')[0][2]).toBe('{"tool":"sign","stars":5,"day":"2026-11-06","comment":"lovely","share":true}');
    });

    it('adds the comment last for a comment event', () => {
      const event = { name: 'tool_rating_comment', properties: { tool: 'sign', stars: 2, comment: 'slow' } } as const;
      expect(ratingEntryCommands(event, {}, '2026-10-26')[0]).toEqual([
        'RPUSH',
        'rating:entries',
        '{"tool":"sign","stars":2,"day":"2026-10-26","comment":"slow"}',
      ]);
    });
  });

  describe('notes', () => {
    const names = (_country: string, region: string) => `Region ${region}`;
    const note = { tool: 'merge', stars: 5, comment: 'Quick and private', place: 'Nakuru, Kenya' };

    it('reads the newest approved notes and the recent votes', () => {
      expect(notesReadCommands()).toEqual([['LRANGE', 'rating:notes', -30, -1], ['LRANGE', 'rating:entries', -200, -1]]);
    });

    it('returns valid notes newest first and drops anything else', () => {
      const stored = [{ ...note, comment: 'old' }, 'not json', JSON.stringify({ ...note, stars: 9 }), note].map((v) =>
        typeof v === 'string' ? v : JSON.stringify(v),
      );
      expect(notesFromResults({ result: stored }, undefined, names).map((n) => n.comment)).toEqual(['Quick and private', 'old']);
    });

    it('is empty for a missing or unexpected reply', () => {
      expect(notesFromResults(undefined, undefined, names)).toEqual([]);
      expect(notesFromResults({ result: 'x' }, { result: 'x' }, names)).toEqual([]);
      expect(notesFromResults({ result: [5, null] }, { result: [5, null] }, names)).toEqual([]);
    });

    const vote = (tool: string, country: string | undefined, extra = {}) =>
      JSON.stringify({ tool, stars: 5, day: '2026-11-06', ...(country ? { country, region: 'X' } : {}), ...extra });

    it('fills up with recent votes as tool, stars and country, nothing else', () => {
      const words = JSON.stringify({ tool: 'merge', stars: 5, comment: 'Lovely', place: 'Haifa, Israel' });
      const notes = notesFromResults({ result: [words] }, { result: [vote('sign', 'KE'), vote('redact', 'AU')] }, names);
      expect(notes).toEqual([
        { tool: 'merge', stars: 5, comment: 'Lovely', place: 'Haifa, Israel' },
        { tool: 'redact', stars: 5, country: 'AU', region: 'Region X', day: '2026-11-06' },
        { tool: 'sign', stars: 5, country: 'KE', region: 'Region X', day: '2026-11-06' },
      ]);
    });

    it('never turns a comment into a note, and skips a vote with no country', () => {
      const entries = [vote('sign', 'KE', { comment: 'private words' }), vote('merge', undefined)];
      expect(notesFromResults(undefined, { result: entries }, names)).toEqual([]);
    });

    it('keeps variety: one note per tool and country, newest first', () => {
      const entries = [vote('redact', 'KE', { stars: 4 }), vote('redact', 'AU'), vote('redact', 'KE'), vote('redact', 'KE', { region: 'Y' })];
      expect(notesFromResults(undefined, { result: entries }, names)).toEqual([
        { tool: 'redact', stars: 5, country: 'KE', region: 'Region Y', day: '2026-11-06' },
        { tool: 'redact', stars: 5, country: 'AU', region: 'Region X', day: '2026-11-06' },
      ]);
    });

    it('falls back to the country when a region has no name', () => {
      const notes = notesFromResults(undefined, { result: [vote('merge', 'TW')] }, () => undefined);
      expect(notes).toEqual([{ tool: 'merge', stars: 5, country: 'TW', day: '2026-11-06' }]);
    });

    const countries = (n: number) => Array.from({ length: n }, (_, i) => `A${String.fromCharCode(65 + (i % 26))}`);

    it('carries at most a full board of 27 per tool, however many votes there are', () => {
      const entries = Array.from({ length: 40 }, (_, i) => vote('merge', `A${String.fromCharCode(65 + (i % 26))}`, i < 26 ? {} : { country: `B${String.fromCharCode(65 + i - 26)}` }));
      expect(notesFromResults(undefined, { result: entries }, names)).toHaveLength(27);
    });

    it('dates an approved note by its comment when the note was approved without a day', () => {
      const words = JSON.stringify({ tool: 'redact', stars: 5, comment: 'Lovely', place: 'Jharkhand, India' });
      const entries = [vote('redact', 'IN', { comment: 'Lovely', day: '2026-11-11' })];
      expect(notesFromResults({ result: [words] }, { result: entries }, names)[0]).toEqual({
        tool: 'redact', stars: 5, comment: 'Lovely', place: 'Jharkhand, India', day: '2026-11-11',
      });
    });

    it('leaves out the vote of a person whose words are already on the board', () => {
      const words = JSON.stringify({ tool: 'redact', stars: 5, comment: 'Lovely', place: 'Jharkhand, India', country: 'IN' });
      const notes = notesFromResults({ result: [words] }, { result: [vote('redact', 'IN'), vote('merge', 'IN')] }, names);
      expect(notes.map((n) => `${n.tool}:${n.comment ?? ''}`)).toEqual(['redact:Lovely', 'merge:']);
    });

    it('keeps the day an approved note carries', () => {
      const words = JSON.stringify({ tool: 'redact', stars: 5, comment: 'Lovely', place: 'Haifa', day: '2026-11-09' });
      expect(notesFromResults({ result: [words] }, undefined, names)[0]!.day).toBe('2026-11-09');
    });

    it('drops a note whose day is not a date', () => {
      const words = JSON.stringify({ tool: 'redact', stars: 5, comment: 'Lovely', place: 'Haifa', day: 'soon' });
      expect(notesFromResults({ result: [words] }, undefined, names)).toEqual([]);
    });

    it('leaves a quiet tool its notes when another tool has every recent vote', () => {
      const entries = [vote('redact', 'KE'), ...countries(26).map((c) => vote('merge', c))];
      expect(notesFromResults(undefined, { result: entries }, names).filter((n) => n.tool === 'redact')).toHaveLength(1);
    });

    it('opens with one note from each tool, so a busy tool does not fill the first four', () => {
      const entries = [vote('sign', 'KE'), vote('redact', 'KE'), ...countries(5).map((c) => vote('merge', c))];
      expect(notesFromResults(undefined, { result: entries }, names).slice(0, 3).map((n) => n.tool)).toEqual(['merge', 'redact', 'sign']);
    });

    it('puts every note with words ahead of the votes', () => {
      const words = JSON.stringify({ tool: 'sign', stars: 5, comment: 'Lovely', place: 'Haifa, Israel' });
      const notes = notesFromResults({ result: [words] }, { result: [vote('merge', 'KE'), vote('redact', 'AU')] }, names);
      expect(notes[0]!.comment).toBe('Lovely');
    });
  });
  describe('vote keys (PDK-143)', () => {
    const KEY = 'a'.repeat(32);
    const HASH = 'b'.repeat(32);
    const row = (o: object) => JSON.stringify({ tool: 'merge', stars: 5, day: '2026-12-10', k: HASH, ...o });

    it('hashes a key to the first 32 hex characters of its SHA-256', async () => {
      const full = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(KEY))))
        .map((b) => b.toString(16).padStart(2, '0')).join('');
      expect(await voteKeyHash(KEY)).toBe(full.slice(0, 32));
    });

    it('stores k on an entry when given, and never key', () => {
      const event = { name: 'tool_rating' as const, properties: { tool: 'merge' as const, stars: 4 as const, key: KEY } };
      const [push] = ratingEntryCommands(event, {}, '2026-12-10', HASH);
      expect(JSON.parse(String(push[2]))).toEqual({ tool: 'merge', stars: 4, day: '2026-12-10', k: HASH });
      expect(String(push[2])).not.toContain(KEY);
      expect(JSON.parse(String(ratingEntryCommands(event, {}, '2026-12-10')[0][2]))).not.toHaveProperty('k');
    });

    const change = (p: object) => ({ tool: 'merge' as const, key: KEY, ...p });

    it('moves the count and rewrites only the vote row: words keep the stars they were written with', () => {
      const rows = [row({ k: 'c'.repeat(32) }), row({}), row({ stars: 3, comment: 'ok' })];
      expect(ratingChangeCommands(rows, HASH, change({ stars: 2 }))).toEqual([
        ['LSET', RATING_ENTRIES_KEY, 1, row({ stars: 2 })],
        ['HINCRBY', 'rating:merge', '5', -1],
        ['HINCRBY', 'rating:merge', '2', 1],
      ]);
    });

    it('adds share only to the row with a comment, and moves no count', () => {
      const rows = [row({}), row({ comment: 'ok' })];
      expect(ratingChangeCommands(rows, HASH, change({ share: true }))).toEqual([
        ['LSET', RATING_ENTRIES_KEY, 1, row({ comment: 'ok', share: true })],
      ]);
    });

    it('never shares a reason written with a low rating, even after the vote became five stars', () => {
      const rows = [row({}), row({ stars: 2, comment: 'it was slow' }), row({ comment: 'great now' })];
      expect(ratingChangeCommands(rows, HASH, change({ share: true }))).toEqual([
        ['LSET', RATING_ENTRIES_KEY, 2, row({ comment: 'great now', share: true })],
      ]);
    });

    it('changes nothing once the record is full, since every new vote then shifts the indices it read', () => {
      const rows = [...Array(RATING_ENTRIES_KEEP - 1).fill(row({ k: 'c'.repeat(32) })), row({})];
      expect(ratingChangeCommands(rows, HASH, change({ stars: 2 }))).toEqual([]);
    });

    it('moves only the latest vote row when a key somehow has two, so rows and count stay in step', () => {
      const rows = [row({ stars: 4 }), row({})];
      expect(ratingChangeCommands(rows, HASH, change({ stars: 2 }))).toEqual([
        ['LSET', RATING_ENTRIES_KEY, 1, row({ stars: 2 })],
        ['HINCRBY', 'rating:merge', '5', -1],
        ['HINCRBY', 'rating:merge', '2', 1],
      ]);
    });

    it('returns nothing for an unknown key, another tool, or no difference', () => {
      expect(ratingChangeCommands([row({})], 'd'.repeat(32), change({ stars: 1 }))).toEqual([]);
      expect(ratingChangeCommands([row({ tool: 'sign' })], HASH, change({ stars: 1 }))).toEqual([]);
      expect(ratingChangeCommands([row({})], HASH, change({ stars: 5 }))).toEqual([]);
      expect(ratingChangeCommands([row({})], HASH, change({ share: true }))).toEqual([]);
      expect(ratingChangeCommands(['junk', 7, null], HASH, change({ stars: 1 }))).toEqual([]);
    });

    it('reads the 0 a decrement leaves as 0', () => {
      const counts = ratingCountsFromResults(['merge'], [{ result: ['5', '0', '4', '2'] }]);
      expect(counts.merge).toEqual({ 1: 0, 2: 0, 3: 0, 4: 2, 5: 0 });
    });

    it('serves notes without the k of the entries they came from', () => {
      const entries = { result: [row({ country: 'IL' })] };
      const notes = notesFromResults({ result: [] }, entries, () => undefined);
      expect(notes.length).toBe(1);
      for (const n of notes) expect(n).not.toHaveProperty('k');
    });
  });
});
