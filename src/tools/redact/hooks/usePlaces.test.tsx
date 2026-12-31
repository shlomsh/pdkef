import { act } from 'preact/test-utils';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getPdfjs } from '#lib/pdf/loadPdfjs.js';
import { PDFJS_WASM_URL } from '#lib/pdf/pdfjsWasm.js';
import '../../../test/support/realPdfjs.ts';
import { setScreen } from '../../../test/support/screen.ts';
import { boxAroundLine, buildPdf, type PageSpec } from '../../../test/support/redactCheckPdfs.test-helper.ts';
import type { PlacesAction } from '../lib/placesNote.ts';
import type { RedactElement } from '../lib/redactElements.ts';
import { groupMembers } from '../lib/repeatGroup.ts';
import { mountRedactEditor, type MountedRedactEditor } from './redactEditor.test-helper.tsx';
import { setQuietForTests } from './useQuiet.ts';

beforeEach(() => setQuietForTests(0));
afterEach(() => setQuietForTests());

const pdfjs = await getPdfjs();
const open = async (pages: PageSpec[]) => {
  const bytes = await buildPdf(pages);
  const task = pdfjs.getDocument({ data: bytes.slice(), wasmUrl: PDFJS_WASM_URL });
  return { document: await task.promise, task, bytes: bytes.buffer as ArrayBuffer };
};
// One name on every page, in a different spot each; the letterhead is in the same one.
const HEAD = 'Sampletown Family Clinic';
const letter = await open([
  { lines: [HEAD, 'Patient: Dana Example'] },
  { lines: [HEAD, 'Seen on Monday', 'Dana Example came in'] },
  { lines: [HEAD, 'For Dana Example only'] },
]);
const plain = await open([{ lines: ['Dana Example'] }, { lines: ['Nothing here'] }]);
const twice = await open([{ lines: ['Dana Example', 'Room 4', 'Dana Example'] }, { lines: ['For Dana Example only'] }]);
const tinted = await open([{ lines: ['Dana Example'], paper: [1, 1, 0] }, { lines: ['', 'Dana Example'] }]);
// The name on white paper, and again on a tinted panel of the same page.
const panel = await open([{ lines: ['Dana Example', 'Room 4', 'Dana Example'], panels: [{ left: 0, top: 55, width: 100, height: 40, color: [1, 0.8, 0.6] }] }]);
// Each line is a piece of its own in the file, which is what Delete takes out.
const pieces = await open([{ lines: ['Dana Example', 'Room 4'] }, { lines: ['Nothing here', 'Dana Example'] }, { lines: ['Seen by Dana Example'] }]);
// The name once on each of two pages.
const plainPair = await open([{ lines: ['Dana Example'] }, { lines: ['Dana Example'] }]);
const cells = await open([{ lines: ['Dana Example'] }, { lines: ['Dana Example'] }, { lines: ['', 'Dana Example'] }]);
const LOGO = { left: 4, top: 4, width: 20, height: 20, which: 0 };
const logos = await open([{ lines: ['', 'First'], pictures: [LOGO] }, { lines: ['', 'Second'], pictures: [{ ...LOGO, top: 60 }] }, { lines: ['', 'Third'], pictures: [LOGO, { ...LOGO, left: 60, which: 1 }] }]);
// A scan-like picture fills the second page, under the logo and the words.
const FULL = { left: 0, top: 0, width: 100, height: 100, which: 1 };
const backed = await open([{ lines: ['', 'Dana Example'], pictures: [LOGO] }, { lines: ['', 'Dana Example'], pictures: [FULL, LOGO] }, { lines: ['', 'Dana Example'], pictures: [LOGO] }]);
// Words that are nowhere else, on a logo that is.
const captioned = await open([{ lines: ['Hall'], pictures: [LOGO] }, { pictures: [LOGO] }]);
const letterhead = await open([1, 2, 3].map(() => ({ pictures: [LOGO] })));
afterAll(() => Promise.all([logos, backed, captioned, letterhead, letter, plain, twice, tinted, panel, pieces, cells, plainPair].map(({ task }) => task.destroy())));

