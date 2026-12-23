import { describe, expect, it } from 'vitest';
import { createPageGeometry } from '#editor/geometry/coords.ts';
import { findMatches, hiddenBy, uncoveredMatches } from './findMatches.ts';
import { PRESET_FINDERS, termFinder } from './finders.ts';
import { buildPageText } from './pageText.ts';
import type { Finder } from './types.ts';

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

describe('hiddenBy and uncoveredMatches: whether the letters show, whoever asks', () => {
  const [first] = findMatches(pages, termFinder('jane doe'));
  const [box] = first!.boxes;
  const over = (more: object = {}) => ({ pageIndex: 0, ...box!, ...more });
  const isHidden = hiddenBy(pages);

  it('is hidden under one box over all of it on its page, and not under one that only overlaps', () => {
    expect(isHidden(first!, [over()])).toBe(true);
    expect(isHidden(first!, [over({ pageIndex: 1 })])).toBe(false);
    expect(isHidden(first!, [over({ width: box!.width * 0.8 })])).toBe(false);
    expect(isHidden(first!, [])).toBe(false);
  });

  it('is hidden under a box just as tall as the letters, lower than the one a place is covered with', () => {
    expect(isHidden(first!, [over({ top: box!.top + box!.height * 0.3, height: box!.height * 0.5 })])).toBe(true);
  });

  it('counts the straight part only of a copy with round ends, so one pushed aside no longer hides the word', () => {
    const wide = { width: box!.width + 4, roundEnds: [2 / (box!.width + 4), 2 / (box!.width + 4)] as const };
    expect(isHidden(first!, [over({ left: box!.left - 2, ...wide })])).toBe(true);
    expect(isHidden(first!, [over({ left: box!.left, ...wide })])).toBe(false);
    expect(isHidden(first!, [over({ left: box!.left, ...wide, roundEnds: undefined })])).toBe(true);
  });

  it('leaves the matches that still show, each with the box that would cover it', () => {
    expect(uncoveredMatches(pages, termFinder('jane doe'), [over()]).map(({ id }) => id)).toEqual(['0:9-17', '2:0-8']);
    expect(uncoveredMatches(pages, termFinder('jane doe'), [])[0]).toEqual(first);
  });

  it('is never hidden where the page was not read', () => {
    expect(isHidden({ ...first!, id: '7:0-8', pageIndex: 7 }, [over({ pageIndex: 7 })])).toBe(false);
  });
});
