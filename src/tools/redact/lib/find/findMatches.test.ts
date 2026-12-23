import { describe, expect, it } from 'vitest';
import { createPageGeometry } from '#editor/geometry/coords.ts';
import { coveredMatchIds, findMatches, isCovered } from './findMatches.ts';
import { PRESET_FINDERS, termFinder } from './finders.ts';
import { buildPageText } from './pageText.ts';
import type { FindMatch, Finder } from './types.ts';

const geometry = createPageGeometry({ cropBox: { x: 0, y: 0, width: 600, height: 800 }, rotation: 0, userUnit: 1 });
const item = (str: string, x: number, y: number) => ({ str, transform: [12, 0, 0, 12, x, y], width: str.length * 6, height: 12 });

const pages = [
  { text: buildPageText(0, [item('Jane Doe', 100, 700), item('Jane Doe again', 100, 600)]), geometry },
  { text: buildPageText(1, [item('Nobody here', 100, 700)]), geometry },
  { text: buildPageText(2, [item('JANE DOE', 100, 700)]), geometry },
];

describe('the fold of a page', () => {
  it('prepares a page once, whatever is searched for in it', () => {
    const folds: unknown[] = [];
    const finder: Finder = (_text, fold) => { folds.push(fold?.()); return []; };
    findMatches(pages, finder);
    findMatches(pages, finder);
    expect(folds[0]).toBeDefined();
    expect(folds.slice(pages.length)).toEqual(folds.slice(0, pages.length));
    expect(folds[pages.length]).toBe(folds[0]);
  });
});

describe('findMatches', () => {
  it('finds every match in page then reading order, with an id, the text and a box', () => {
    const matches = findMatches(pages, termFinder('jane doe'));
    expect(matches.map((match) => [match.id, match.text])).toEqual([
      ['0:0-8', 'Jane Doe'],
      ['0:9-17', 'Jane Doe'],
      ['2:0-8', 'JANE DOE'],
    ]);
    expect(matches.every((match) => match.boxes.length === 1)).toBe(true);
  });

  it('boxes a phone number and not the birth date in the column beside it', () => {
    const row = { text: buildPageText(0, [item('14 July 1992', 60, 700), item('202 555 0142', 300, 700)]), geometry };
    const [match, ...others] = findMatches([row], PRESET_FINDERS.phone);
    expect(others).toEqual([]);
    expect(match.text).toBe('202 555 0142');
    expect(match.boxes[0].left).toBeGreaterThan(45); // 300 of 600 points, less the padding
  });

  it('finds a term whose words stand in two columns', () => {
    const row = { text: buildPageText(0, [item('Jane', 60, 700), item('Doe', 300, 700)]), geometry };
    expect(findMatches([row], termFinder('jane doe'))).toHaveLength(1);
  });

  it('finds nothing for an empty term', () => {
    expect(findMatches(pages, termFinder('  '))).toEqual([]);
  });
});

describe('isCovered', () => {
  const match: FindMatch = { id: '0:0', pageIndex: 0, start: 0, end: 4, text: 'Jane', boxes: [{ left: 10, top: 10, width: 5, height: 2 }] };

  it('is true when a box on the same page contains every match box', () => {
    expect(isCovered(match, [{ pageIndex: 0, left: 9, top: 9, width: 8, height: 4 }])).toBe(true);
  });

  it('is false for a box on another page, or one that only overlaps', () => {
    expect(isCovered(match, [{ pageIndex: 1, left: 9, top: 9, width: 8, height: 4 }])).toBe(false);
    expect(isCovered(match, [{ pageIndex: 0, left: 12, top: 9, width: 8, height: 4 }])).toBe(false);
  });
});

describe('coveredMatchIds', () => {
  it('names the matches whose letters a box hides', () => {
    const [first] = findMatches(pages, termFinder('jane doe'), undefined, 'core');
    const covers = first.boxes.map((part) => ({ ...part, pageIndex: first.pageIndex }));
    expect([...coveredMatchIds(pages, termFinder('jane doe'), covers)]).toEqual(['0:0-8']);
    expect(coveredMatchIds(pages, termFinder('jane doe'), []).size).toBe(0);
  });
});

describe('isCovered by a copy with round ends', () => {
  const word = { id: '0:0-4', pageIndex: 0, start: 0, end: 4, boxes: [{ left: 20, top: 10, width: 10, height: 2 }] } as FindMatch;
  const copy = (left: number) => ({ pageIndex: 0, left, top: 10, width: 14, height: 2, roundEnds: [2 / 14, 2 / 14] as const });

  it('counts its straight part only, so one pushed aside no longer covers the word', () => {
    expect(isCovered(word, [copy(18)])).toBe(true);
    expect(isCovered(word, [copy(19)])).toBe(false);
    expect(isCovered(word, [{ ...copy(19), roundEnds: undefined }])).toBe(true);
  });
});
