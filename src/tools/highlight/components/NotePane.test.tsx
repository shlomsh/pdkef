import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CommentElement, EditorElement, HighlightElement } from '#editor/model/editorModel.ts';
import { englishSignMessages } from '#editor/registry/signMessages.ts';
import { UNDO_WINDOW_MS } from '#shell/useUndoWindow.ts';
import { englishHighlightMessages as t } from '../messages.ts';
import NotePane from './NotePane.tsx';

const mark = (id: string, pageIndex: number, top: number): HighlightElement => ({ id, type: 'highlight', pageIndex, left: 10, top, width: 30, height: 4, color: '#FFF34D', bands: [] });
const note = (id: string, on: string, pageIndex: number, top: number): CommentElement => ({ id, type: 'comment', pageIndex, left: 10, top, width: 30, height: 4, comment: `text ${id}`, anchor: { kind: 'element', elementId: on } });
const elements: EditorElement[] = [mark('m1', 0, 10), note('c1', 'm1', 0, 10), mark('m2', 0, 40), note('c2', 'm2', 0, 40), mark('m3', 1, 10), note('c3', 'm3', 1, 10)];

let host: HTMLElement | null = null;
afterEach(() => {
  if (host) { act(() => render(null, host!)); host.remove(); host = null; }
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function mount(activeElementId: string | null, over: Partial<Parameters<typeof NotePane>[0]> = {}) {
  const props = { onSelect: vi.fn(), onSave: vi.fn(), onDelete: vi.fn(), onDiscard: vi.fn(), onUndo: vi.fn(), onEdit: vi.fn() };
  host = document.createElement('div');
  document.body.appendChild(host);
  const draw = (now: Partial<Parameters<typeof NotePane>[0]> = {}) => act(() => render(<NotePane elements={elements} activeElementId={activeElementId} messages={englishSignMessages} labels={t.notes} {...props} {...over} {...now} />, host!));
  draw();
  return {
    ...props,
    draw,
    root: () => host!.querySelector<HTMLElement>('[data-note-pane]'),
    button: (label: string) => host!.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!,
    click: (el: Element) => act(() => { (el as HTMLElement).click(); }),
  };
}

describe('NotePane', () => {
  it('renders nothing with no active note', () => {
    const { root } = mount(null);
    expect(root()).toBeNull();
  });

  it('counts the active note and steps to its neighbours', () => {
    const { root, button, click, onSelect } = mount('c2');
    expect(root()!.getAttribute('aria-label')).toBe('Notes');
    expect(root()!.textContent).toContain('2 of 3');
    click(button(t.notes.previous));
    expect(onSelect).toHaveBeenLastCalledWith('c1');
    click(button(t.notes.next));
    expect(onSelect).toHaveBeenLastCalledWith('c3');
  });

  it('disables Previous on the first note and Next on the last', () => {
    expect(mount('c1').button(t.notes.previous).disabled).toBe(true);
    act(() => render(null, host!)); host!.remove();
    expect(mount('c3').button(t.notes.next).disabled).toBe(true);
  });

  it('closes from the Close button and from Esc', () => {
    const { button, click, onSelect } = mount('c2');
    click(button(t.notes.close));
    expect(onSelect).toHaveBeenLastCalledWith(null);
    onSelect.mockClear();
    act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    expect(onSelect).toHaveBeenCalledWith(null);
  });

  it('deletes a note, moves on, and Undo brings it back', () => {
    const { root, click, onDelete, onSelect, onUndo } = mount('c2');
    click(root()!.querySelector('[data-note-card="c2"] [data-comment-more]')!);
    click(root()!.querySelector('[data-note-card="c2"] [data-comment-menu-delete]')!);
    expect(onDelete).toHaveBeenCalledWith('c2');
    expect(onSelect).toHaveBeenLastCalledWith('c3');
    const chip = root()!.querySelector('[role="status"]')!;
    expect(chip.textContent).toContain('Note deleted');
    click(chip.querySelector('button')!);
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenLastCalledWith('c2');
    expect(root()?.querySelector('[role="status"]') ?? null).toBeNull();
  });

  it('drops the Undo chip once the undo window has passed', () => {
    vi.useFakeTimers();
    const { root, click } = mount('c2');
    click(root()!.querySelector('[data-note-card="c2"] [data-comment-more]')!);
    click(root()!.querySelector('[data-note-card="c2"] [data-comment-menu-delete]')!);
    expect(root()!.querySelector('[role="status"]')).not.toBeNull();
    act(() => { vi.advanceTimersByTime(UNDO_WINDOW_MS - 1); });
    expect(root()!.querySelector('[role="status"]')).not.toBeNull();
    act(() => { vi.advanceTimersByTime(1); });
    expect(root()!.querySelector('[role="status"]')).toBeNull();
  });

  it('selects the note a sideways scroll rests on', () => {
    const { root, onSelect } = mount('c1');
    const track = root()!.querySelector<HTMLElement>('[data-note-track]')!;
    root()!.querySelectorAll<HTMLElement>('[data-note-card]').forEach((card, i) => Object.defineProperty(card, 'offsetLeft', { value: i * 200 }));
    track.scrollLeft = 200;
    act(() => { track.dispatchEvent(new Event('scroll')); });
    expect(onSelect).toHaveBeenCalledWith('c2');
  });

  it('sets no inline bottom: reading has no keyboard to ride above', () => {
    expect(mount('c1').root()!.style.bottom).toBe('');
  });

  it('opening a note keeps its passage out from under the pane', () => {
    const anchor = document.createElement('div');
    anchor.setAttribute('data-editor-element-id', 'm1');
    let marginAtScroll = '';
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no scrollIntoView; the test reads the margin at the moment of the call
    anchor.scrollIntoView = vi.fn(() => { marginAtScroll = anchor.style.scrollMarginBottom; });
    document.body.appendChild(anchor);
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no layout, so the pane's height is given a number
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(220);
    mount('c1');
    expect(marginAtScroll).toBe('220px');
    expect(anchor.style.scrollMarginBottom).toBe('');
    expect(anchor.scrollIntoView).toHaveBeenCalledWith({ block: 'center', behavior: 'auto' });
    height.mockRestore();
    anchor.remove();
  });

  it('steps aside while its note is being written: out of sight, Escape left to the sheet, the page not moved', () => {
    const anchor = document.createElement('div');
    anchor.setAttribute('data-editor-element-id', 'm1');
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no scrollIntoView
    anchor.scrollIntoView = vi.fn();
    document.body.appendChild(anchor);
    const { root, onSelect } = mount('c1', { writing: true });
    expect(root()!.hasAttribute('data-writing')).toBe(true);
    act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    expect(onSelect).not.toHaveBeenCalled();
    expect(anchor.scrollIntoView).not.toHaveBeenCalled();
    anchor.remove();
  });

  it('takes over from the sheet without moving a passage that still shows above it, even with the keyboard on its way down', () => {
    const anchor = document.createElement('div');
    anchor.setAttribute('data-editor-element-id', 'm1');
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no scrollIntoView and no layout
    anchor.scrollIntoView = vi.fn();
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no scrollIntoView and no layout
    anchor.getBoundingClientRect = () => ({ top: 177, bottom: 188, left: 60, right: 235 }) as DOMRect;
    document.body.appendChild(anchor);
    const { root, draw } = mount('c1', { writing: true });
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no layout, so the pane is given its place
    root()!.getBoundingClientRect = () => ({ top: 400 }) as DOMRect;
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom does not scroll
    const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {});
    draw({ writing: false });
    expect(anchor.scrollIntoView).not.toHaveBeenCalled();
    expect(scrollBy).not.toHaveBeenCalled();
    // Under the pane it does come up.
    draw({ writing: true });
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no layout
    anchor.getBoundingClientRect = () => ({ top: 500, bottom: 520, left: 60, right: 235 }) as DOMRect;
    draw({ writing: false });
    expect(scrollBy).toHaveBeenCalledWith({ top: 310, left: 0 });
    scrollBy.mockRestore();
    anchor.remove();
  });

  it('after a new note is dropped, the next note opened still gets its passage centred', () => {
    const anchor = document.createElement('div');
    anchor.setAttribute('data-editor-element-id', 'm1');
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no scrollIntoView and no layout
    anchor.scrollIntoView = vi.fn();
    document.body.appendChild(anchor);
    const { draw } = mount('c1', { writing: true });
    draw({ writing: false, activeElementId: null });
    draw({ writing: false, activeElementId: 'c1' });
    expect(anchor.scrollIntoView).toHaveBeenCalledOnce();
    anchor.remove();
  });

  it('offers unsaved words back, also when no note is open', () => {
    const onRewrite = vi.fn();
    const { root, click } = mount(null, { unsaved: true, onRewrite });
    const chip = root()!.querySelector('[role="status"]')!;
    expect(chip.textContent).toContain(t.notes.notSaved);
    click(chip.querySelector('button')!);
    expect(onRewrite).toHaveBeenCalledTimes(1);
  });

  it('Edit in a card asks the workspace to write that note', () => {
    const onEdit = vi.fn();
    const { root, click } = mount('c2', { onEdit });
    click(root()!.querySelector('[data-note-card="c2"] [data-comment-more]')!);
    click(root()!.querySelector('[data-note-card="c2"] [data-comment-menu-edit]')!);
    expect(onEdit).toHaveBeenCalledWith('c2');
    expect(root()!.querySelector('textarea')).toBeNull();
  });
});
