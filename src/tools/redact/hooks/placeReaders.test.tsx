import { act } from 'preact/test-utils';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { getPdfjs } from '#lib/pdf/loadPdfjs.js';
import { PDFJS_WASM_URL } from '#lib/pdf/pdfjsWasm.js';
import '../../../test/support/realPdfjs.ts';
import { boxAroundLine, buildPdf } from '../../../test/support/redactCheckPdfs.test-helper.ts';
import type { PlacesAction } from '../lib/placesNote.ts';
import type { RedactElement } from '../lib/redactElements.ts';
import { mountRedactEditor, type MountedRedactEditor } from './redactEditor.test-helper.tsx';

/**
 * PDK-233: every way to deal with a place, against everyone who says whether it is dealt with: the note under the box,
 * the count on Download, and Find. The name is once on each of three pages; the first is covered, and each row does
 * something about the second. A new kind of cover is a new row.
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
  const draw = (pageIndex: number, over = WHOLE) => act(() => editing().commitDrawn(pageIndex, 'blackout', over));

  const mount = async (elements?: RedactElement[]) => {
    m = mountRedactEditor({ numPages: 3, pdfDocument, fileBytes: bytes.buffer as ArrayBuffer, render: true, elements });
    if (!elements) draw(0);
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

  const deleteSecond = async () => {
    act(() => m.editor().arming.setTool('delete'));
    await settle(() => expect(editing().deleteTool.deletableObjects.filter(({ preview }) => preview)).toHaveLength(3));
    act(() => editing().deleteTool.markObject(editing().deleteTool.deletableObjects.find(({ pageIndex }) => pageIndex === 1)!));
  };
  const stroke = (over: typeof WHOLE) => act(() => editing().addStroke({
    id: 'painted', type: 'blurStroke', pageIndex: 1, strength: 0.3, sizePt: 20, points: [[over.left, over.top], [over.left + over.width, over.top]], ...over,
  }));
  /** Goes to the second place in the note. */
  const atSecond = () => { m.dispatch({ type: 'PLACES_OFFERED', markId: boxes()[0]!.id }); press('show'); };

  // `find`: what Find still offers, where it differs from the rest on purpose: it lists what can still be read.
  it.each<{ made: string; how: () => void | Promise<void>; left: string[]; find?: string[] }>([
    { made: 'nothing', how: () => {}, left: [SECOND, THIRD] },
    { made: 'a box over all of it', how: () => draw(1), left: [THIRD] },
    { made: 'a box just as tall as the letters', how: () => draw(1, TIGHT), left: [THIRD] },
    { made: 'a brush stroke', how: () => stroke(WHOLE), left: [THIRD] },
    { made: 'a copy from the note', how: () => { atSecond(); press('cover'); }, left: [THIRD] },
    { made: 'Find', how: async () => { await openFind(); act(() => m.editor().findKit.redactMatches(find().openMatches.filter(({ id }) => id === SECOND))); act(() => find().setOpen(false)); }, left: [THIRD] },
    { made: 'a box over most of it', how: () => draw(1, MOST), left: [THIRD], find: [SECOND, THIRD] },
    { made: 'a box made smaller by hand', how: () => { draw(1); act(() => editing().updateElement(boxes().at(-1)!.id, { width: 20 })); }, left: [THIRD], find: [SECOND, THIRD] },
    { made: 'a deletion', how: deleteSecond, left: [THIRD], find: [SECOND, THIRD] },
    { made: 'Skip', how: () => { atSecond(); press('skip'); }, left: [THIRD], find: [SECOND, THIRD] },
  ])('$made on the second page', async ({ how, left, find: offered = left }) => {
    await mount();
    await how();
    expect({ download: downloadSays(), note: noteSays(), find: await findSays() }).toEqual({ download: left, note: left, find: offered });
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
