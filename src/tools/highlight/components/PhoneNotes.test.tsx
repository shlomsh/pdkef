import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommentElement, EditorElement, HighlightElement } from '#editor/model/editorModel.ts';
import { englishSignMessages } from '#editor/registry/signMessages.ts';
import { UNDO_WINDOW_MS } from '#shell/useUndoWindow.ts';
import { useHighlightComments } from '../hooks/useHighlightComments.ts';
import { useHighlightMarks } from '../hooks/useHighlightMarks.ts';
import { markCommands } from '../lib/marks/markCommands.ts';
import { withPhoneWriting } from '../lib/notes/phoneWriting.ts';
import { englishHighlightMessages as t } from '../messages.ts';
import PhoneNotes from './PhoneNotes.tsx';

const mark: HighlightElement = { id: 'm1', type: 'highlight', pageIndex: 0, left: 10, top: 10, width: 20, height: 2, color: '#FFF34D', bands: [] };
const saved: CommentElement = { id: 'c1', type: 'comment', pageIndex: 0, left: 10, top: 10, width: 20, height: 2, comment: 'Check this', anchor: { kind: 'element', elementId: 'm1' } };

let host: HTMLElement;
let marks: ReturnType<typeof useHighlightMarks>;
let commands: ReturnType<typeof phoneCommands>;
const phoneCommands = (writer: ReturnType<typeof useHighlightComments>['writer']) => withPhoneWriting(
  markCommands({ elements: marks.state.elements, dispatch: marks.dispatch, logAction: marks.logAction, rearm: () => {}, setAnnouncement: () => {}, messages: englishSignMessages }),
  marks.state.elements, { wide: false, writer });

/** The notes as HighlightWorkspace wires them, over the real document state. */
function Notes({ wide }: { wide: boolean }) {
  marks = useHighlightMarks();
  const comments = useHighlightComments({ state: marks.state, dispatch: marks.dispatch, logAction: marks.logAction, announce: () => {} });
  commands = phoneCommands(comments.writer);
  return <PhoneNotes wide={wide} elements={marks.state.elements} activeElementId={marks.state.activeElementId} messages={englishSignMessages} labels={t.notes}
    writer={comments.writer} onEdit={commands.editNote} onRewrite={commands.rewrite} onSelect={(id) => marks.dispatch({ type: 'SET_ACTIVE_ELEMENT_ID', payload: id })} {...comments.actions} onUndo={marks.undo} />;
}

const draw = (wide = false) => act(() => render(<Notes wide={wide} />, host));
const load = (elements: EditorElement[]) => act(() => marks.dispatch({ type: 'LOAD_DOCUMENT', payload: { elements, actionHistory: [] } }));
const writer = () => host.querySelector<HTMLDialogElement>('[data-note-writer]')!;
const field = () => host.querySelector<HTMLTextAreaElement>('[data-note-writer-input]')!;
const type = (text: string) => act(() => { field().value = text; field().dispatchEvent(new Event('input', { bubbles: true })); });
const press = (text: string, within: ParentNode = writer()) => act(() => [...within.querySelectorAll('button')].find((b) => b.textContent === text)!.click());
const chip = () => host.querySelector('[data-note-pane] [role=status]')?.textContent ?? null;
const pressUndo = () => press(t.notes.undo, host.querySelector('[data-note-pane]')!);
const comments = () => marks.state.elements.flatMap((el) => (el.type === 'comment' ? [el.comment] : []));

beforeEach(() => {
  vi.useFakeTimers();
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: this jsdom has no showModal or close on a dialog
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.open = true; };
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: this jsdom has no showModal or close on a dialog
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) { this.open = false; };
  host = document.createElement('div');
  document.body.appendChild(host);
  draw();
});
afterEach(() => { act(() => render(null, host)); host.remove(); vi.useRealTimers(); });

describe('PhoneNotes', () => {
  it('Undo after a Cancel gives a new comment its words back, ready to save on the same highlight', () => {
    load([mark]);
    act(() => { commands.comment(mark); });
    type('half a thought');
    press(englishSignMessages.commentCancel);
    expect(comments()).toEqual([]);
    expect(chip()).toContain(t.notes.notSaved);
    pressUndo();
    expect(writer().open).toBe(true);
    expect(field().value).toBe('half a thought');
    press(englishSignMessages.highlightCommentLabel);
    expect(comments()).toEqual(['half a thought']);
    expect(chip()).toBeNull();
  });

  it('gives an edited comment its words back too, and only while the chip shows', () => {
    load([mark, saved]);
    act(() => { commands.editNote('c1'); });
    type('Check this twice');
    press(englishSignMessages.commentCancel);
    expect(comments()).toEqual(['Check this']);
    pressUndo();
    expect(field().value).toBe('Check this twice');
    press(englishSignMessages.commentCancel);
    expect(chip()).toContain(t.notes.notSaved);
    act(() => { vi.advanceTimersByTime(UNDO_WINDOW_MS); });
    expect(chip()).toBeNull();
  });

  it('offers no Undo once the same highlight has a newer comment, which it would write over', () => {
    load([mark]);
    act(() => { commands.comment(mark); });
    type('first try');
    press(englishSignMessages.commentCancel);
    act(() => { commands.comment(mark); });
    type('second try');
    press(englishSignMessages.highlightCommentLabel);
    expect(comments()).toEqual(['second try']);
    expect(chip()).toBeNull();
  });

  it('offers no Undo while the highlight is deleted, and offers it again when the highlight is back', () => {
    load([mark]);
    act(() => { commands.comment(mark); });
    type('half a thought');
    press(englishSignMessages.commentCancel);
    act(() => { commands.remove(mark); });
    expect(chip()).toBeNull();
    act(() => { marks.undo(); });
    expect(chip()).toContain(t.notes.notSaved);
  });

  it('a window that has grown wide while writing still gives the words back', () => {
    load([mark]);
    act(() => { commands.comment(mark); });
    type('half a thought');
    draw(true);
    expect(writer().open).toBe(true);
    press(englishSignMessages.commentCancel);
    expect(chip()).toContain(t.notes.notSaved);
    // The rail shows the notes here, so the sheet carries the chip alone.
    expect(host.querySelector('[data-note-card]')).toBeNull();
    pressUndo();
    expect(field().value).toBe('half a thought');
  });
});
