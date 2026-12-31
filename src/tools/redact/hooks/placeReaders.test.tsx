import { act } from 'preact/test-utils';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getPdfjs } from '#lib/pdf/loadPdfjs.js';
import { PDFJS_WASM_URL } from '#lib/pdf/pdfjsWasm.js';
import '../../../test/support/realPdfjs.ts';
import { boxAroundLine, buildPdf } from '../../../test/support/redactCheckPdfs.test-helper.ts';
import type { CheckOutcome } from '../lib/check/runCheck.ts';
import { termFinder } from '../lib/find/finders.ts';
import type { PlacesAction } from '../lib/placesNote.ts';
import { planFix } from '../lib/planFix.ts';
import { isCover, type RedactElement } from '../lib/redactElements.ts';
import { mountRedactEditor, type MountedRedactEditor } from './redactEditor.test-helper.tsx';
import { setQuietForTests } from './useQuiet.ts';

beforeEach(() => setQuietForTests(0));
afterEach(() => setQuietForTests());

/**
 * PDK-233: every way to deal with a place, against everyone who says whether it is dealt with: the note under the box,
 * the count on Download, Find, and Fix it. The name is once on each of three pages; the first is covered or deleted, and
 * each row does something about the second. A new kind of cover is a new row.
 */
const bytes = await buildPdf([{ lines: ['Dana Example'] }, { lines: ['Dana Example'] }, { lines: ['', 'Dana Example'] }]);
const task = (await getPdfjs()).getDocument({ data: bytes.slice(), wasmUrl: PDFJS_WASM_URL });
const pdfDocument = await task.promise;
afterAll(() => task.destroy());

// jsdom lays nothing out, so there is nothing for Find's current match to scroll to.
Element.prototype.scrollIntoView ??= () => {};

const WHOLE = boxAroundLine(0, 40);
/** From just above the capitals to just under the line: the words are hidden, their line's full height is not. */
const TIGHT = { ...WHOLE, top: 17, height: 9.5 };
/** The end of "Example" sticks out. */
const MOST = boxAroundLine(0, 30);
/** "Example" and not "Dana": more than half of the line, and the name can still be read. */
const LAST_WORD = { ...boxAroundLine(0, 21), left: 18 };
const SECOND = '1:0-12';
const THIRD = '2:0-12';

