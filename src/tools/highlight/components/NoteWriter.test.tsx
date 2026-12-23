import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { englishSignMessages } from '#editor/registry/signMessages.ts';
import { englishHighlightMessages } from '../messages.ts';
import { useNoteWriter } from '../hooks/useNoteWriter.ts';
import NoteWriter from './NoteWriter.tsx';

const onSave = vi.fn();
const onDiscard = vi.fn();
const onReturnFocus = vi.fn();
const onUnsaved = vi.fn();
let container: HTMLElement;

interface Target { id: string; comment: string; isNew: boolean }
let passage: HTMLElement | null = null;
function Harness({ target, words }: { target: Target; words?: string }) {
  const writer = useNoteWriter(() => passage);
  return (
    <div>
      <button type="button" data-open onClick={() => writer.open(target, words)}>open</button>
      <NoteWriter writer={writer} messages={englishSignMessages} labels={englishHighlightMessages.notes}
        note={{ color: '#FFF34D', pageIndex: 2 }} onSave={onSave} onDiscard={onDiscard} onUnsaved={onUnsaved} onReturnFocus={onReturnFocus} />
    </div>
  );
}

function mount(target: Target, words?: string) {
  act(() => render(<Harness target={target} words={words} />, container));
  const dialog = container.querySelector('dialog') as HTMLDialogElement;
  const field = container.querySelector('textarea') as HTMLTextAreaElement;
  const open = container.querySelector('[data-open]') as HTMLButtonElement;
  return { dialog, field, open };
}
const buttons = () => Array.from(container.querySelectorAll('dialog button')) as HTMLButtonElement[];
const type = (field: HTMLTextAreaElement, text: string) => act(() => { field.value = text; field.dispatchEvent(new Event('input', { bubbles: true })); });
const byText = (text: string) => buttons().find((b) => b.textContent === text)!;

