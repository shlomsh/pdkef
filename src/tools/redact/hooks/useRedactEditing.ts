import { useEffect } from 'preact/hooks';
import { uniqueId } from '#editor/model/ids.ts';
import { recordAction } from '#lib/telemetry/actionTrail.ts';
import { useEyedropper } from '#editor-ui/whiteout/pageSampling.ts';
import type { PercentBox } from '#editor-ui/whiteout/pageColor.ts';
import { pageColourChanges } from '../lib/unreadColour.ts';
import { blurBasisChanges, withBlurBasis, type MeasureBasis } from '../lib/blurBasis.ts';
import type { ElementUpdateKind } from '#editor/model/updateKind.ts';
import type { BlurStrength } from '#editor/model/blurStrength.ts';
import { isDeleteElement, type RedactElement } from '../lib/redactElements.ts';
import type { RedactAction, RedactState } from '../state/redactState.ts';
import { formatMessage } from '#lib/text/formatMessage.ts';
import { describeRedactUpdate } from '../lib/describeRedactUpdate.ts';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import { boxTypeName, englishRedactMessages, type RedactMessages } from '../messages.ts';
import useRedactCommands from './useRedactCommands.ts';
import useDeleteTool from './useDeleteTool.ts';
import useLinkedBoxes from './useLinkedBoxes.ts';
import useRedactUndo from './useRedactUndo.ts';
import useRedactDrawing from './useRedactDrawing.ts';
import type { RedactArming } from './useRedactArming.ts';
import useDeleteKeys from './useDeleteKeys.ts';

/**
 * The command path's label for an update: the box's own type in the shared voice.
 * @testSeam useRedactCommands.test.ts runs this real wrapper over the spied describeRedactUpdate.
 */
export const describeElementUpdate = (kind: ElementUpdateKind, element: { type: string }, t: RedactMessages = englishRedactMessages): string =>
  describeRedactUpdate(kind, element.type, t);

/**
 * Everything that changes the boxes: the command path every edit goes through,
 * the Delete tool, linked boxes, undo and redo (keyboard and the chip), colour
 * picks and the eyedropper, and drawing a box on a page.
 */
