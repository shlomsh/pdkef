import { describe, expect, it } from 'vitest';
import { fixPlan, holdLines, needsFixing } from './checkHold.ts';
import type { CheckOutcome } from './check/runCheck.ts';
import type { Finding, SavedPlace } from './check/types.ts';
import { englishRedactMessages as t } from '../messages.ts';
import { findingText, structureNotes, unsolidNote } from './check/checkCopy.ts';

const term = (label: string) => ({ label, source: 'covered' as const, finder: () => [] });
const bookmark: SavedPlace = { kind: 'bookmark', text: 'Haifa office' } as SavedPlace;
const outcome = (findings: Array<[string, Finding[]]>, extra: Partial<CheckOutcome> = {}): CheckOutcome => ({
  results: findings.map(([label, list]) => ({ term: term(label), findings: list })),
  unsolidPages: [],
  structure: { hiddenPages: 0, notOnlyPicture: [] },
  traces: {} as CheckOutcome['traces'],
  context: { original: [], boxes: [], saved: { places: [bookmark], picturePages: [] } } as unknown as CheckOutcome['context'],
  ...extra,
});

describe('needsFixing (PDK-179)', () => {
  it('a clean outcome downloads', () => {
    expect(needsFixing(outcome([['Haifa', []]]), 0)).toBe(false);
  });

  it.each([
    ['a word still in the text', outcome([['Haifa', [{ kind: 'in-text', pageIndex: 2 }]]]), 0],
    ['a word visible in a picture', outcome([['Haifa', [{ kind: 'visible-in-picture', pageIndex: 0 }]]]), 0],
    ['a word in a bookmark', outcome([['Haifa', [{ kind: 'in-place', place: 'bookmark', text: 'Haifa office', placeIndex: 0 }]]]), 0],
    ['a box that is not solid', outcome([], { unsolidPages: [1] }), 0],
    ['a hidden page', outcome([], { structure: { hiddenPages: 1, notOnlyPicture: [] } }), 0],
    ['a covered page holding more than its picture', outcome([], { structure: { hiddenPages: 0, notOnlyPicture: [3] } }), 0],
    ['a detail that survived', outcome([]), 1],
  ] as const)('holds on %s', (_label, result, survived) => {
    expect(needsFixing(result, survived)).toBe(true);
  });
});

describe('fixPlan (PDK-179)', () => {
  it('covers each word on its page and removes each removable place', () => {
    const plan = fixPlan(outcome([
      ['Haifa', [{ kind: 'in-text', pageIndex: 2 }, { kind: 'in-place', place: 'bookmark', text: 'Haifa office', placeIndex: 0 }]],
      ['Dana', [{ kind: 'visible-in-picture', pageIndex: 0 }]],
    ]), 0);
    expect(plan.cover.map(({ term: { label }, pageIndex }) => [label, pageIndex])).toEqual([['Haifa', 2], ['Dana', 0]]);
    expect(plan.places).toEqual([bookmark]);
    expect(plan.complete).toBe(true);
  });

  it('a place it cannot remove leaves the plan incomplete', () => {
    const plan = fixPlan(outcome([['Haifa', [{ kind: 'in-place', place: 'field', text: 'Haifa', placeIndex: 0, removable: false }]]]), 0);
    expect(plan.places).toEqual([]);
    expect(plan.complete).toBe(false);
  });

  it.each([
    ['an unsolid box', outcome([], { unsolidPages: [0] }), 0],
    ['a hidden page', outcome([], { structure: { hiddenPages: 2, notOnlyPicture: [] } }), 0],
    ['a surviving detail', outcome([]), 1],
  ] as const)('%s is not something Fix it can do', (_label, result, survived) => {
    const plan = fixPlan(result, survived);
    expect(plan.cover).toEqual([]);
    expect(plan.places).toEqual([]);
    expect(plan.complete).toBe(false);
  });

  it('removes a place found under two words once', () => {
    const plan = fixPlan(outcome([
      ['Haifa', [{ kind: 'in-place', place: 'bookmark', text: 'Haifa office', placeIndex: 0 }]],
      ['office', [{ kind: 'in-place', place: 'bookmark', text: 'Haifa office', placeIndex: 0 }]],
    ]), 0);
    expect(plan.places).toEqual([bookmark]);
  });
});

describe('holdLines (PDK-179)', () => {
  it('says each finding with its word, then the file-wide notes', () => {
    const found: Finding = { kind: 'in-text', pageIndex: 2 };
    const result = outcome([['Haifa', [found]]], { unsolidPages: [1], structure: { hiddenPages: 1, notOnlyPicture: [] } });
    expect(holdLines(result, ['Author'], t)).toEqual({
      lines: [
        unsolidNote([1], t),
        ...structureNotes({ hiddenPages: 1, notOnlyPicture: [] }, t),
        "Still in the saved copy: Author. Don't share it yet.",
        `“Haifa” · ${findingText(found, t)}`,
      ],
      more: 0,
    });
  });

  it('shows the first four and counts the rest', () => {
    const many: Finding[] = [0, 1, 2, 3, 4, 5].map((pageIndex) => ({ kind: 'in-text', pageIndex }));
    const { lines, more } = holdLines(outcome([['Haifa', many]]), [], t);
    expect(lines).toHaveLength(4);
    expect(more).toBe(2);
  });
});
