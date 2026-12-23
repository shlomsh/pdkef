import { describe, expect, it } from 'vitest';
import { cameOutWrong, coverStyleOf, deleteRepeats, fixPlan, holdLines, holdReasons, letGoIds, markOwners, pointAtLines, undecided } from './checkHold.ts';
import { createPageGeometry } from '#editor/geometry/coords.ts';
import type { PageGlyph } from './pageGlyphs.ts';
import { buildPageText } from './find/pageText.ts';
import { termFinder } from './find/finders.ts';
import type { CheckOutcome } from './check/runCheck.ts';
import type { Finding, SavedPlace } from './check/types.ts';
import { englishRedactMessages as t } from '../messages.ts';
import { findingText, structureNotes, unsolidNote } from './check/checkCopy.ts';

const term = (label: string) => ({ label, source: 'covered' as const, finder: () => [] });
const bookmark: SavedPlace = { kind: 'bookmark', text: 'Haifa office' } as SavedPlace;
const outcome = (findings: Array<[string, Finding[]]>, extra: Partial<CheckOutcome> = {}): CheckOutcome => ({
  results: findings.map(([label, list]) => ({ term: term(label), findings: list })),
  unsolidPages: [],
  structure: { hiddenPages: 0, notOnlyPicture: [], undrawnParts: [], unshownFormParts: [] },
  traces: {} as CheckOutcome['traces'],
  context: { original: [], boxes: [], saved: { places: [bookmark], picturePages: [] } } as unknown as CheckOutcome['context'],
  ...extra,
});

describe('holdReasons (PDK-179, PDK-181)', () => {
  const structure = { hiddenPages: 0, notOnlyPicture: [], undrawnParts: [], unshownFormParts: [] };
  const word: Finding = { kind: 'in-text', pageIndex: 2, holds: 'unseen' };
  it.each([
    ['a clean copy', outcome([['Haifa', []]]), 0, []],
    ['a word left where nobody sees it', outcome([['Haifa', [word]]]), 0, ['word']],
    ['a deletion that did not come out', outcome([['Haifa', [{ kind: 'in-text', pageIndex: 2, holds: 'undeleted' }]]]), 0, ['word']],
    ['a word in a bookmark', outcome([['Haifa', [{ kind: 'in-place', place: 'bookmark', text: 'Haifa office', placeIndex: 0 }]]]), 0, ['word']],
    ['a box not solid', outcome([], { unsolidPages: [1] }), 0, ['box']],
    ['a hidden page', outcome([], { structure: { ...structure, hiddenPages: 1 } }), 0, ['structure']],
    ['a covered page holding more than its picture', outcome([], { structure: { ...structure, notOnlyPicture: [3] } }), 0, ['structure']],
    ['a page carrying a part it never draws (PDK-178)', outcome([], { structure: { ...structure, undrawnParts: [1] } }), 0, ['structure']],
    ['a form part no page shows', outcome([], { structure: { ...structure, unshownFormParts: ['pick'] } }), 0, ['structure']],
    ['a detail that survived', outcome([]), 2, ['detail']],
    ['all of them, each once', outcome([['Haifa', [word, word]], ['Dana', [word]]], { unsolidPages: [1, 2], structure: { ...structure, hiddenPages: 1 } }), 1, ['word', 'box', 'structure', 'detail']],
  ] as const)('%s', (_label, result, survived, reasons) => {
    expect(holdReasons(result, survived)).toEqual(reasons);
  });
});

describe('cameOutWrong (PDK-186)', () => {
  it.each([
    [[], false],
    [['word'], false],
    [['box'], true],
    [['structure'], true],
    [['detail'], true],
    [['word', 'box'], true],
  ] as const)('%j is %s', (reasons, wrong) => {
    expect(cameOutWrong(reasons)).toBe(wrong);
  });
});