export default function useRedactEditing({ state, dispatch, setAnnouncement, fileBytes, pageWrapperRefs, samplePage, measureBasis, arming, onDrawn }: {
  state: RedactState;
  dispatch: (action: RedactAction) => void;
  setAnnouncement: (message: string) => void;
  fileBytes: ArrayBuffer | null;
  pageWrapperRefs: { current: (HTMLDivElement | null)[] };
  samplePage: (pageIndex: number, box: PercentBox) => string | null | undefined;
  measureBasis: MeasureBasis;
  arming: RedactArming;
  onDrawn: (id: string) => void;
}) {
  const t = useRedactMessages();
  const { elements } = state.edits;
  const { file, numPages, pdfDocument } = state.document;
  const { selectedBoxId } = state.selection;
  const { eyedropping } = state.tool;
  const { disarmTool, brushKind, rememberColor, rememberRecentColor, rememberBlurStrength } = arming;

  const { registerUndo, undoLast, redoLast, runUndoChip, clearUndoChip } = useRedactUndo({ state, dispatch });

  // RED-14: the one commit path every edit below goes through - one
  // EDIT_COMMITTED (elements, selection, history entry and revision change
  // together) and, for a removal, the undo chip.
  const plainCommands = useRedactCommands<RedactElement>({
    elements,
    commit: (commit) => dispatch({ type: 'EDIT_COMMITTED', ...commit }),
    registerUndo,
    describeUpdate: (kind, element) => describeElementUpdate(kind, element, t),
  });

  // Every new box comes through here, so a blur starts from the words it covers whichever way it was made.
  const commands: typeof plainCommands = {
    ...plainCommands,
    add: (additions, options) => plainCommands.add(additions.map((element) => withBlurBasis(element, measureBasis)), options),
  };

  const { handlePointerDown, commitDrawn, addStroke, drawingPreviewRef } = useRedactDrawing({
    state, dispatch, setAnnouncement, disarmTool, brushKind, samplePage, add: commands.add, onDrawn,
  });

  // RED-14: the Delete tool's own state and marking, moved out wholesale -
  // this island still renders DeleteLift/DeletableObjectOverlay, reading
  // everything else from the hook.
  const deleteTool = useDeleteTool({
    elements,
    file,
    fileBytes,
    pdfDocument,
    pageWrapperRefs,
    add: commands.add,
    announce: setAnnouncement,
    disarmTool,
    deleteArmed: state.tool.activeStyle === 'delete',
    onDeleted: onDrawn,
    onPicturesOnly: () => dispatch({ type: 'PICTURES_ONLY_DETECTED' }),
  });

  const deleteElement = (id: string) => {
    const el = elements.find(e => e.id === id);
    if (!el) return;
    commands.remove(new Set([id]), {
      type: 'DELETE_ELEMENT', description: formatMessage(t.removedBox, { type: boxTypeName(el.type, t) }), pageIndex: el.pageIndex, chipMessage: formatMessage(t.removedBox, { type: boxTypeName(el.type, t) }),
    });
    recordAction('delete_mark');
  };

  // RED-14: every edit that can fan out to a linked box's repeat group or
  // find set - updateElement, duplicateElement, unlinkFromGroup,
  // removeLinked, clearPage/clearPageOptions, repeatOnEveryPage - lives in
  // useLinkedBoxes.ts now. `select` mirrors what duplicateElement itself
  // used to do: sets both the sticky selection and the hover target to the
  // box it just created.
  const linkedBoxes = useLinkedBoxes<RedactElement>({
    elements,
    numPages,
    uniqueId,
    commands,
    select: (id) => dispatch({ type: 'BOX_SELECTED', id }),
    derive: (element, changes) => (isDeleteElement(element) ? {} : {
      ...pageColourChanges(element, changes as Partial<typeof element>, samplePage),
      ...blurBasisChanges(element, changes as Partial<typeof element>, measureBasis),
    }),
  });
  const { unlinkFromGroup, clearPageOptions } = linkedBoxes;
  // The trail names what the edit was: a patch that reaches width or height is a resize, one that
  // only moves left/top is a move, anything else (colour, strength) a style edit. Names only.
  const updateElement = (id: string, changes: Partial<RedactElement>) => {
    linkedBoxes.updateElement(id, changes);
    recordAction('width' in changes || 'height' in changes ? 'resize_mark' : 'left' in changes || 'top' in changes ? 'move_mark' : 'edit_mark');
  };
  const duplicateElement = (id: string) => { linkedBoxes.duplicateElement(id); recordAction('place_mark'); };
  const repeatOnEveryPage = (id: string) => { linkedBoxes.repeatOnEveryPage(id); recordAction('place_mark'); };
  const removeLinked = (id: string, kind: Parameters<typeof linkedBoxes.removeLinked>[1]) => { linkedBoxes.removeLinked(id, kind); recordAction('delete_mark'); };
  const clearPage = (pageIndex: number) => { linkedBoxes.clearPage(pageIndex); recordAction('delete_mark'); };
  const keepOnlyThis = (id: string) => { linkedBoxes.keepOnlyThis(id); recordAction('delete_mark'); };

  // RED-51: a picked colour stops the box following the page and is remembered
  // like any choice; an automatic sample never goes through rememberColor.
  const pickColor = (id: string, color: string) => {
    updateElement(id, { color, colorMode: 'custom' });
    rememberColor(color);
    rememberRecentColor(color);
  };
  const matchPage = (id: string) => updateElement(id, { colorMode: 'auto' });
  const pickBrushColor = (color: string) => {
    rememberColor(color);
    rememberRecentColor(color);
  };

  // Two pipettes, one active at a time: the brush's, or the selected whiteout's.
  const selectedEl = elements.find((el) => el.id === selectedBoxId);
  const hasBrushTarget = brushKind === 'whiteout';
  const selectedWhiteoutId = selectedEl && (selectedEl.type === 'whiteout' || selectedEl.type === 'whiteoutStroke') ? selectedEl.id : null;
  useEyedropper(
    (eyedropping === 'brush' && hasBrushTarget) || (eyedropping === 'box' && selectedWhiteoutId !== null),
    (color) => (eyedropping === 'box' && selectedWhiteoutId !== null ? pickColor(selectedWhiteoutId, color) : pickBrushColor(color)),
    () => dispatch({ type: 'EYEDROPPER_STOPPED' }),
    '.redact-draw-area',
  );
  useEffect(() => {
    dispatch({ type: 'EYEDROPPER_STOPPED' });
  }, [hasBrushTarget, selectedWhiteoutId]);

  // Passed to RedactBoxToolbar for blur boxes: applies the strength and
  // remembers it, as pickColor above does for a whiteout's chosen colour.
  const changeBlurStrength = (id: string, strength: BlurStrength) => {
    updateElement(id, { strength });
    rememberBlurStrength(strength);
  };

  // With Delete on already, its button turns it off, as ever. Straight after a drawing it is the next tool, not the new box's bin (PDK-188).
  const removeSelected = selectedEl && state.tool.activeStyle !== 'delete' ? () => deleteElement(selectedEl.id) : undefined;
  useDeleteKeys(removeSelected);

  return {
    removeSelected: state.selection.byDrawing ? undefined : removeSelected, commands, deleteTool, handlePointerDown, commitDrawn, addStroke, drawingPreviewRef, deleteElement, updateElement,
    duplicateElement, repeatOnEveryPage, removeLinked, clearPage, keepOnlyThis, unlinkFromGroup, clearPageOptions,
    undoLast, redoLast, runUndoChip, clearUndoChip, pickColor, pickBrushColor, matchPage, changeBlurStrength,
  };
}

export type RedactEditing = ReturnType<typeof useRedactEditing>;