beforeEach(() => {
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: this jsdom has no showModal or close on a dialog
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) { this.open = true; });
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: this jsdom has no showModal or close on a dialog
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) { this.open = false; });
  onSave.mockClear(); onDiscard.mockClear(); onReturnFocus.mockClear(); onUnsaved.mockClear();
  container = document.createElement('div');
  document.body.appendChild(container);
});
afterEach(() => { act(() => render(null, container)); container.remove(); passage = null; vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('NoteWriter', () => {
  it('focuses the field and opens the dialog synchronously inside the tap', () => {
    const { dialog, field, open } = mount({ id: 'a', comment: 'hello', isNew: false });
    open.click();
    expect(dialog.open).toBe(true);
    expect(document.activeElement).toBe(field);
    expect(field.value).toBe('hello');
    expect(field.selectionStart).toBe(5);
  });

  it('focuses without scrolling, so iOS leaves the page where the passage shows', () => {
    const { field, open } = mount({ id: 'a', comment: '', isNew: true });
    const focus = vi.spyOn(field, 'focus');
    open.click();
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  it('rests on the keyboard: it covers the visible slice as iOS shrinks and scrolls it, and lets go on close', () => {
    const viewport = Object.assign(new EventTarget(), { height: 714, pageTop: 0 });
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no visualViewport and never lays out
    vi.stubGlobal('visualViewport', viewport);
    const { dialog, open } = mount({ id: 'a', comment: '', isNew: true });
    let rectTop = -10;
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no visualViewport and never lays out
    vi.spyOn(dialog, 'getBoundingClientRect').mockImplementation(() => ({ top: rectTop + (parseFloat(dialog.style.top) || 0) }) as DOMRect);
    act(() => open.click());
    // Placed on open, before any viewport event.
    expect([dialog.style.top, dialog.style.height]).toEqual(['10px', '714px']);
    // The keyboard rises: the slice shrinks and iOS carries the fixed box 41px up out of it.
    viewport.height = 411;
    rectTop = -41;
    viewport.dispatchEvent(new Event('resize'));
    expect([dialog.style.top, dialog.style.height]).toEqual(['41px', '411px']);
    // A page scroll sends no viewport event; the sheet must not ride up with it (READ-18).
    rectTop = -90;
    window.dispatchEvent(new Event('scroll'));
    expect(dialog.style.top).toBe('90px');
    act(() => byText('Cancel').click());
    expect([dialog.style.top, dialog.style.height]).toEqual(['', '']);
  });

  it('glides the page, never scrolls it, until the passage shows above the sheet, and back when the sheet closes', () => {
    const viewport = Object.assign(new EventTarget(), { height: 714, pageTop: 0 });
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no visualViewport and never lays out
    vi.stubGlobal('visualViewport', viewport);
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom does not scroll
    const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {});
    // The page is fitted to a turned screen, and the field grows, after the screen's own event.
    let resized = () => {};
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no ResizeObserver that reports
    vi.stubGlobal('ResizeObserver', class { constructor(report: () => void) { resized = report; } observe() {} disconnect() { resized = () => {}; } });
    const column = document.createElement('div');
    column.setAttribute('data-page-column', '');
    passage = document.createElement('div');
    column.append(passage);
    document.body.append(column);
    const { dialog, open } = mount({ id: 'a', comment: '', isNew: true });
    // An iPhone 17: the passage at 343 shows over the sheet at the foot, and not over the sheet on the keycolumn. It moves with the column.
    let sheetTop = 579;
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom never lays out
    vi.spyOn(passage, 'getBoundingClientRect').mockImplementation(() => {
      const moved = parseFloat(column.style.translate.split(' ')[1] ?? '') || 0;
      return { top: 343 + moved, bottom: 354 + moved, left: 60, right: 235 } as DOMRect;
    });
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom never lays out
    vi.spyOn(dialog.firstElementChild!, 'getBoundingClientRect').mockImplementation(() => ({ top: sheetTop }) as DOMRect);
    act(() => open.click());
    expect(column.style.translate).toBe('');
    sheetTop = 276;
    viewport.dispatchEvent(new Event('resize'));
    // To the middle of the free band, 0 to 276: the tool row and the site's bar are put away while a note is written.
    expect(column.style.translate).toBe('0px -210.5px');
    // Another step of the keyboard finds it in place.
    viewport.dispatchEvent(new Event('scroll'));
    expect(column.style.translate).toBe('0px -210.5px');
    sheetTop = 208;
    resized();
    expect(column.style.translate).toBe('0px -244.5px');
    act(() => byText('Cancel').click());
    expect(column.style.translate).toBe('');
    resized();
    expect(column.style.translate).toBe('');
    expect(scrollBy).not.toHaveBeenCalled();
    column.remove();
  });

  it('a tap back into the field, with the keyboard down, takes focus without the scroll iOS adds to its own', () => {
    const { field, open } = mount({ id: 'a', comment: 'hello', isNew: false });
    act(() => open.click());
    const tap = () => { const event = new Event('touchend', { bubbles: true, cancelable: true }); act(() => { field.dispatchEvent(event); }); return event.defaultPrevented; };
    // Typing: the tap is iOS's, which moves the caret.
    expect(tap()).toBe(false);
    field.blur();
    const focus = vi.spyOn(field, 'focus');
    expect(tap()).toBe(true);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(document.activeElement).toBe(field);
  });

  it('shows the mark\'s colour and page beside the buttons', () => {
    const { dialog, open } = mount({ id: 'a', comment: '', isNew: true });
    act(() => open.click());
    expect(dialog.textContent).toContain('Page 3');
  });

  it('saves an edited old note and closes', () => {
    const { dialog, field, open } = mount({ id: 'a', comment: 'hello', isNew: false });
    act(() => open.click());
    field.value = 'changed';
    act(() => { field.dispatchEvent(new Event('input', { bubbles: true })); });
    act(() => byText(englishSignMessages.commentSave).click());
    expect(onSave).toHaveBeenCalledWith('a', { comment: 'changed', commentedAt: expect.any(Number) });
    expect(dialog.open).toBe(false);
    expect(onReturnFocus).toHaveBeenCalledWith('a');
  });

  it('disables Save while blank and labels a new note Comment', () => {
    const { open } = mount({ id: 'b', comment: '', isNew: true });
    act(() => open.click());
    const save = byText(englishSignMessages.highlightCommentLabel);
    expect(save.disabled).toBe(true);
  });

  it('Cancel on a new note discards it', () => {
    const { dialog, open } = mount({ id: 'b', comment: '', isNew: true });
    act(() => open.click());
    act(() => byText(englishSignMessages.commentCancel).click());
    expect(onDiscard).toHaveBeenCalledWith('b');
    expect(dialog.open).toBe(false);
  });

  it('Escape on a new note discards it', () => {
    const { dialog, open } = mount({ id: 'b', comment: '', isNew: true });
    act(() => open.click());
    const event = new Event('cancel', { cancelable: true });
    act(() => { dialog.dispatchEvent(event); });
    expect(event.defaultPrevented).toBe(true);
    expect(onDiscard).toHaveBeenCalledWith('b');
  });

  it('Cancel on an old note calls neither save nor discard', () => {
    const { open } = mount({ id: 'a', comment: 'hello', isNew: false });
    act(() => open.click());
    act(() => byText(englishSignMessages.commentCancel).click());
    expect(onSave).not.toHaveBeenCalled();
    expect(onDiscard).not.toHaveBeenCalled();
    expect(onReturnFocus).toHaveBeenCalledWith('a');
  });

  it('hands back the words a Cancel leaves unsaved, on a new note and on an old one', () => {
    const fresh = { id: 'b', comment: '', isNew: true };
    const { field, open } = mount(fresh);
    act(() => open.click());
    type(field, 'half a thought');
    act(() => byText(englishSignMessages.commentCancel).click());
    expect(onUnsaved).toHaveBeenCalledWith(fresh, 'half a thought');
    act(() => render(null, container));
    const old = { id: 'a', comment: 'hello', isNew: false };
    const again = mount(old);
    act(() => again.open.click());
    type(again.field, 'hello there');
    act(() => byText(englishSignMessages.commentCancel).click());
    expect(onUnsaved).toHaveBeenLastCalledWith(old, 'hello there');
    expect(onUnsaved).toHaveBeenCalledTimes(2);
  });

  it('a Cancel with nothing typed hands back nothing', () => {
    const { open } = mount({ id: 'a', comment: 'hello', isNew: false });
    act(() => open.click());
    act(() => byText(englishSignMessages.commentCancel).click());
    expect(onUnsaved).not.toHaveBeenCalled();
  });

  it('opens on words that were not saved, ready to save', () => {
    const { field, open } = mount({ id: 'a', comment: 'hello', isNew: false }, 'hello there');
    act(() => open.click());
    expect(field.value).toBe('hello there');
    act(() => byText(englishSignMessages.commentSave).click());
    expect(onSave).toHaveBeenCalledWith('a', { comment: 'hello there', commentedAt: expect.any(Number) });
  });

  it('a tap outside keeps a sheet with unsaved words open, and closes one without', () => {
    const { dialog, field, open } = mount({ id: 'b', comment: '', isNew: true });
    act(() => open.click());
    type(field, 'half a thought');
    act(() => dialog.click());
    expect(dialog.open).toBe(true);
    expect(field.value).toBe('half a thought');
    type(field, '');
    act(() => field.click());
    expect(dialog.open).toBe(true);
    act(() => dialog.click());
    expect(dialog.open).toBe(false);
    expect(onDiscard).toHaveBeenCalledWith('b');
  });
});
