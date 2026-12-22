/**
 * Fill mode (PDK-208): the text being typed into an empty field, kept in the document.
 *
 * Autosave, Download, Share and the hand-offs all read the document's elements, so text that
 * waited in the field's own input until it was left was missing from every one of them. The
 * element is added at the first letter and follows every letter after it, while the slot's input
 * stays on screen untouched (LiveSlot): swapping it mid-typing would drop the iPhone keyboard.
 * Leaving the field only ends the typing, so it cannot add a second copy.
 *
 * The whole field is one Undo step (historyStack.ts folds the typing into the placement, by the
 * element's id as `group`), and emptying it removes the element and the step together. What the
 * typing decides, the direction and a font the script needed, stays with the document through
 * `chooseStyle`, exactly as in a placed text box.
 */
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { captureAddedElement, createActionEntry } from '#editor/model/actionHistory.ts';
import type { EditorElement, TextElement } from '#editor/model/editorModel.ts';
import { createElementId } from '#editor/model/ids.ts';
import { createUpdateEntry } from '#editor/model/updateKind.ts';
import type { SignMessages } from '#editor/registry/messages.ts';
import { signUpdateDescription } from '#editor/registry/signLabels.ts';
import { recordAction } from '#lib/telemetry/actionTrail.ts';
import type { SignToolAction } from '../../components/SignToolContext.tsx';
import { chooseStyle } from '../../lib/chooseStyle.ts';
import { clearFillInput } from '../../lib/fill/fillDom.ts';
import type { FillSlot, LiveSlot } from '../../lib/fill/fillTypes.ts';
import { elementForSlot, typedSlotElement, type SlotElementBase } from '../../lib/fill/slotElement.ts';

interface UseSlotTypingOptions {
  elements: EditorElement[];
  dispatch: (action: SignToolAction) => void;
  /** What elementForSlot needs beyond the slot and its text, from the document as it is now. */
  baseOf: (slot: FillSlot, id: string) => SlotElementBase;
  /** Neither the document nor the person has a text size yet, so this field's own becomes it (SIGN-35). */
  seedsSize: boolean;
  /** Text is the armed tool: a field filled is its one placement (SIGN-45), a locked one stays armed. */
  textArmed: boolean;
  messages: SignMessages;
}

/** One field's typing: the base it started from, and the element as the document last got it. */
interface Typing {
  slotKey: string;
  base: SlotElementBase;
  element: TextElement;
  /** This typing gave the document its text size; a field emptied again takes it back. */
  seeded: boolean;
}

interface SlotTyping {
  /** The slot being typed into, for documentFillItems. */
  live: LiveSlot | null;
  /** The element a slot is, or would be, with `text` in it: what FieldSlot draws itself from. */
  slotElementOf: (slot: FillSlot, text: string) => TextElement;
  typeInSlot: (slot: FillSlot, text: string) => void;
  leaveSlot: (slot: FillSlot, text: string) => void;
}

export function useSlotTyping({ elements, dispatch, baseOf, seedsSize, textArmed, messages: t }: UseSlotTypingOptions): SlotTyping {
  // A ref as well as state: a letter and the blur after it can arrive before a render.
  const typingRef = useRef<Typing | null>(null);
  const [live, setLive] = useState<LiveSlot | null>(null);
  const typingIn = (slot: FillSlot) => (typingRef.current?.slotKey === slot.key ? typingRef.current : null);

  const end = () => {
    typingRef.current = null;
    setLive(null);
  };

  /** The typing came to nothing, so the size it gave the document goes with it. */
  const takeBack = ({ seeded }: Typing) => {
    end();
    if (seeded) dispatch({ type: 'SET_CARRIED', payload: { fontSize: undefined } });
  };

  // The base stays the one the typing started from, so nothing it changes on the way can move the text.
  const slotElementOf = (slot: FillSlot, text: string) =>
    elementForSlot(slot, text, typingIn(slot)?.base ?? baseOf(slot, 'fill-slot-preview'));

  const start = (slot: FillSlot, text: string) => {
    const { element, change, base } = typedSlotElement(slot, text, baseOf(slot, createElementId()));
    typingRef.current = { slotKey: slot.key, base, element, seeded: seedsSize };
    setLive({ slotKey: slot.key, elementId: element.id });
    dispatch({ type: 'ADD_ELEMENT', payload: element });
    dispatch({
      type: 'ADD_ACTION_HISTORY',
      payload: createActionEntry<EditorElement>({
        operation: 'add', type: 'ADD_TEXT', pageIndex: slot.pageIndex, description: t.addedTextBoxDescription,
        elements: [captureAddedElement<EditorElement>(element, elements.length)], group: element.id,
      }),
    });
    // Like a tap, the first placement seeds only the size: seeding is not choosing, so never the font.
    // Now and not on leaving, which would be one more edit and drop a file already prepared for Share.
    if (seedsSize) dispatch({ type: 'SET_CARRIED', payload: { fontSize: element.fontSize } });
    chooseStyle(element, change, dispatch);
  };

  const follow = (typing: Typing, slot: FillSlot, text: string) => {
    const { element, change, base } = typedSlotElement(slot, text, typing.base);
    const entry = createUpdateEntry<EditorElement>(typing.element, element, (kind) => signUpdateDescription(t, kind, 'text'), element.id);
    typingRef.current = { ...typing, base, element };
    dispatch({ type: 'UPDATE_ELEMENT', payload: { id: element.id, changes: element } });
    if (entry) dispatch({ type: 'ADD_ACTION_HISTORY', payload: entry });
    chooseStyle(element, change, dispatch);
  };

  const empty = (typing: Typing) => {
    const { element } = typing;
    takeBack(typing);
    dispatch({ type: 'DELETE_ELEMENT', payload: element.id });
    dispatch({
      type: 'ADD_ACTION_HISTORY',
      payload: createActionEntry<EditorElement>({
        operation: 'delete', type: 'DELETE_ELEMENT', pageIndex: element.pageIndex, description: t.removedElement,
        elements: [captureAddedElement<EditorElement>(element, elements.length)], group: element.id,
      }),
    });
  };

  const typeInSlot = (slot: FillSlot, text: string) => {
    const typing = typingIn(slot);
    if (typing?.element.text === text) return;
    if (!text) { if (typing) empty(typing); return; }
    if (typing) follow(typing, slot, text);
    else start(slot, text);
  };

  const leaveSlot = (slot: FillSlot, text: string) => {
    typeInSlot(slot, text); // whatever changed without an input event of its own
    if (!typingIn(slot)) return;
    if (textArmed) dispatch({ type: 'DISARM_TOOL' });
    recordAction('fill_field');
    end();
  };

  // Something else took the element out of the document while the field still had focus (Undo, Clear
  // page): the field empties with it, rather than showing text that is no longer in the file.
  useLayoutEffect(() => {
    const typing = typingRef.current;
    if (!typing || !live || elements.some((element) => element.id === typing.element.id)) return;
    takeBack(typing);
    clearFillInput(typing.slotKey);
  }, [elements]);

  return { live, slotElementOf, typeInSlot, leaveSlot };
}
