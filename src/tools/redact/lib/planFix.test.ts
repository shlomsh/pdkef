import { describe, expect, it } from 'vitest';
import type { CheckOutcome } from './check/runCheck.ts';
import { termFinder } from './find/finders.ts';
import { boxOver, glyphPage } from './glyphPages.test-helper.ts';
import { planFix } from './planFix.ts';
import type { RedactElement } from './redactElements.ts';

const NAME = 'Dana Example';
// The name is covered on the first page, and twice on the second.
const original = [glyphPage(0, { str: NAME }), glyphPage(1, { str: NAME }, { str: NAME, y: 600 })];
const FIRST = '1:0-12';
const SECOND = '1:13-25';

/** The check found the name in the text of the copy's second page. */
const plan = (own: RedactElement, skipped: readonly string[] = []) => planFix({
  outcome: {
    results: [{ term: { label: NAME, source: 'covered', finder: termFinder(NAME) }, findings: [{ kind: 'in-text', pageIndex: 1 }] }],
    unsolidPages: [], structure: { hiddenPages: 0, notOnlyPicture: [], undrawnParts: [], unshownFormParts: [] }, traces: {},
    context: { original, boxes: [], saved: { places: [], picturePages: [] } },
  } as unknown as CheckOutcome,
  detailsSurvived: 0, elements: [own], skipped, file: [], deletedIds: new Set<string>(),
});
const idsOf = ({ matches }: ReturnType<typeof plan>) => matches.map(({ id }) => id);

describe('planFix (PDK-179)', () => {
  it('covers each spot on the page the way the person covered the first', () => {
    const fix = plan(boxOver('a', 0, 12, 700, { type: 'blur', color: undefined, strength: 0.8 }));
    expect(idsOf(fix)).toEqual([FIRST, SECOND]);
    expect(fix.matches.map(fix.styleOf)).toEqual([{ type: 'blur', strength: 0.8 }, { type: 'blur', strength: 0.8 }]);
    expect(fix.otherGaps).toBe(false);
  });

  it('leaves alone a place the person left as it is', () => {
    expect(idsOf(plan(boxOver('a', 0, 12), [FIRST]))).toEqual([SECOND]);
  });

  it('lets a Whiteout that follows its page take the other page\'s colour, and copies one that was picked', () => {
    const style = (more: object) => { const fix = plan(boxOver('a', 0, 12, 700, { type: 'whiteout', color: '#dddddd', ...more })); return fix.styleOf(fix.matches[0]!); };
    expect(style({ colorMode: 'auto' })).toEqual({ type: 'whiteout', colorMode: 'auto' });
    expect(style({})).toEqual({ type: 'whiteout', color: '#dddddd' });
  });
});