describe('PDK-227: the note about the same words elsewhere', () => {
  let m: MountedRedactEditor;
  afterEach(() => m.unmount());

  const mount = (file = letter, elements?: RedactElement[]) => { m = mountRedactEditor({ numPages: file.document.numPages, pdfDocument: file.document, fileBytes: file.bytes, render: true, elements }); };
  const note = () => document.querySelector<HTMLElement>('[data-redact-places]');
  const says = () => note()?.textContent ?? null;
  const words = () => note()?.querySelector('[data-places-text]')?.textContent ?? null;
  const actions = () => [...note()!.querySelectorAll<HTMLElement>('[data-places-action]')].map((button) => button.dataset.placesAction);
  const press = (action: PlacesAction) => act(() => { note()!.querySelector<HTMLElement>(`[data-places-action="${action}"]`)!.click(); });
  const boxes = () => m.state().edits.elements;
  const markedOn = () => [...m.root.querySelectorAll('[data-redact-place-mark]')].map((mark) => (
    [...m.root.querySelectorAll('[data-page-wrapper]')].indexOf(mark.closest('[data-page-wrapper]')!)
  ));

  const draw = (type: 'blackout' | 'blur' | 'whiteout' = 'blackout', row = 1) => {
    act(() => m.editor().editing.commitDrawn(0, type, boxAroundLine(row, 62)));
  };
  const read = () => vi.waitFor(async () => { await act(async () => {}); expect(m.editor().findKit.find.pages).not.toBeNull(); });
  /** The pages are read after the first box is drawn. */
  const drawAndRead = async (type?: 'blackout' | 'blur' | 'whiteout', row?: number) => {
    draw(type, row);
    await read();
  };

  describe('under a brush stroke', () => {
    let painted = 0;
    const paint = (over: { left: number; top: number; width: number; height: number }) => {
      painted += 1;
      act(() => m.editor().editing.addStroke({ id: `painted-${painted}`, type: 'blurStroke', pageIndex: 0, strength: 0.3, sizePt: 20, points: [[over.left, over.top], [over.left + over.width, over.top]], ...over }));
    };
    const CLEAR = { left: 5, top: 80, width: 20, height: 5 };

    it('says where else the painted words are, and blurs them there', async () => {
      mount();
      paint(boxAroundLine(1, 62));
      await read();
      expect(words()).toBe('Also on pages 2 and 3');
      expect(actions()).toEqual(['show', 'coverAll']);
      press('coverAll');
      expect(boxes().map(({ type, pageIndex }) => [type, pageIndex])).toEqual([['blurStroke', 0], ['blur', 1], ['blur', 2]]);
      // The name starts the line on page 2, with words after it; on page 3 it has words on both sides.
      const ends = boxes().map((el) => ((el.type === 'blur' && el.roundEnds) || null));
      expect(ends[0]).toBeNull();
      const [[start, next], [before, after]] = [ends[1]!, ends[2]!];
      expect(start).toBeGreaterThan(next * 2);
      for (const end of [next, before, after]) expect(end).toBeGreaterThan(0);
    });

    it('a box that was drawn has square copies', async () => {
      mount();
      await drawAndRead('blur');
      press('coverAll');
      expect(boxes()).toHaveLength(3);
      expect(boxes().some((el) => 'roundEnds' in el)).toBe(false);
    });

    it('stays as it is while the brush touches up a spot with nothing to say about, and goes to new words', async () => {
      mount();
      paint(boxAroundLine(1, 62));
      await read();
      press('show');
      expect(words()).toBe('2 of 3');
      paint(CLEAR);
      expect(words()).toBe('2 of 3');
      paint(boxAroundLine(0, 62));
      expect(words()).toBe('On every page, in the same spot');
    });

    it('says nothing about a stroke over nothing', async () => {
      mount();
      paint(CLEAR);
      await read();
      expect(note()).toBeNull();
    });
  });

  it('counts a new box once at once, waits for a quiet moment while it is being fitted, and counts an answer in the note at once', async () => {
    const left = () => m.editor().placesLeft.left?.count;
    mount();
    await drawAndRead();
    m.dispatch({ type: 'ESCAPED' });
    expect(left()).toBe(2);
    setQuietForTests(200);
    act(() => { m.editor().editing.commitDrawn(1, 'blackout', { left: 0, top: 0, width: 100, height: 100 }); });
    expect(left()).toBe(1);
    const { id } = boxes()[1]!;
    act(() => m.editor().editing.updateElement(id, { left: 90, top: 90, width: 5, height: 5 }));
    expect(left()).toBe(1);
    act(() => m.editor().editing.undoLast());
    act(() => m.editor().editing.redoLast());
    expect(left()).toBe(1);
    await vi.waitFor(async () => { await act(async () => {}); expect(left()).toBe(2); });
    act(() => m.editor().editing.undoLast());
    await vi.waitFor(async () => { await act(async () => {}); expect(left()).toBe(1); });

    act(() => m.editor().placesLeft.left!.show());
    setQuietForTests(60_000);
    press('cover');
    expect(m.editor().placesLeft.left).toBeNull();
  });

  it('acts on nothing while the box was only just moved: the first press shows what is under it now', async () => {
    mount();
    await drawAndRead();
    expect(words()).toBe('Also on pages 2 and 3');
    setQuietForTests(60_000);
    const [box] = boxes();
    act(() => m.editor().editing.updateElement(box!.id, boxAroundLine(0, 62)));
    press('coverAll');
    expect(boxes()).toHaveLength(1);
    expect(words()).toBe('On every page, in the same spot');
  });

  it('counts the marks as they are for a press that decides on them, before the quiet second is over', async () => {
    mount();
    await drawAndRead();
    m.dispatch({ type: 'ESCAPED' });
    setQuietForTests(60_000);
    act(() => m.editor().editing.undoLast());
    expect(m.editor().placesLeft.left?.count).toBe(2);
    expect(boxes()).toEqual([]);
    expect(m.editor().placesLeft.leftNow()).toBeNull();
  });

  describe('what is left, over everything covered (PDK-186)', () => {
    const left = () => m.editor().placesLeft.left;

    it('counts down as places are covered or skipped, and is gone when all are decided on', async () => {
      mount();
      expect(left()).toBeNull();
      await drawAndRead();
      expect(left()?.count).toBe(2);
      press('show');
      expect(left()?.count).toBe(2);
      press('cover');
      expect(left()?.count).toBe(1);
      press('skip');
      expect(left()).toBeNull();
    });

    it('takes a brush stroke that came back with the file like a box: Show me opens the note, and Cover it blurs there', async () => {
      const over = boxAroundLine(1, 62);
      const stroke = { id: 'stroke', type: 'blurStroke', pageIndex: 0, points: [[0, 0], [1, 1]], sizePt: 20, ...over } as unknown as RedactElement;
      mount(letter, [stroke]);
      await read();
      expect(left()?.count).toBe(2);
      expect(note()).toBeNull();
      act(() => left()!.show());
      expect(words()).toBe('2 of 3');
      expect(markedOn()).toEqual([1]);
      press('cover');
      expect(boxes().map(({ type, pageIndex }) => [type, pageIndex])).toEqual([['blurStroke', 0], ['blur', 1]]);
      expect(left()?.count).toBe(1);
    });

    it('is still there when the note was closed or left behind, and leads back to the next place', async () => {
      mount();
      await drawAndRead();
      m.dispatch({ type: 'ESCAPED' });
      expect(note()).toBeNull();
      expect(left()?.count).toBe(2);
      act(() => left()!.show());
      expect(words()).toBe('2 of 3');
      expect(markedOn()).toEqual([1]);
    });

    const uncounted = () => m.editor().placesLeft.uncounted;
    const keepCopy = () => {
      m.dispatch({ type: 'EXPORT_MADE', copy: { blob: new Blob(['copy']), name: 'redacted_doc.pdf' } });
      m.dispatch({ type: 'EXPORT_DELIVERED', announcement: '' });
    };

    it('has counted nothing when the words were not read before the copy was asked for', async () => {
      mount();
      draw();
      m.dispatch({ type: 'EXPORT_STARTED', announcement: '' });
      await read();
      expect(uncounted()).toBe('all');
      // Still so while the copy is kept; the next edit starts over.
      keepCopy();
      expect(uncounted()).toBe('all');
      expect(left()?.count).toBe(2);
      m.dispatch({ type: 'EXPORT_OUTDATED', announcement: '' });
      expect(uncounted()).toEqual([]);
    });

    it('has counted when the words were read before the copy was asked for, all through the save', async () => {
      mount();
      await drawAndRead();
      expect(uncounted()).toEqual([]);
      m.dispatch({ type: 'EXPORT_STARTED', announcement: '' });
      expect(uncounted()).toEqual([]);
      keepCopy();
      expect(uncounted()).toEqual([]);
    });

    it('is there again when the file comes back with its boxes, before anything is touched', async () => {
      mount();
      draw();
      const kept = boxes();
      m.unmount();
      mount(letter, kept);
      await read();
      expect(left()?.count).toBe(2);
      expect(note()).toBeNull();
    });

    it('comes back when the box that answered a place is taken away', async () => {
      mount();
      await drawAndRead();
      press('coverAll');
      expect(left()).toBeNull();
      act(() => m.editor().editing.undoLast());
      expect(left()?.count).toBe(2);
    });
  });

  it('says where else the name is, though the box took in the label before it', async () => {
    mount();
    await drawAndRead();
    expect(words()).toBe('Also on pages 2 and 3');
    expect(actions()).toEqual(['show', 'coverAll']);
    // Said by an effect, which a render outside `act` (the text arriving) leaves for after the paint.
    await vi.waitFor(async () => { await act(async () => {}); expect(m.announcement()).toBe('Also on pages 2 and 3.'); });
  });

  it('is said again for the next box over the same words', async () => {
    mount();
    await drawAndRead();
    draw();
    expect(m.announcement()).toBe('Also on pages 2 and 3.');
  });

  it('says nothing when the words are nowhere else, and never that they are not', async () => {
    mount(plain);
    await drawAndRead('blackout', 0);
    expect(note()).toBeNull();
  });

  it('goes through them one by one: shows, covers there, moves on, and leads back', async () => {
    mount();
    await drawAndRead();

    press('show');
    expect(words()).toBe('2 of 3');
    expect(markedOn()).toEqual([1]);
    expect(boxes()).toHaveLength(1);

    // One press covers the place and goes on to the next.
    press('cover');
    expect(boxes().map(({ pageIndex }) => pageIndex)).toEqual([0, 1]);
    expect(words()).toBe('3 of 3');
    expect(markedOn()).toEqual([2]);
    expect(m.state().selection.selectedBoxId).toBeNull();
    press('cover');
    expect(words()).toBe('All 3 covered');
    expect(markedOn()).toEqual([]);
    expect(m.state().selection.selectedBoxId).toBeNull();
    expect(actions()).toEqual(['back', 'peek', 'undo']);
    // Clicked, to nudge it, there is nothing there that makes more boxes.
    m.dispatch({ type: 'BOX_SELECTED', id: boxes()[2]!.id });
    expect(m.root.querySelector('[data-editor-repeat-every-page]')).toBeNull();

    press('back');
    expect(words()).toBe('1 of 3, covered');
    expect(actions()).toEqual(['next', 'peek']);
    press('next');
    expect(words()).toBe('2 of 3, covered');
  });

  it.each([
    ['blur', { type: 'blur' }],
    ['whiteout', { type: 'whiteout', colorMode: 'auto' }],
    ['blackout', { type: 'blackout', color: '#000000' }],
  ] as const)('the new covers look like the first: %s', async (type, look) => {
    mount();
    await drawAndRead(type);
    press('coverAll');
    expect(boxes()).toHaveLength(3);
    for (const box of boxes().slice(1)) expect(box).toMatchObject(look);
  });

  it('a Whiteout that follows its page leaves the first page\'s colour there, and a picked one is copied', async () => {
    mount(tinted);
    await drawAndRead('whiteout', 0);
    await vi.waitFor(() => expect(boxes()[0]).toMatchObject({ color: '#ffff00', colorMode: 'auto' }));
    press('coverAll');
    expect(boxes()).toHaveLength(2);
    expect(boxes()[1]).not.toMatchObject({ color: '#ffff00' });

    press('undo');
    act(() => m.editor().editing.pickColor(boxes()[0]!.id, '#abcdef'));
    press('next');
    press('cover');
    expect(boxes()[1]).toMatchObject({ color: '#abcdef' });
  });

  it.each([['one', 'show', 'cover'], ['all', 'coverAll', null]] as const)('a Whiteout takes the colour behind each place, a tinted panel\'s too: %s', async (_how, first, second) => {
    mount(panel);
    await drawAndRead('whiteout', 0);
    press(first);
    if (second) press(second);
    expect(boxes()).toHaveLength(2);
    await vi.waitFor(async () => { await act(async () => {}); expect(boxes().map((box) => 'color' in box && box.color)).toEqual(['#ffffff', '#ffcc99']); });
    for (const box of boxes()) expect(box).toMatchObject({ type: 'whiteout', colorMode: 'auto' });
  });

  it('the second click of a double one does not land on the button that took the first one\'s place', async () => {
    mount();
    await drawAndRead();
    press('show');
    act(() => { note()!.querySelector('[data-places-action="coverAll"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 })); });
    expect(boxes()).toHaveLength(1);
    expect(words()).toBe('2 of 3');
  });

  it('a quick second press on the same button counts', async () => {
    mount();
    await drawAndRead();
    press('show');
    press('skip');
    act(() => { note()!.querySelector('[data-places-action="skip"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 })); });
    expect(m.state().skippedPlaces).toHaveLength(2);
  });

  it('a double click covers one place, and a press a moment later the next', async () => {
    mount();
    await drawAndRead();
    press('show');
    const click = (detail: number, timeStamp: number) => act(() => {
      const event = new MouseEvent('click', { bubbles: true, detail });
      Object.defineProperty(event, 'timeStamp', { value: timeStamp });
      note()!.querySelector('[data-places-action="cover"]')!.dispatchEvent(event);
    });
    click(1, 1000);
    click(2, 1150);
    expect(boxes()).toHaveLength(2);
    expect(words()).toBe('3 of 3');
    click(3, 1450);
    expect(words()).toBe('All 3 covered');
  });

  it('Enter held down does not run on through the buttons', async () => {
    mount();
    await drawAndRead();
    const held = new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true, cancelable: true });
    act(() => { note()!.querySelector('[data-places-action="show"]')!.dispatchEvent(held); });
    expect(held.defaultPrevented).toBe(true);
  });

  it('Cover both is one step, and its Undo is in the note, not in the toolbar as well', async () => {
    mount();
    await drawAndRead();
    press('coverAll');
    expect(words()).toBe('All 3 covered');
    expect(m.state().edits.undoAction).toBeNull();
    press('undo');
    expect(boxes()).toHaveLength(1);
    expect(words()).toBe('1 of 3, covered');
  });

  it('does not say all are covered while the end of the first name sticks out of its box, and covers it on the way', async () => {
    mount();
    // From "Patient:" to the middle of "Example".
    act(() => { m.editor().editing.commitDrawn(0, 'blackout', boxAroundLine(1, 47)); });
    await vi.waitFor(async () => { await act(async () => {}); expect(m.editor().findKit.find.pages).not.toBeNull(); });
    press('coverAll');
    expect(words()).toBe('2 of 3 covered');
    expect(markedOn()).toEqual([0]);
    press('cover');
    expect(words()).toBe('All 3 covered');
    expect(boxes()).toHaveLength(4);
  });

  it('stays at the same stop when its box is moved to the same words lower down: the page does not travel after a drag', async () => {
    mount(twice);
    await drawAndRead('blackout', 0);
    const { stop } = m.editor().places!;
    act(() => m.editor().editing.updateElement(boxes()[0]!.id, { top: boxAroundLine(2, 62).top }));
    expect(words()).toBe('Also in 2 other places');
    expect(m.editor().places!.stop).toBe(stop);
  });

  it('a skipped place is left as it is, and counted', async () => {
    mount();
    await drawAndRead();
    press('show');
    press('skip');
    expect(words()).toBe('3 of 3');
    press('cover');
    expect(words()).toBe('2 of 3 covered');
    expect(boxes()).toHaveLength(2);
  });

  it('words in the same spot on every page take the linked repeat', async () => {
    mount();
    await drawAndRead('blackout', 0);
    expect(words()).toBe('On every page, in the same spot');
    press('repeat');
    expect(boxes()).toHaveLength(3);
    expect(groupMembers(boxes(), boxes()[0]!.id)).toHaveLength(3);
    expect(words()).toBe('All 3 covered');
  });

  it('Peek in the note is the toolbar\'s own: switched on and off, it shows what is under every box', async () => {
    mount();
    await drawAndRead();
    press('coverAll');
    const peek = note()!.querySelector('[data-places-action="peek"]')!;
    act(() => { peek.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); });
    expect(m.root.querySelectorAll('[data-redact-box-id][data-peeking]')).toHaveLength(3);
    act(() => { peek.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); });
    expect(m.root.querySelectorAll('[data-redact-box-id][data-peeking]')).toHaveLength(3);
    act(() => { peek.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); });
    act(() => { peek.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); });
    expect(m.root.querySelectorAll('[data-redact-box-id][data-peeking]')).toHaveLength(0);
  });

  it.each([
    ['Escape', () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))],
    ['its own close button', () => note()!.querySelector<HTMLElement>('[data-places-close]')!.click()],
    ['picking a tool', () => m.editor().arming.setTool('blur')],
    ['opening Find', () => m.editor().findKit.find.setOpen(true)],
    ['undoing the box', () => m.editor().editing.undoLast()],
  ])('is gone with %s', async (_what, next) => {
    mount();
    await drawAndRead();
    expect(says()).not.toBeNull();
    act(() => { next(); });
    expect(note()).toBeNull();
  });

  it.each([
    ['selecting a painted stroke', () => {
      m.editor().editing.addStroke({ id: 'painted', type: 'blurStroke', pageIndex: 0, left: 5, top: 80, width: 20, height: 5, strength: 0.3, sizePt: 4, points: [[5, 80], [25, 85]] });
      m.dispatch({ type: 'BOX_SELECTED', id: 'painted' });
    }],
  ])('ends on the way round with %s', async (_what, next) => {
    mount();
    await drawAndRead();
    press('show');
    act(() => { next(); });
    await vi.waitFor(async () => { await act(async () => {}); expect(note()).toBeNull(); });
  });

  it('ends when a box over words that are nowhere else is picked', async () => {
    mount();
    act(() => m.editor().editing.commitDrawn(1, 'blur', boxAroundLine(1, 62)));
    await drawAndRead();
    press('show');
    m.dispatch({ type: 'BOX_SELECTED', id: boxes()[0]!.id });
    await vi.waitFor(async () => { await act(async () => {}); expect(note()).toBeNull(); });
  });

  it('ends when its box is moved off the words', async () => {
    mount();
    await drawAndRead();
    act(() => { m.editor().editing.updateElement(boxes()[0]!.id, { top: 90 }); });
    await vi.waitFor(async () => { await act(async () => {}); expect(note()).toBeNull(); });
  });

  const clickPage = () => act(() => { m.root.querySelector('.redact-draw-area')!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });

  it('stays through a click on the page until every place is decided, then goes with one', async () => {
    mount();
    await drawAndRead();
    press('show');
    clickPage();
    expect(words()).toBe('2 of 3');
    press('coverAll');
    expect(words()).toBe('All 3 covered');
    clickPage();
    expect(note()).toBeNull();
  });

  it('comes back at a covered place that is clicked, and goes on to the next from there', async () => {
    mount();
    await drawAndRead();
    press('show');
    press('cover');
    m.dispatch({ type: 'ESCAPED' });
    expect(note()).toBeNull();

    m.dispatch({ type: 'BOX_SELECTED', id: boxes()[1]!.id });
    expect(words()).toBe('2 of 3, covered');
    press('next');
    expect(words()).toBe('3 of 3');
    // And from another covered place while it is open.
    m.dispatch({ type: 'BOX_SELECTED', id: boxes()[0]!.id });
    await vi.waitFor(async () => { await act(async () => {}); expect(words()).toBe('1 of 3, covered'); });
    expect(actions()).toEqual(['next', 'peek']);
  });

  const deleteButtons = () => [...document.querySelectorAll('button[title="Delete"]')].filter((button) => button.closest('[data-redact-box-bar], [data-redact-box-id]'));

  it('with a mouse it is one menu with the selected box: its controls on the first line, the other places on the second', async () => {
    mount();
    await drawAndRead('whiteout');
    // The box just drawn is selected (PDK-188).
    expect(words()).toBe('Also on pages 2 and 3');
    expect(deleteButtons()).toHaveLength(1);
    const controls = note()!.querySelector('[data-redact-box-bar]')!;
    expect(controls.contains(deleteButtons()[0]!)).toBe(true);
    expect(controls.compareDocumentPosition(note()!.querySelector('[data-places-action]')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // A colour picked first is the one the other places get.
    act(() => m.editor().editing.pickColor(boxes()[0]!.id, '#ffeecc'));
    press('coverAll');
    expect(boxes().map((box) => (box as { color?: string }).color)).toEqual(['#ffeecc', '#ffeecc', '#ffeecc']);
  });

  it('Skip all leaves the other places as they are: the note goes, Download has nothing to ask, and the box has only its controls', async () => {
    mount();
    await drawAndRead();
    const first = boxes()[0]!.id;
    m.dispatch({ type: 'BOX_SELECTED', id: first });
    const skipAll = note()!.querySelector<HTMLElement>('[data-places-close]')!;
    expect(skipAll.textContent).toBe('Skip all');
    expect(skipAll.title).toBe('Leave the rest as it is');
    act(() => { skipAll.click(); });
    expect(note()).toBeNull();
    expect(boxes()).toHaveLength(1);
    expect(m.editor().placesLeft.left).toBeNull();
    m.dispatch({ type: 'SELECTION_CLEARED' });
    m.dispatch({ type: 'BOX_SELECTED', id: first });
    expect(note()).toBeNull();
    expect(deleteButtons()).toHaveLength(1);
    // The same words covered again: what was left as it is stays so, for the note as for Download, and Next still goes there.
    draw('blackout', 1);
    await vi.waitFor(async () => { await act(async () => {}); expect(words()).toBe('1 of 3 covered'); });
    expect(m.editor().placesLeft.left).toBeNull();
    press('next');
    expect(words()).toBe('2 of 3, skipped');
  });

  it('Skip all at a place with no box on it holds at the first box too', async () => {
    mount();
    await drawAndRead();
    press('show');
    act(() => { note()!.querySelector<HTMLElement>('[data-places-close]')!.click(); });
    m.dispatch({ type: 'BOX_SELECTED', id: boxes()[0]!.id });
    expect(note()).toBeNull();
    expect(deleteButtons()).toHaveLength(1);
  });

  it('Tab goes from the box to its controls in the menu, and Shift+Tab back', async () => {
    mount();
    await drawAndRead('whiteout');
    m.dispatch({ type: 'BOX_SELECTED', id: boxes()[0]!.id });
    const box = m.root.querySelector<HTMLElement>('[data-redact-box-id]')!;
    const tab = (shiftKey: boolean) => act(() => { document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true })); });
    act(() => box.focus());
    tab(false);
    expect(document.activeElement).toBe(note()!.querySelector('[data-redact-box-bar] button'));
    tab(true);
    expect(document.activeElement).toBe(box);
  });

  it('has an x only once nothing is waiting, and neither at the last place, where Skip is', async () => {
    const end = () => note()!.querySelector<HTMLElement>('[data-places-close]');
    mount();
    await drawAndRead();
    press('show');
    expect(end()!.textContent).toBe('Skip all');
    press('cover');
    expect(actions()).toEqual(['cover', 'skip']);
    expect(end()).toBeNull();
    press('skip');
    expect(words()).toBe('2 of 3 covered');
    expect(end()!.getAttribute('aria-label')).toBe('Close');
  });

  it('closed, it stays closed at every box over those words, whose controls stay, until a new one is drawn', async () => {
    mount();
    await drawAndRead();
    press('coverAll');
    const [first, second] = boxes();
    m.dispatch({ type: 'BOX_SELECTED', id: first!.id });
    act(() => { note()!.querySelector<HTMLElement>('[data-places-close]')!.click(); });
    expect(note()).toBeNull();
    expect(m.state().selection.selectedBoxId).toBe(first!.id);
    expect(deleteButtons()).toHaveLength(1);
    m.dispatch({ type: 'SELECTION_CLEARED' });
    m.dispatch({ type: 'BOX_SELECTED', id: first!.id });
    expect(note()).toBeNull();
    m.dispatch({ type: 'BOX_SELECTED', id: second!.id });
    expect(note()).toBeNull();
    draw();
    await vi.waitFor(async () => { await act(async () => {}); expect(words()).toBe('All 3 covered'); });
    // With the note open there, going back to another of those boxes closes it rather than bring it along.
    m.dispatch({ type: 'BOX_SELECTED', id: second!.id });
    await vi.waitFor(async () => { await act(async () => {}); expect(note()).toBeNull(); });
  });

  it('leaves the last box it makes alone: its controls would open under a pointer that is still pressing', async () => {
    mount(plainPair);
    await drawAndRead('blackout', 0);
    press('show');
    press('cover');
    expect(words()).toBe('Both covered');
    expect(m.state().selection.selectedBoxId).toBeNull();
    expect(deleteButtons()).toHaveLength(0);
  });

  it('comes back as it was left: what was skipped is still skipped, and can be covered after all', async () => {
    mount();
    await drawAndRead();
    press('show');
    press('skip');
    press('cover');
    expect(words()).toBe('2 of 3 covered');
    clickPage();
    expect(note()).toBeNull();

    m.dispatch({ type: 'BOX_SELECTED', id: boxes()[1]!.id });
    expect(words()).toBe('3 of 3, covered');
    press('next');
    expect(words()).toBe('1 of 3, covered');
    press('next');
    expect(words()).toBe('2 of 3, skipped');
    expect(markedOn()).toEqual([1]);
    press('cover');
    expect(words()).toBe('2 of 3, covered');
    expect(boxes()).toHaveLength(3);
  });

  it('stays while the new box is adjusted, and Next goes on from it', async () => {
    mount();
    await drawAndRead();
    press('show');
    press('cover');
    const { id, left, width } = boxes()[1]!;
    m.dispatch({ type: 'BOX_SELECTED', id });
    await vi.waitFor(async () => { await act(async () => {}); expect(words()).toBe('2 of 3, covered'); });
    act(() => m.editor().editing.updateElement(id, { left: left - 1, width: width + 3 }));
    act(() => m.editor().editing.pickColor(id, '#222222'));
    expect(words()).toBe('2 of 3, covered');
    press('next');
    expect(words()).toBe('3 of 3');
  });

  it('a box made smaller by hand is still the answer there: nothing is left, and nothing more is offered (PDK-186)', async () => {
    const left = () => m.editor().placesLeft.left;
    mount(plainPair);
    await drawAndRead('blackout', 0);
    press('show');
    press('cover');
    expect(words()).toBe('Both covered');
    const { id, width } = boxes()[1]!;
    // The last letter sticks out now.
    act(() => m.editor().editing.updateElement(id, { width: width * 0.9 }));
    expect(left()).toBeNull();
    expect(words()).toBe('Both covered');
    expect(actions()).not.toContain('cover');
    expect(markedOn()).toEqual([]);
    // And so it is when that box is the one picked up.
    clickPage();
    m.dispatch({ type: 'BOX_SELECTED', id });
    expect(words()).toBe('Both covered');
    expect(actions()).not.toContain('cover');
  });

  it('a hand-made box over most of the words settles the place for the note as it does for Download', async () => {
    mount(plainPair);
    await drawAndRead('blackout', 0);
    // The end of "Example" sticks out.
    const over = boxAroundLine(0, 30);
    act(() => { m.editor().editing.commitDrawn(1, 'blackout', over); });
    const [first] = boxes();
    m.dispatch({ type: 'BOX_SELECTED', id: first!.id });
    await vi.waitFor(async () => { await act(async () => {}); expect(words()).toBe('Both covered'); });
    expect(m.editor().placesLeft.left).toBeNull();
  });

  it.each([['blur', 'Blur'], ['blackout', 'Blackout'], ['whiteout', 'Whiteout']] as const)('its buttons carry the name of the tool that was used: %s', async (type, name) => {
    mount();
    await drawAndRead(type);
    expect(note()!.querySelector('[data-places-action="coverAll"]')!.textContent).toBe(`${name} both`);
    press('show');
    expect(note()!.querySelector('[data-places-action="cover"]')!.textContent).toBe(name);
  });

  it('Peek lets go when the note goes while it is held', async () => {
    mount();
    await drawAndRead();
    press('coverAll');
    act(() => { note()!.querySelector('[data-places-action="peek"]')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); });
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(note()).toBeNull();
    expect(m.editor().arming.peekAll).toBe(false);
  });

  it('stays for a press on the note itself', async () => {
    mount();
    await drawAndRead();
    act(() => { note()!.querySelector('span')!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(words()).toBe('Also on pages 2 and 3');
  });

  describe('over a picture', () => {
    const overLogo = { left: 3, top: 3, width: 22, height: 22 };
    const cover = async (file: typeof logos, type: 'blackout' | 'whiteout' = 'blackout', box = overLogo) => {
      mount(file);
      act(() => m.editor().editing.commitDrawn(0, type, box));
      await vi.waitFor(async () => { await act(async () => {}); expect(m.editor().findKit.find.pages).not.toBeNull(); });
    };
    const isSaid = (text: string) => vi.waitFor(async () => { await act(async () => {}); expect(words()).toBe(text); });

    it('says where else the same picture is, and covers it there', async () => {
      await cover(logos, 'whiteout');
      await isSaid('Also on pages 2 and 3');
      expect(note()!.querySelector('[data-places-action="coverAll"]')!.textContent).toBe('Whiteout both');
      press('show');
      expect(words()).toBe('2 of 3');
      expect(markedOn()).toEqual([1]);
      press('cover');
      expect(words()).toBe('3 of 3');
      expect(boxes()[1]).toMatchObject({ type: 'whiteout', pageIndex: 1 });
      expect(boxes()[1]!.top).toBeCloseTo(60, 0);
      expect(boxes()[1]!.left).toBeLessThan(LOGO.left);
      press('cover');
      expect(words()).toBe('All 3 covered');
    });

    it('copies the box to every page where it is a letterhead', async () => {
      await cover(letterhead);
      await isSaid('On every page, in the same spot');
      press('repeat');
      expect(words()).toBe('All 3 covered');
      expect(boxes().map((box) => box.pageIndex)).toEqual([0, 1, 2]);
    });

    it('goes to the box that was selected while the pictures were being read', async () => {
      mount(letter);
      act(() => m.editor().editing.commitDrawn(0, 'blackout', boxAroundLine(1, 62)));
      await isSaid('Also on pages 2 and 3');
      act(() => m.editor().editing.commitDrawn(0, 'blackout', { left: 60, top: 80, width: 10, height: 10 }));
      m.dispatch({ type: 'BOX_SELECTED', id: boxes()[0]!.id });
      await isSaid('1 of 3, covered');
    });

    it('closes after two boxes over nothing, and comes back at the one over the name', async () => {
      mount(letter);
      act(() => m.editor().editing.commitDrawn(0, 'blackout', boxAroundLine(1, 62)));
      for (const left of [60, 75]) act(() => m.editor().editing.commitDrawn(0, 'blackout', { left, top: 80, width: 10, height: 10 }));
      m.dispatch({ type: 'BOX_SELECTED', id: boxes()[1]!.id });
      await vi.waitFor(async () => { await act(async () => {}); expect(m.state().places).toBeNull(); });
      m.dispatch({ type: 'BOX_SELECTED', id: boxes()[0]!.id });
      await isSaid('1 of 3, covered');
    });

    it('still counts what is on a background that was deleted, a logo or a name', async () => {
      await cover(backed);
      await isSaid('On every page, in the same spot');
      act(() => m.editor().editing.commitDrawn(0, 'blackout', boxAroundLine(1, 62)));
      await isSaid('On every page, in the same spot');
      act(() => m.editor().arming.setTool('delete'));
      const objects = () => m.editor().editing.deleteTool.deletableObjects;
      await vi.waitFor(async () => { await act(async () => {}); expect(objects()).not.toHaveLength(0); });
      act(() => m.editor().editing.deleteTool.markObject(objects().find(({ rect }) => rect.width > 99)!));
      for (const { id } of boxes().slice(0, 2)) {
        m.dispatch({ type: 'BOX_SELECTED', id });
        await isSaid('1 of 3, covered');
      }
    });

    it('a box over a logo that was made smaller by hand is the answer there (PDK-186)', async () => {
      await cover(logos);
      await isSaid('Also on pages 2 and 3');
      press('show');
      press('cover');
      const { id, height } = boxes()[1]!;
      m.dispatch({ type: 'BOX_SELECTED', id });
      await isSaid('2 of 3, covered');
      act(() => m.editor().editing.updateElement(id, { height: height * 0.8 }));
      expect(words()).toBe('2 of 3, covered');
    });

    it('does not call a logo covered while part of it shows', async () => {
      await cover(logos);
      await isSaid('Also on pages 2 and 3');
      act(() => m.editor().editing.commitDrawn(1, 'blackout', { left: 3, top: 59, width: 19, height: 22 }));
      m.dispatch({ type: 'BOX_SELECTED', id: boxes()[0]!.id });
      await isSaid('1 of 3, covered');
      press('next');
      expect(words()).toBe('2 of 3');
    });

    it('is about the words, not the picture under them, when a box is over both', async () => {
      await cover(captioned, 'blackout', overLogo);
      await vi.waitFor(async () => { await act(async () => {}); expect(m.state().places).toBeNull(); });
    });

    it('goes when the box is over nothing', async () => {
      await cover(logos, 'blackout', { left: 60, top: 3, width: 22, height: 22 });
      await vi.waitFor(async () => { await act(async () => {}); expect(m.state().places).toBeNull(); });
    });

    it('leaves out a picture that was deleted', async () => {
      await cover(logos);
      await isSaid('Also on pages 2 and 3');
      act(() => m.editor().arming.setTool('delete'));
      const objects = () => m.editor().editing.deleteTool.deletableObjects;
      await vi.waitFor(async () => { await act(async () => {}); expect(objects()).not.toHaveLength(0); });
      act(() => m.editor().editing.deleteTool.markObject(objects().find(({ kind, pageIndex }) => kind === 'image' && pageIndex === 1)!));
      m.dispatch({ type: 'BOX_SELECTED', id: boxes()[0]!.id });
      expect(words()).toBe('1 of 2, covered');
    });
  });

  describe('after a deletion', () => {
    const tool = () => m.editor().editing.deleteTool;
    const goingOn = () => [...m.root.querySelectorAll('[data-redact-place-going]')].map((el) => (
      [...m.root.querySelectorAll('[data-page-wrapper]')].indexOf(el.closest('[data-page-wrapper]')!)
    ));
    const deletedOn = () => boxes().filter((el) => el.type === 'delete').map((el) => el.pageIndex);
    /** Picks Delete, waits until the file's pieces are read, and presses the one that says `text` on the first page. */
    const deleteText = async (text: string, onceOn = () => {}) => {
      act(() => m.editor().arming.setTool('delete'));
      onceOn();
      await vi.waitFor(async () => { await act(async () => {}); expect(tool().deletableObjects.filter((piece) => piece.kind === 'text').every((piece) => piece.preview)).toBe(true); expect(tool().deletableObjects).not.toHaveLength(0); });
      const piece = tool().deletableObjects.find(({ pageIndex, preview }) => pageIndex === 0 && preview === text)!;
      act(() => { m.root.querySelector<HTMLElement>(`[data-delete-id="${piece.id}"]`)!.click(); });
      await vi.waitFor(async () => { await act(async () => {}); expect(m.editor().findKit.find.pages).not.toBeNull(); });
    };

    it('says where the same phrase is, and goes there, showing what would go', async () => {
      mount(pieces);
      await deleteText('Dana Example');
      expect(words()).toBe('Also on pages 2 and 3');
      // The third is in a longer line, so nothing is deleted there unseen.
      expect(actions()).toEqual(['show']);

      press('show');
      expect(words()).toBe('2 of 3');
      expect(goingOn()).toEqual([1]);
      expect(note()!.querySelector('[data-places-action="cover"]')!.textContent).toBe('Delete');
      press('cover');
      expect(deletedOn()).toEqual([0, 1]);
      expect(words()).toBe('3 of 3, takes the whole line');
      expect(goingOn()).toEqual([2]);
      press('cover');
      expect(words()).toBe('All 3 deleted');
      expect(actions()).toEqual(['back', 'peek', 'undo']);
      press('undo');
      expect(words()).toBe('3 of 3, takes the whole line');
      expect(deletedOn()).toEqual([0, 1]);
    });

    it('deletes them all in one step where each is a piece of its own', async () => {
      mount(cells);
      await deleteText('Dana Example');
      press('coverAll');
      expect(deletedOn()).toEqual([0, 1, 2]);
      expect(words()).toBe('All 3 deleted');
      act(() => m.editor().editing.undoLast());
      expect(deletedOn()).toEqual([0]);
    });

    it('says nothing about a phrase that is nowhere else', async () => {
      mount(pieces);
      await deleteText('Room 4');
      await vi.waitFor(async () => { await act(async () => {}); expect(m.state().places).toBeNull(); });
      expect(note()).toBeNull();
    });

    it('its Undo takes back what the note did, never the deletion that opened it', async () => {
      mount(cells);
      await deleteText('Dana Example');
      press('coverAll');
      press('undo');
      expect(deletedOn()).toEqual([0]);
      expect(words()).toBe('1 of 3, deleted');
      expect(actions()).not.toContain('undo');
    });

    it('is about the deletion, not the box that was selected before it', async () => {
      mount(pieces);
      act(() => m.editor().editing.commitDrawn(0, 'blackout', boxAroundLine(1, 62)));
      await deleteText('Dana Example', () => m.dispatch({ type: 'BOX_SELECTED', id: boxes()[0]!.id }));
      m.dispatch({ type: 'BOX_HOVERED', id: boxes()[0]!.id });
      expect(words()).toBe('Also on pages 2 and 3');
      expect(m.state().selection.selectedBoxId).toBeNull();
    });

    it('a box drawn next does not count the deleted place', async () => {
      mount(cells);
      await deleteText('Dana Example');
      m.dispatch({ type: 'ESCAPED' });
      act(() => m.editor().editing.commitDrawn(1, 'blackout', boxAroundLine(0, 62)));
      await vi.waitFor(async () => { await act(async () => {}); expect(words()).toBe('Also on page 3'); });
      act(() => m.editor().editing.undoLast());
      expect(note()).toBeNull();
    });

    it('what is left counts a deleted phrase the same way (PDK-186)', async () => {
      mount(pieces);
      await deleteText('Dana Example');
      expect(m.editor().placesLeft.left?.count).toBe(2);
      press('show');
      press('cover');
      expect(m.editor().placesLeft.left?.count).toBe(1);
    });
    it('a deletion does not count a covered place', async () => {
      mount(cells);
      act(() => m.editor().editing.commitDrawn(1, 'blackout', boxAroundLine(0, 62)));
      await deleteText('Dana Example');
      expect(words()).toBe('Also on page 3');
    });
  });

  describe('on touch', () => {
    const boxControls = () => document.querySelector<HTMLElement>('[data-redact-box-bar]');

    it('is the one bar at the bottom of the screen: outside the page column, with the covered box\'s controls in it', async () => {
      setScreen({ width: 390, height: 844, pointer: 'coarse', hover: 'none' });
      mount();
      await drawAndRead();
      expect(note()!.parentElement).toBe(document.body);
      expect(note()!.contains(boxControls())).toBe(true);

      press('show');
      expect(boxControls()).toBeNull();
      press('cover');
      expect(words()).toBe('3 of 3');
      expect(boxControls()).toBeNull();
      press('cover');
      expect(words()).toBe('All 3 covered');
      expect(document.activeElement?.getAttribute('data-places-action')).toBe('back');
      m.dispatch({ type: 'BOX_SELECTED', id: boxes()[2]!.id });
      expect(note()!.contains(boxControls())).toBe(true);
      press('back');
      expect(boxControls()).toBeNull();
    });

    it('a box selected after the note is gone has its own bar again', async () => {
      setScreen({ width: 390, height: 844, pointer: 'coarse', hover: 'none' });
      mount();
      await drawAndRead();
      press('coverAll');
      m.dispatch({ type: 'BOX_SELECTED', id: boxes()[1]!.id });
      act(() => m.editor().findKit.find.setOpen(true));
      expect(note()).toBeNull();
      expect(boxControls()!.parentElement).toBe(document.body);
    });
  });
});
