import { describe, expect, it } from 'vitest';
import { mixNotes as mix } from './notesMix';
import { IN_VIEW } from './notesStrip';
import type { PinnedNote } from './pinnedNote';

const mixNotes = (notes: readonly PinnedNote[], most = 100) => mix(notes, most);
const vote = (tool: string, country: string, day = '2026-12-10') => ({ tool, stars: 5, country, day }) as PinnedNote;
const words = (tool: string, country: string, day = '2026-12-10') =>
  ({ tool, stars: 5, comment: `${country} ${day}`, place: country, country, day }) as PinnedNote;
const COUNTRIES = ['DE', 'JO', 'BR', 'GB', 'ID', 'MU', 'EG', 'PH', 'SA', 'PK', 'BD', 'MX', 'GR', 'ES', 'NL', 'FR', 'TR', 'NZ', 'CR', 'CA', 'AU'];
const screens = (notes: readonly PinnedNote[]) =>
  Array.from({ length: Math.ceil(notes.length / IN_VIEW) }, (_, i) => notes.slice(i * IN_VIEW, (i + 1) * IN_VIEW));
const worded = (notes: readonly PinnedNote[]) => notes.filter((n) => n.comment).length;

describe('mixNotes', () => {
  it('keeps every note, once', () => {
    const all = [words('merge', 'IL'), ...COUNTRIES.map((c) => vote('redact', c))];
    const mixed = mixNotes(all);
    expect(mixed).toHaveLength(all.length);
    expect(new Set(mixed)).toEqual(new Set(all));
  });

  it('opens with a note in words', () => {
    expect(mixNotes([vote('sign', 'DE'), words('merge', 'IL')])[0]!.comment).toBeDefined();
  });

  it('shows no country twice on the first screen while others are waiting', () => {
    const all = [
      ...['IL', 'IL', 'IL', 'US', 'US', 'AE', 'JM', 'KE', 'RO'].map((c, i) => words('redact', c, `2026-12-${20 - i}`)),
      ...COUNTRIES.map((c) => vote('redact', c)),
      vote('split', 'IL'),
    ];
    const first = mixNotes(all).slice(0, IN_VIEW).map((n) => n.country);
    expect(new Set(first).size).toBe(IN_VIEW);
  });

  it('has fewer words on the first screen rather than one country twice', () => {
    const all = [...['IL', 'IL', 'IL', 'IL', 'US', 'AE', 'KE'].map((c) => words('redact', c)), ...COUNTRIES.map((c) => vote('redact', c))];
    const first = mixNotes(all).slice(0, IN_VIEW);
    expect(new Set(first.map((n) => n.country)).size).toBe(IN_VIEW);
    expect(worded(first)).toBe(4);
  });

  it('fills the first screen with words when the votes all come from one country', () => {
    const all = [...COUNTRIES.slice(0, 9).map((c) => words('redact', c)), ...Array.from({ length: 40 }, () => vote('redact', 'DE'))];
    const first = mixNotes(all).slice(0, IN_VIEW).map((n) => n.country);
    expect(new Set(first).size).toBe(IN_VIEW);
  });

  it('does not take notes whose country is unknown for one country', () => {
    const unknown = Array.from({ length: 10 }, () => ({ tool: 'redact', stars: 5, comment: 'Lovely', place: 'Somewhere' }) as PinnedNote);
    expect(worded(mixNotes([...unknown, ...COUNTRIES.map((c) => vote('redact', c))]).slice(0, IN_VIEW))).toBe(6);
  });

  it('never leaves a note in words out while a vote is on the board', () => {
    for (const [inWords, inVotes] of [[30, 100], [30, 40], [15, 60], [45, 10], [10, 0], [1, 60], [7, 3], [44, 44]] as const) {
      const all = [...Array.from({ length: inWords }, (_, i) => words('redact', COUNTRIES[i % 21]!)), ...Array.from({ length: inVotes }, (_, i) => vote('sign', COUNTRIES[i % 21]!))];
      const board = mixNotes(all, 45);
      expect([inWords, inVotes, board.length, worded(board)]).toEqual([inWords, inVotes, Math.min(45, inWords + inVotes), inWords]);
      expect(new Set(board).size).toBe(board.length);
    }
  });

  it('keeps a quiet tool on a board too small for every vote', () => {
    const all = [...COUNTRIES.map((c) => vote('redact', c, '2026-12-22')), vote('split', 'AT', '2026-01-02')];
    expect(mixNotes(all, 9).map((n) => n.tool)).toContain('split');
  });

  it('gives the first screen the tools a busy one would crowd out', () => {
    const all = [...COUNTRIES.map((c) => vote('redact', c, '2026-12-22')), vote('sign', 'CH', '2026-11-17'), vote('highlight-pdf', 'AT', '2026-11-02')];
    const first = mixNotes(all).slice(0, IN_VIEW).map((n) => n.tool);
    expect(first).toEqual(expect.arrayContaining(['sign', 'highlight-pdf']));
  });

  it('takes the newest among equals, words and votes alike, and one without a day last', () => {
    const undated = { tool: 'redact', stars: 5, comment: 'x', place: 'India' } as PinnedNote;
    expect(mixNotes([undated, words('redact', 'KE', '2026-11-01'), words('redact', 'US', '2026-12-01')]).map((n) => n.country)).toEqual(['US', 'KE', undefined]);
    const votes = mixNotes([vote('redact', 'DE', '2026-12-01'), vote('redact', 'JO', '2026-12-20'), vote('redact', 'BR', '2026-12-10')]);
    expect(votes.map((n) => n.country)).toEqual(['JO', 'BR', 'DE']);
  });

  it('puts six notes in words on the first screen and shares the rest among the others', () => {
    const all = [
      ...['IL', 'US', 'AE', 'JM', 'KE', 'RO', 'IN', 'TW', 'HT', 'BY', 'RW', 'TH'].map((c) => words('redact', c)),
      ...COUNTRIES.map((c) => vote('sign', c)),
      ...COUNTRIES.slice(0, 6).map((c) => vote('merge', c)),
    ];
    const counts = screens(mixNotes(all)).map(worded);
    expect(counts[0]).toBe(6);
    expect(counts.slice(1).reduce((a, b) => a + b, 0)).toBe(6);
    expect(Math.min(...counts.slice(1))).toBeGreaterThanOrEqual(1);
  });

  it('has a vote in every column of the first screen, never two side by side', () => {
    const all = [...COUNTRIES.slice(0, 8).map((c) => words('redact', c)), ...COUNTRIES.slice(8).map((c) => vote('sign', c))];
    const rows = [0, 3, 6].map((at) => mixNotes(all).slice(at, at + 3).findIndex((n) => !n.comment));
    expect(new Set(rows).size).toBe(3);
    expect(rows).not.toContain(-1);
  });

  it('lays the words out differently on the next screen, so an arrow never lands on the same picture', () => {
    const all = [...COUNTRIES.slice(0, 10).map((c) => words('redact', c)), ...COUNTRIES.slice(4).map((c) => vote('sign', c))];
    const places = screens(mixNotes(all)).slice(1).map((s) => s.flatMap((n, i) => (n.comment ? [i] : [])));
    expect(places.map((at) => at.length)).toEqual([2, 2]);
    expect(places[0]).not.toEqual(places[1]);
  });

  it('fills the board with votes when nobody has left words, and with words when there are no votes', () => {
    expect(mixNotes(COUNTRIES.map((c) => vote('redact', c)))).toHaveLength(COUNTRIES.length);
    expect(mixNotes(COUNTRIES.map((c) => words('redact', c)))).toHaveLength(COUNTRIES.length);
    expect(mixNotes([])).toEqual([]);
  });
});