describe('undecided, once the places were counted (PDK-186)', () => {
  it('keeps only what nobody sees', () => {
    const bookmarked: Finding = { kind: 'in-place', place: 'bookmark', text: 'Haifa office', placeIndex: 0 };
    const unseen: Finding = { kind: 'in-text', pageIndex: 1, holds: 'unseen' };
    const undeleted: Finding = { kind: 'in-text', pageIndex: 2, holds: 'undeleted' };
    const inSight: Finding[] = [{ kind: 'visible-in-picture', pageIndex: 0 }, { kind: 'in-text', pageIndex: 3 }];
    const left = undecided(outcome([['Haifa', [bookmarked, unseen, ...inSight, undeleted]]]), []);
    expect(left.results.map(({ term: { label }, findings }) => [label, findings])).toEqual([['Haifa', [bookmarked, unseen, undeleted]]]);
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
    ['a hidden page', outcome([], { structure: { hiddenPages: 2, notOnlyPicture: [], undrawnParts: [], unshownFormParts: [] } }), 0],
    ['a part a page never draws (PDK-178)', outcome([], { structure: { hiddenPages: 0, notOnlyPicture: [], undrawnParts: [0], unshownFormParts: [] } }), 0],
    ['a form part no page shows (PDK-180)', outcome([], { structure: { hiddenPages: 0, notOnlyPicture: [], undrawnParts: [], unshownFormParts: ['XFA'] } }), 0],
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
    const result = outcome([['Haifa', [found]]], { unsolidPages: [1], structure: { hiddenPages: 1, notOnlyPicture: [], undrawnParts: [], unshownFormParts: [] } });
    expect(holdLines(result, ['Author'], t)).toEqual({
      lines: [
        unsolidNote([1], t),
        ...structureNotes({ hiddenPages: 1, notOnlyPicture: [], undrawnParts: [], unshownFormParts: [] }, t),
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

  it('lists what nobody sees before the words in plain sight', () => {
    const inSight: Finding[] = [0, 1, 2, 3].map((pageIndex) => ({ kind: 'in-text', pageIndex }));
    const { lines } = holdLines(outcome([['Bakery', inSight], ['Haifa', [{ kind: 'in-text', pageIndex: 5, holds: 'unseen' }]]]), [], t);
    expect(lines[0]).toContain('“Haifa”');
  });
});

describe('markOwners (PDK-179: Fix it copies the person\'s own mark)', () => {
  const geometry = createPageGeometry({ cropBox: { x: 0, y: 0, width: 600, height: 800 } });
  /** One line of 10-point glyphs at baseline `y`, each half an em wide. */
  const line = (chars: string, y: number): PageGlyph[] => [...chars].map((ch, i) => ({ unicode: ch, isSpace: ch === ' ', matrix: [10, 0, 0, 10, i * 5, y], width: 0.5 }));
  const page = (pageIndex: number, glyphs: PageGlyph[] | null) => ({ text: { pageIndex } as never, geometry, glyphs });
  /** A mark from viewport-pixel corners. */
  const mark = (id: string, type: string, pageIndex: number, x0: number, x1: number, y0: number, y1: number) => ({
    id, type, pageIndex, left: (x0 / 600) * 100, top: (y0 / 800) * 100, width: ((x1 - x0) / 600) * 100, height: ((y1 - y0) / 800) * 100,
  });
  // Page 0: "Dana Levi" on the line at baseline 400 (viewport y 400), "Haifa office" at baseline 300 (viewport y 500).
  const pages = [page(0, [...line('Dana Levi', 400), ...line('Haifa office', 300)]), page(1, line('Dana Levi', 400))];

  it('names the mark that covered each phrase, strokes as the box they paint', () => {
    const blur = mark('b', 'blur', 0, 0, 50, 390, 405);
    const white = mark('w', 'whiteoutStroke', 0, 0, 65, 490, 505);
    const owners = markOwners(pages, [blur, white]);
    expect(owners.get('Dana Levi')).toBe(blur);
    expect(owners.get('Haifa office')).toBe(white);
  });

  it('reads a name beside a comma as the check labels it', () => {
    const blur = mark('b', 'blur', 0, 0, 55, 390, 405);
    expect([...markOwners([page(0, line('Dana Levi,', 400))], [blur]).keys()]).toEqual(['Dana Levi']);
  });

  it('the first mark to cover a phrase owns it, as the check\'s own term does', () => {
    const first = mark('a', 'whiteout', 0, 0, 50, 390, 405);
    const second = mark('c', 'blur', 1, 0, 50, 390, 405);
    expect(markOwners(pages, [second, first]).get('Dana Levi')).toBe(first);
  });

  it('ignores Delete marks and pages whose letters were not read', () => {
    const deletion = mark('d', 'delete', 0, 0, 50, 390, 405);
    const unread = mark('u', 'blackout', 0, 0, 50, 390, 405);
    expect(markOwners(pages, [deletion]).size).toBe(0);
    expect(markOwners([page(0, null)], [unread]).size).toBe(0);
  });
});

describe('coverStyleOf (PDK-179)', () => {
  const at = { id: 'x', pageIndex: 0, left: 1, top: 1, width: 1, height: 1 };
  it.each([
    ['a blur box', { ...at, type: 'blur', strength: 0.8 }, { type: 'blur', strength: 0.8 }],
    ['a blur stroke, as a brushed blur box', { ...at, type: 'blurStroke', strength: 0.3, points: [], sizePt: 4 }, { type: 'blur', strength: 0.3, brushed: true }],
    ['a brushed blur box', { ...at, type: 'blur', strength: 0.3, roundEnds: [0.1, 0] }, { type: 'blur', strength: 0.3, brushed: true }],
    ['a blackout in its colour', { ...at, type: 'blackout', color: '#112233' }, { type: 'blackout', color: '#112233' }],
    ['a whiteout following the page', { ...at, type: 'whiteout', color: '#fafafa', colorMode: 'auto' }, { type: 'whiteout', color: '#fafafa', colorMode: 'auto' }],
    ['a whiteout stroke, as a brushed whiteout box', { ...at, type: 'whiteoutStroke', color: '#eeeeee', points: [], sizePt: 4 }, { type: 'whiteout', color: '#eeeeee', brushed: true }],
  ] as const)('copies %s', (_label, mark, style) => {
    expect(coverStyleOf(mark as never)).toEqual(style);
  });
});

describe('undecided, places not counted: what the person sees beside their own box (PDK-179, Shlomi 2026-12-21)', () => {
  const geometry = createPageGeometry({ cropBox: { x: 0, y: 0, width: 600, height: 800 } });
  const item = (str: string, x: number, y: number) => ({ str, transform: [12, 0, 0, 12, x, y], width: str.length * 6, height: 12 });
  const original = [{ text: buildPageText(0, [item('Salary: 18,000', 100, 700), item('Dana Levi', 100, 600)]), geometry }];
  // Find's box over "Salary" alone (x 100 to 136), the colon after it left in sight.
  const findBox = { pageIndex: 0, type: 'blackout' as const, left: (100 / 600) * 100, top: (84 / 800) * 100, width: (36 / 600) * 100, height: (20 / 800) * 100 };
  const seen = (label: string): CheckOutcome => ({
    ...outcome([]),
    results: [{ term: { label, source: 'covered', finder: termFinder(label) }, findings: [{ kind: 'visible-in-picture', pageIndex: 0 }] }],
    context: { original, boxes: [findBox], saved: { places: [], picturePages: [0] } } as unknown as CheckOutcome['context'],
  });

  it('a word only partly under the person\'s box is on their screen: no hold, nothing for Fix it to do', () => {
    const left = undecided(seen('Salary:'), 'all');
    expect(holdReasons(left, 0)).toEqual([]);
    expect(fixPlan(left, 0).cover).toEqual([]);
    expect(holdLines(left, []).lines).toEqual([]);
  });

  it('keeps the same word away from any box, and a repeat in a page\'s text', () => {
    const left = undecided(seen('Dana Levi'), 'all');
    expect(holdReasons(left, 0)).toEqual(['word']);
    expect(fixPlan(left, 0).cover).toHaveLength(1);
    const inText: Finding = { kind: 'in-text', pageIndex: 0 };
    expect(undecided(outcome([['Salary:', [inText]]]), 'all').results[0]!.findings).toEqual([inText]);
  });

  it('counted, leaves out words nobody sees that the person let go, and no others (PDK-186)', () => {
    const hidden: Finding = { kind: 'in-text', pageIndex: 0, holds: 'unseen' };
    const found = { ...seen('Dana Levi'), results: [{ ...seen('Dana Levi').results[0]!, findings: [hidden] }] };
    const [place] = found.results[0]!.term.finder(original[0]!.text.text);
    const id = `0:${place!.start}-${place!.end}`;
    expect(undecided(found, [], [id]).results[0]!.findings).toEqual([]);
    expect(undecided(found, [], ['0:0-3']).results[0]!.findings).toEqual([hidden]);
  });

  it('counted, still asks about a repeat in plain sight the count could not take in, until it is let go (PDK-186)', () => {
    const inText: Finding = { kind: 'in-text', pageIndex: 0 };
    const found = { ...seen('Dana Levi'), results: [{ ...seen('Dana Levi').results[0]!, findings: [inText] }] };
    const [id] = letGoIds(found);
    const kept = (uncounted: readonly string[] | 'all', skipped: readonly string[] = []) => undecided(found, uncounted, skipped).results[0]!.findings;
    expect(kept([])).toEqual([]);
    expect(kept([id!])).toEqual([inText]);
    expect(kept([id!], [id!])).toEqual([]);
    expect(kept('all')).toEqual([inText]);
    expect(kept('all', [id!])).toEqual([]);
  });

  it('a place let go is one also when the check looks for more words there than the note did', () => {
    const hidden: Finding = { kind: 'in-text', pageIndex: 0, holds: 'unseen' };
    const found = { ...seen('Dana Levi'), results: [{ ...seen('Dana Levi').results[0]!, findings: [hidden] }] };
    const { start, end } = found.results[0]!.term.finder(original[0]!.text.text)[0]!;
    expect(undecided(found, [], [`0:${start + 5}-${end}`]).results[0]!.findings).toEqual([]);
    expect(undecided(found, [], [`1:${start}-${end}`]).results[0]!.findings).toEqual([hidden]);
  });

  it('a bookmark let go is not asked about again, and another one is', () => {
    const inBookmark = (text: string): Finding => ({ kind: 'in-place', place: 'bookmark', text, placeIndex: 0 });
    const letGo = letGoIds(outcome([['Haifa', [inBookmark('Haifa office')]]]));
    const again = undecided(outcome([['Haifa', [inBookmark('Haifa office'), inBookmark('Haifa road')]]]), [], letGo);
    expect(again.results[0]!.findings).toEqual([inBookmark('Haifa road')]);
  });

  it('another word in a bookmark let go is asked about', () => {
    const inBookmark: Finding = { kind: 'in-place', place: 'bookmark', text: 'Haifa office, Dana Levi', placeIndex: 0 };
    const letGo = letGoIds(outcome([['Haifa', [inBookmark]]]));
    const again = undecided(outcome([['Haifa', [inBookmark]], ['Dana Levi', [inBookmark]]]), [], letGo);
    expect(again.results.map(({ findings }) => findings)).toEqual([[], [inBookmark]]);
  });

  it('a deletion that did not come out is asked about where the words had been left as they are, until it is let go itself', () => {
    const undeleted: Finding = { kind: 'in-text', pageIndex: 0, holds: 'undeleted' };
    const found = { ...seen('Dana Levi'), results: [{ ...seen('Dana Levi').results[0]!, findings: [undeleted] }] };
    const { start, end } = found.results[0]!.term.finder(original[0]!.text.text)[0]!;
    expect(undecided(found, [], [`0:${start}-${end}`]).results[0]!.findings).toEqual([undeleted]);
    expect(undecided(found, [], letGoIds(found)).results[0]!.findings).toEqual([]);
  });

  it('words found where the original has none in the open can be let go too', () => {
    const hidden: Finding = { kind: 'in-text', pageIndex: 3, holds: 'unseen' };
    const found = { ...seen('Dana Levi'), results: [{ ...seen('Dana Levi').results[0]!, findings: [hidden] }] };
    expect(undecided(found, []).results[0]!.findings).toEqual([hidden]);
    expect(undecided(found, [], letGoIds(found)).results[0]!.findings).toEqual([]);
  });
});

describe('deleteRepeats (PDK-179, Shlomi 2026-12-21: a Delete repeat is deleted, else pointed at)', () => {
  const deleted = (label: string) => ({ label, source: 'deleted' as const, finder: () => [] });
  const piece = (id: string, pageIndex: number, preview: string, kind: 'text' | 'mark' | 'image' = 'text') => ({
    id, pageIndex, kind, preview, rect: { left: 0, top: 0, width: 1, height: 1 }, start: 0, end: 1,
  });
  const cover = (label: string, pageIndex: number, source: 'deleted' | 'covered' = 'deleted') => ({ term: source === 'deleted' ? deleted(label) : term(label), pageIndex });

  it('deletes a repeat the file stores as its own piece, spacing and case aside', () => {
    const own = piece('p2', 1, '  dana   LEVI ');
    const result = deleteRepeats([cover('Dana Levi', 1)], [own, piece('other', 1, 'Terms')], new Set());
    expect(result.pieces).toEqual([own]);
    expect(result.pointAt).toEqual([]);
  });

  it('deletes a repeat whatever stands beside the name, which the label leaves out', () => {
    const own = [piece('p2', 1, 'Nomvar,'), piece('p3', 1, '(nomvar)')];
    const result = deleteRepeats([cover('Nomvar', 1)], [...own, piece('longer', 1, 'Dear Nomvar,')], new Set());
    expect(result.pieces).toEqual(own);
    expect(result.pointAt).toEqual([]);
  });

  it('points at a repeat inside a longer line, and at one whose piece is already marked', () => {
    const longer = piece('p3', 2, 'Signed by Dana Levi');
    const marked = piece('p4', 3, 'Dana Levi');
    const result = deleteRepeats([cover('Dana Levi', 2), cover('Dana Levi', 3)], [longer, marked], new Set(['p4']));
    expect(result.pieces).toEqual([]);
    expect(result.pointAt).toEqual([{ label: 'Dana Levi', pageIndex: 2 }, { label: 'Dana Levi', pageIndex: 3 }]);
  });

  it('leaves covered words to the boxes, and never offers an image', () => {
    const result = deleteRepeats([cover('Dana Levi', 1, 'covered'), cover('Logo', 1)], [piece('img', 1, 'Logo', 'image')], new Set());
    expect(result.pieces).toEqual([]);
    expect(result.pointAt).toEqual([{ label: 'Logo', pageIndex: 1 }]);
    expect(result.boxed.map(({ term: t, pageIndex }) => [t.label, t.source, pageIndex])).toEqual([['Dana Levi', 'covered', 1]]);
  });
});

describe('pointAtLines (PDK-179)', () => {
  it('names each word Fix it leaves once, with its pages in order', () => {
    expect(pointAtLines([{ label: 'Dana Levi', pageIndex: 4 }, { label: 'Dana Levi', pageIndex: 2 }, { label: 'Haifa', pageIndex: 0 }])).toEqual([
      '“Dana Levi” on pages 3 and 5 is part of a longer line, so Fix it leaves it. Delete or cover it there yourself.',
      '“Haifa” on page 1 is part of a longer line, so Fix it leaves it. Delete or cover it there yourself.',
    ]);
  });
});
