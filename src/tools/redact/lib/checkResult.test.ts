import { describe, expect, it } from 'vitest';
import { checkResult, leftToTell } from './checkResult.ts';
import { createPageGeometry } from '#editor/geometry/coords.ts';
import type { PageGlyph } from './pageGlyphs.ts';
import { buildPageText } from './find/pageText.ts';
import { termFinder } from './find/finders.ts';
import type { CheckOutcome } from './check/runCheck.ts';
import type { Finding, SavedStructure, TermResult } from './check/types.ts';
import { englishRedactMessages as t } from '../messages.ts';

const SOUND: SavedStructure = { hiddenPages: 0, notOnlyPicture: [], undrawnParts: [], unshownFormParts: [] };
const row = (label: string, findings: Finding[] = []): TermResult => ({ term: { label, source: 'covered', finder: () => [] }, findings });
const inText = (pageIndex: number, holds?: 'unseen' | 'undeleted'): Finding => ({ kind: 'in-text', pageIndex, ...(holds ? { holds } : {}) });
const inTitle: Finding = { kind: 'in-place', place: 'title', text: 'Haifa', placeIndex: 0 };

/** A finished check of a two-page file with page 1 saved as a picture, unless a test says otherwise. */
const done = (results: TermResult[], { picturePages = [0], ...extra }: Partial<CheckOutcome> & { picturePages?: number[] } = {}, typed: TermResult[] = []) => ({
  status: 'done' as const,
  typed,
  outcome: {
    results, unsolidPages: [], structure: SOUND, traces: {} as CheckOutcome['traces'],
    context: { original: [], boxes: [], saved: { pages: [{}, {}], places: [], picturePages } } as unknown as CheckOutcome['context'],
    ...extra,
  },
});
const ONE = { kind: 'look', text: '1 thing to look at' };
const many = (count: number) => ({ kind: 'look', text: `${count} things to look at` });

describe('checkResult (PDK-185: the one line the Saved message says about the check)', () => {
  it('says nothing before a check, and the check\'s own words for one still running or that could not run', () => {
    expect(checkResult({ status: 'idle' }, 0, t)).toBeNull();
    for (const status of ['checking', 'failed', 'updated'] as const) {
      expect(checkResult({ status }, 0, t)).toEqual({ kind: 'unchecked', text: t.check[status] });
    }
  });

  it('counts one thing for each finding the check lists, whatever its word', () => {
    expect(checkResult(done([row('Haifa', [inTitle])]), 0, t)).toEqual(ONE);
    expect(checkResult(done([row('Haifa', [inTitle, inText(1, 'unseen')]), row('Dana', [inText(0, 'unseen')]), row('Levi')]), 0, t)).toEqual(many(3));
  });

  it('leaves out what the repeats already tell about', () => {
    expect(checkResult(done([row('Bakery', [inText(0), inText(1)])]), 0, t)).toBeNull();
  });

  it('counts a repeat again once the copy was let go from a hold, where no repeat is told', () => {
    expect(checkResult(done([row('Bakery', [inText(0)]), row('Haifa', [inTitle])]), 0, t)).toEqual(many(2));
  });

  it('counts a word left showing beside the person\'s own box, and still not the repeat of another', () => {
    const geometry = createPageGeometry({ cropBox: { x: 0, y: 0, width: 600, height: 800 } });
    const glyphs: PageGlyph[] = [...'Salary'].map((ch, i) => ({ unicode: ch, isSpace: false, matrix: [10, 0, 0, 10, i * 5, 400], width: 0.5 }));
    const items = [{ str: 'Salary', transform: [10, 0, 0, 10, 0, 400], width: 30, height: 10, dir: 'ltr', hasEOL: true, fontName: 'f' }];
    const page = { text: buildPageText(0, items), geometry, glyphs };
    // Over "Sal" only: the rest of the word is on the person's screen, so nothing else mentions it.
    const box = { pageIndex: 0, type: 'blackout' as const, left: 0, top: (388 / 800) * 100, width: (15 / 600) * 100, height: (16 / 800) * 100 };
    const beside: TermResult = { term: { label: 'Salary', source: 'covered', finder: termFinder('Salary') }, findings: [{ kind: 'visible-in-picture', pageIndex: 0 }] };
    const context = { original: [page], boxes: [box], saved: { pages: [{}, {}], places: [], picturePages: [0] } } as unknown as CheckOutcome['context'];
    expect(checkResult(done([beside, row('Bakery', [inText(1)])], { context }), 0, t)).toEqual(ONE);
  });

  it('counts each alarm line the check leads with: a box not solid, a page of the wrong shape, a detail left', () => {
    expect(checkResult(done([], { unsolidPages: [0, 1] }), 0, t)).toEqual(ONE);
    expect(checkResult(done([row('Haifa', [inTitle])], { unsolidPages: [0], structure: { ...SOUND, hiddenPages: 1, undrawnParts: [1] } }), 2, t)).toEqual(many(5));
  });

  it('with nothing found, uses the check\'s own sentence, and none when every page is a picture', () => {
    expect(checkResult(done([row('Haifa')]), 0, t)).toEqual({ kind: 'clear', text: t.check.allClear });
    expect(checkResult(done([]), 0, t)).toEqual({ kind: 'clear', text: t.check.nothingCoveredShort });
    expect(checkResult(done([row('Haifa')], { picturePages: [0, 1] }), 0, t)).toBeNull();
  });

  it('is about what the person covered and deleted, so their own searches in the check do not change it', () => {
    expect(checkResult(done([row('Haifa')], {}, [row('the', [inText(1)])]), 0, t)).toEqual({ kind: 'clear', text: t.check.allClear });
  });
});