describe('PDK-233: one answer about a place, whoever is asked', () => {
  let m: MountedRedactEditor;
  afterEach(() => m.unmount());

  const boxes = () => m.state().edits.elements;
  const editing = () => m.editor().editing;
  const settle = (check: () => void) => vi.waitFor(async () => { await act(async () => {}); check(); });
  const read = () => settle(() => expect(m.editor().findKit.find.pages).not.toBeNull());
  const note = () => document.querySelector('[data-redact-places]');
  const press = (action: PlacesAction) => act(() => { note()!.querySelector<HTMLElement>(`[data-places-action="${action}"]`)!.click(); });
  const draw = (pageIndex: number, over = WHOLE, type: 'blackout' | 'blur' | 'whiteout' = 'blackout') => act(() => editing().commitDrawn(pageIndex, type, over));

  const mount = async (elements?: RedactElement[], first: () => void | Promise<void> = () => draw(0)) => {
    m = mountRedactEditor({ numPages: 3, pdfDocument, fileBytes: bytes.buffer as ArrayBuffer, render: true, elements });
    if (!elements) await first();
    await read();
  };

  /** What each of them says is still to do, by place. The own place is nobody's question. */
  const noteSays = () => {
    const first = boxes()[0]!.id;
    m.dispatch({ type: 'SELECTION_CLEARED' });
    m.dispatch({ type: 'PLACES_CLOSED' });
    m.dispatch({ type: 'PLACES_OFFERED', markId: first });
    const waiting: string[] = [];
    const words = () => note()?.querySelector('[data-places-text]')?.textContent ?? '';
    const text = words();
    if (text === 'Also on pages 2 and 3') waiting.push(SECOND, THIRD);
    if (text === 'Also on page 2') waiting.push(SECOND);
    if (text === 'Also on page 3') waiting.push(THIRD);
    return waiting;
  };
  const downloadSays = () => [...(m.editor().placesLeft.left?.ids ?? [])];
  const find = () => m.editor().findKit.find;
  const openFind = async () => {
    act(() => { find().setOpen(true); });
    act(() => { find().setTerm('Dana Example'); });
    await settle(() => expect(find().summary.total).toBe(3));
  };
  const findSays = async () => {
    await openFind();
    return find().openMatches.map(({ id }) => id);
  };

  /** What Fix it covers, for a check that found the name on every page of the copy. */
  const fixSays = () => {
    const { edits: { elements }, skippedPlaces } = m.state();
    const { pages, measure } = find();
    return planFix({
      outcome: {
        results: [{ term: { label: 'Dana Example', source: 'covered', finder: termFinder('Dana Example') }, findings: [0, 1, 2].map((pageIndex) => ({ kind: 'in-text', pageIndex })) }],
        unsolidPages: [], structure: { hiddenPages: 0, notOnlyPicture: [], undrawnParts: [], unshownFormParts: [] }, traces: {},
        context: { original: pages, boxes: elements.filter(isCover), saved: { places: [], picturePages: [] }, measure },
      } as unknown as CheckOutcome,
      detailsSurvived: 0, elements, skipped: skippedPlaces, file: [], deletedIds: new Set<string>(),
    }).matches.map(({ id }) => id);
  };

  const remove = async (page: number) => {
    act(() => m.editor().arming.setTool('delete'));
    await settle(() => expect(editing().deleteTool.deletableObjects.filter(({ preview }) => preview)).toHaveLength(3));
    act(() => editing().deleteTool.markObject(editing().deleteTool.deletableObjects.find(({ pageIndex }) => pageIndex === page)!));
  };
  const stroke = (over: typeof WHOLE, look: { type: 'blurStroke'; strength: number } | { type: 'whiteoutStroke'; color: string } = { type: 'blurStroke', strength: 0.3 }) => act(() => editing().addStroke({
    id: 'painted', pageIndex: 1, sizePt: 20, points: [[over.left, over.top], [over.left + over.width, over.top]], ...look, ...over,
  }));
  /** Goes to the second place in the note. */
  const atSecond = () => { m.dispatch({ type: 'PLACES_OFFERED', markId: boxes()[0]!.id }); press('show'); };

  // `find`: what Find still offers, where it differs from the rest on purpose: it lists what can still be read. So does
  // `fix`, but for a place that was skipped: it only does what the check of the copy found readable.
  it.each<{ made: string; how: () => void | Promise<void>; left: string[]; find?: string[]; fix?: string[] }>([
    { made: 'nothing', how: () => {}, left: [SECOND, THIRD] },
    { made: 'a box over all of it', how: () => draw(1), left: [THIRD] },
    { made: 'a box just as tall as the letters', how: () => draw(1, TIGHT), left: [THIRD] },
    { made: 'a Blur box', how: () => draw(1, WHOLE, 'blur'), left: [THIRD] },
    { made: 'a Whiteout box', how: () => draw(1, WHOLE, 'whiteout'), left: [THIRD] },
    { made: 'a Blur brush stroke', how: () => stroke(WHOLE), left: [THIRD] },
    { made: 'a Whiteout brush stroke', how: () => stroke(WHOLE, { type: 'whiteoutStroke', color: '#ffffff' }), left: [THIRD] },
    { made: 'a copy from the note', how: () => { atSecond(); press('cover'); }, left: [THIRD] },
    { made: 'Find', how: async () => { await openFind(); act(() => m.editor().findKit.redactMatches(find().openMatches.filter(({ id }) => id === SECOND))); act(() => find().setOpen(false)); }, left: [THIRD] },
    { made: 'a box over most of it', how: () => draw(1, MOST), left: [THIRD], find: [SECOND, THIRD] },
    { made: 'a box over its last word', how: () => draw(1, LAST_WORD), left: [SECOND, THIRD] },
    { made: 'a box made smaller by hand', how: () => { draw(1); act(() => editing().updateElement(boxes().at(-1)!.id, { width: 20 })); }, left: [THIRD], find: [SECOND, THIRD] },
    { made: 'a deletion', how: () => remove(1), left: [THIRD], find: [SECOND, THIRD] },
    { made: 'Skip', how: () => { atSecond(); press('skip'); }, left: [THIRD], find: [SECOND, THIRD], fix: [THIRD] },
  ])('$made on the second page', async ({ how, left, find: offered = left, fix = offered }) => {
    await mount();
    await how();
    expect({ download: downloadSays(), note: noteSays(), fix: fixSays(), find: await findSays() }).toEqual({ download: left, note: left, fix, find: offered });
  });

  it.each<{ made: string; how: () => void | Promise<void>; left: string[] }>([
    { made: 'nothing', how: () => {}, left: [SECOND, THIRD] },
    { made: 'another deletion', how: () => remove(1), left: [THIRD] },
    { made: 'a box over all of it', how: () => draw(1), left: [THIRD] },
    { made: 'a box over most of it', how: () => draw(1, MOST), left: [THIRD] },
    { made: 'a box over its last word', how: () => draw(1, LAST_WORD), left: [SECOND, THIRD] },
  ])('$made on the second page, when the first was deleted', async ({ how, left }) => {
    await mount(undefined, () => remove(0));
    await how();
    expect({ download: downloadSays(), note: noteSays() }).toEqual({ download: left, note: left });
  });

  it('boxes that came back with the file', async () => {
    const back = (id: string, pageIndex: number) => ({ id, type: 'blackout', color: '#000000', pageIndex, ...WHOLE }) as RedactElement;
    await mount([back('a', 0), back('b', 1)]);
    expect({ download: downloadSays(), note: noteSays(), find: await findSays() }).toEqual({ download: [THIRD], note: [THIRD], find: [THIRD] });
  });

  it('a place that was skipped stays skipped when the same words are covered somewhere else', async () => {
    await mount();
    atSecond();
    press('skip');
    draw(2, boxAroundLine(1, 40));
    expect(downloadSays()).toEqual([]);
    await settle(() => expect(note()?.querySelector('[data-places-text]')?.textContent).toBe('2 of 3 covered'));
  });
});
