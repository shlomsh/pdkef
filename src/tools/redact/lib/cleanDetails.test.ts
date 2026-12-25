import { describe, expect, it } from 'vitest';
import { undecided } from './checkHold.ts';
import { cleanedKind, detailsToClean } from './cleanDetails.ts';
import type { CheckOutcome } from './check/runCheck.ts';
import type { Finding, PlaceKind, SavedPlace, SavedStructure, TermResult } from './check/types.ts';

const SOUND: SavedStructure = { hiddenPages: 0, notOnlyPicture: [], undrawnParts: [], unshownFormParts: [] };
const DETAILS = ['title', 'author', 'subject', 'keywords', 'metadata'] as const;
const place = (kind: PlaceKind, extra: Partial<SavedPlace> = {}): SavedPlace => ({ kind, text: 'Haifa', ...extra });
const inPlace = (places: SavedPlace[], placeIndex: number): Finding => ({ kind: 'in-place', place: places[placeIndex]!.kind, text: 'Haifa', placeIndex, ...(places[placeIndex]!.removable === false ? { removable: false } : {}) });
const row = (findings: Finding[]): TermResult => ({ term: { label: 'Haifa', source: 'covered', finder: () => [] }, findings });
const outcome = (places: SavedPlace[], results: TermResult[], extra: Partial<CheckOutcome> = {}) => ({
  results, unsolidPages: [], unread: null, structure: SOUND, traces: {} as CheckOutcome['traces'],
  context: { original: [], boxes: [], saved: { pages: [], places, picturePages: [0] } } as unknown as CheckOutcome['context'],
  ...extra,
});
const found = (places: SavedPlace[], extra: Finding[] = []) => outcome(places, [row([...places.map((_, i) => inPlace(places, i)), ...extra])]);

describe('detailsToClean: the file details Redact takes out by itself', () => {
  it.each(DETAILS)('cleans a word held only in the %s', (kind) => {
    const places = [place(kind)];
    expect(detailsToClean(found(places), 0)).toEqual(places);
  });

  it('takes a place found under two words once, with the repeats in plain sight already set aside', () => {
    const places = [place('title'), place('metadata')];
    const results = [row([inPlace(places, 0), { kind: 'in-text', pageIndex: 1 }]), row([inPlace(places, 0), inPlace(places, 1), { kind: 'visible-in-picture', pageIndex: 0 }])];
    expect(detailsToClean(undecided(outcome(places, results), []), 0)).toEqual(places);
  });

  it.each(['bookmark', 'field', 'comment', 'link', 'attachment', 'unused'] as const)('leaves the hold as it is when the word is also in a %s', (kind) => {
    expect(detailsToClean(found([place('title'), place(kind)]), 0)).toBeNull();
  });

  it.each(['unseen', 'undeleted'] as const)('leaves the hold when a page holds it too (%s)', (holds) => {
    expect(detailsToClean(found([place('title')], [{ kind: 'in-text', pageIndex: 0, holds }]), 0)).toBeNull();
  });

  it('leaves the hold for a detail that cannot be taken out', () => {
    expect(detailsToClean(found([place('title', { removable: false })]), 0)).toBeNull();
  });

  it('leaves the hold for a box not solid, a structure finding or a surviving detail', () => {
    const places = [place('title')];
    expect(detailsToClean({ ...found(places), unsolidPages: [0] }, 0)).toBeNull();
    expect(detailsToClean({ ...found(places), structure: { ...SOUND, hiddenPages: 1 } }, 0)).toBeNull();
    expect(detailsToClean(found(places), 1)).toBeNull();
  });

  it('has nothing to clean in a copy nothing holds', () => {
    expect(detailsToClean(undecided(outcome([], [row([{ kind: 'in-text', pageIndex: 0 }])]), []), 0)).toBeNull();
    expect(detailsToClean(outcome([], []), 0)).toBeNull();
  });
});

describe('cleanedKind: which line the Saved message says', () => {
  it('is the title when the only other detail is the same title kept in the metadata', () => {
    expect(cleanedKind([place('title')])).toBe('title');
    expect(cleanedKind([place('metadata'), place('title')])).toBe('title');
  });

  it('is the details otherwise', () => {
    expect(cleanedKind([place('metadata')])).toBe('details');
    expect(cleanedKind([place('title'), place('author')])).toBe('details');
    expect(cleanedKind([place('keywords')])).toBe('details');
  });
});