describe('leftToTell (PDK-186: whether the Saved message says something nobody has asked the person about)', () => {
  const beside: Finding = { kind: 'visible-in-picture', pageIndex: 0 } as Finding;
  it('is so for a word still in sight, and for a copy that went out unchecked', () => {
    expect(leftToTell(done([row('Haifa', [inText(1)])]), 0, false)).toBe(true);
    expect(leftToTell(done([row('Haifa', [beside])]), 0, false)).toBe(true);
    for (const status of ['checking', 'failed', 'updated'] as const) expect(leftToTell({ status }, 0, false)).toBe(true);
  });
  it('is not for a copy with nothing found, a picture, which has no check, or one the check held until the person sent it anyway', () => {
    expect(leftToTell(done([row('Haifa')]), 0, false)).toBe(false);
    expect(leftToTell({ status: 'idle' }, 0, false)).toBe(false);
    expect(leftToTell(done([row('Haifa', [inTitle, inText(1)])]), 0, false)).toBe(false);
    expect(leftToTell(done([row('Haifa', [inText(1)])]), 1, false)).toBe(false);
  });
  it('is not for a word whose every place the note told about while they covered', () => {
    const pages = [0, 1].map((pageIndex) => ({ text: buildPageText(pageIndex, [{ str: 'Haifa', transform: [12, 0, 0, 12, 100, 700], width: 30, height: 12 }]), geometry: createPageGeometry({ cropBox: { x: 0, y: 0, width: 600, height: 800 } }) }));
    const found = done([row('Haifa', [inText(1)])]);
    if (found.status === 'done') {
      found.outcome.results[0]!.term.finder = termFinder('Haifa');
      Object.assign(found.outcome.context, { original: pages, boxes: [] });
    }
    expect(leftToTell(found, 0, false, [{ pageIndex: 1, start: 0, end: 5 }])).toBe(false);
    expect(leftToTell(found, 0, false, [{ pageIndex: 0, start: 0, end: 5 }])).toBe(true);
  });
  it('is so whenever Redact took file details out, which only the message says', () => {
    expect(leftToTell(done([row('Haifa')]), 0, true)).toBe(true);
  });
});
