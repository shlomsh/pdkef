import { useCallback, useMemo } from 'preact/hooks';
import { DEFAULT_FONT_FAMILY, DEFAULT_FONT_SIZE_PT } from '#editor/model/signGeometry.js';
import { recordAction } from '#lib/telemetry/actionTrail.ts';
import { formatMessage } from '#lib/text/formatMessage.ts';
import type { EditorElement, EditorElementPatch, TextElement, WhiteoutElement } from '#editor/model/editorModel.ts';
import type { HistoryLogger } from '#editor/model/actionHistory.ts';
import { captureAddedElement, captureElementSnapshots } from '#editor/model/actionHistory.ts';
import { createUpdateEntry } from '#editor/model/updateKind.ts';
import { uniqueId } from '#editor/model/ids.ts';
import { deletedWith } from '#editor/model/elementsReducer.ts';
import { signElementTypeLabel, signUpdateDescription } from '#editor/registry/signLabels.ts';
import type { SignMessages } from '#editor/registry/messages.ts';
import { formatDate, isDateFormatId } from '#editor/text/dateFormat.ts';
import { autoColorChanges, followsPage } from '#editor-ui/whiteout/pageColor.ts';
import type { useSignTool } from '../components/SignToolContext.tsx';
import type { PdfWorkspaceProps } from '../components/pdfWorkspaceProps.ts';
import { chooseStyle } from '../lib/chooseStyle.ts';
import { topKeepingInkCentre } from '../lib/combPlacement.ts';
import { samplePageColor } from '../lib/whiteoutPageColor.ts';

/**
 * Which action an element patch is, by its keys alone (DEBT-31): a position-only patch is a move, a
 * size or line-endpoint patch a resize, anything else (text, font, colour, format) an edit.
 */
const MOVE_KEYS = new Set(['left', 'top']);
function editActionOf(fields: object): 'move_mark' | 'resize_mark' | 'edit_mark' {
  const keys = Object.keys(fields);
  if (keys.length > 0 && keys.every((k) => MOVE_KEYS.has(k))) return 'move_mark';
  if (keys.some((k) => k === 'width' || k === 'height' || k === 'x2' || k === 'y2')) return 'resize_mark';
  return 'edit_mark';
}

/**
 * SIGN-39: a font change is committed in updateElement, the one choke point every UX
 * path (toolbar font picker, phone bottom sheet's Done, fill mode) shares,
 * so re-topping it there covers all of them without duplicating the call.
 * A preview (ElementToolbar's onPreviewFont) never reaches that function -
 * it only sets DraggableWrapper's local previewFontFamily for rendering -
 * so reverting a preview never touched top in the first place.
 */
function retopOnFontChange(
  element: EditorElement | undefined,
  changes: EditorElementPatch,
  pageSizeOf: PdfWorkspaceProps['turned']['pageSizeOf'],
): EditorElementPatch {
  if (element?.type !== 'text') return changes;
  const { fontFamily } = changes as EditorElementPatch<TextElement>;
  if (typeof fontFamily !== 'string' || fontFamily === element.fontFamily) return changes;
  return {
    ...changes,
    top: topKeepingInkCentre(element.top, {
      fontSize: element.fontSize ?? DEFAULT_FONT_SIZE_PT,
      pageHeightPoints: pageSizeOf(element.pageIndex).height,
      fromFamily: element.fontFamily ?? DEFAULT_FONT_FAMILY,
      toFamily: fontFamily,
      text: element.text,
    }),
  };
}

interface ElementActionsInput extends Pick<PdfWorkspaceProps['turned'], 'pageSizeOf'> {
  elements: EditorElement[];
  editingElementId: string | null;
  dispatch: ReturnType<typeof useSignTool>['dispatch'];
  t: SignMessages;
  logAction: HistoryLogger<EditorElement>;
  setAnnouncement: PdfWorkspaceProps['announce'];
}

/** What the workspace does to elements: change, delete, select, edit, duplicate, clear a page. */
export function useElementActions({
  elements, editingElementId, dispatch, t, pageSizeOf, logAction, setAnnouncement,
}: ElementActionsInput) {
  // --- Stable element mutation callbacks (hoisted out of the map loop) ---
  // Hoisted so drawing the pages does not allocate a closure per element; several
  // of these depend on `elements` and so change identity when it does.

  // A new id per text edit session, so a session's typing is one Undo step.
  const editSession = useMemo(() => uniqueId(), [editingElementId]);

  // Every move, resize, style change and keystroke passes through here; one
  // gesture commits once (src/lib/gestures/controller.ts), typing groups by
  // edit session, pushCommand folds bursts.
  const updateElement = useCallback((id: string, changes: EditorElementPatch) => {
    const element = elements.find((e) => e.id === id);
    const patch = retopOnFontChange(element, changes, pageSizeOf);
    // An auto whiteout re-samples the page when it moves or resizes, or when Auto is
    // tapped: the colour joins this same update, so it is one history entry.
    const followed = element ? autoColorChanges(element as WhiteoutElement, patch as Partial<WhiteoutElement>, samplePageColor) : {};
    const withColor = { ...patch, ...followed };
    dispatch({ type: 'UPDATE_ELEMENT', payload: { id, changes: withColor } });
    const entry = element && createUpdateEntry(
      element,
      withColor as Partial<EditorElement>,
      (kind) => signUpdateDescription(t, kind, element.type),
      editingElementId === id ? editSession : undefined,
    );
    if (entry) dispatch({ type: 'ADD_ACTION_HISTORY', payload: entry });
  }, [dispatch, elements, editingElementId, editSession, t, pageSizeOf]);

  const deleteElement = useCallback((id: string) => {
    const el = elements.find(e => e.id === id);
    const snapshots = captureElementSnapshots(elements, deletedWith(id));
    dispatch({ type: 'DELETE_ELEMENT', payload: id });
    dispatch({ type: 'SET_ACTIVE_ELEMENT_ID', payload: null });
    if (el) logAction('delete', 'DELETE_ELEMENT', el.pageIndex, formatMessage(t.deletedElementDescriptionTemplate, { label: signElementTypeLabel(t, el.type) }), snapshots);
    recordAction('delete_mark');
    setAnnouncement(t.removedElement);
  }, [dispatch, setAnnouncement, elements, logAction, t]);

  // Factory: returns a stable onChange handler for DraggableWrapper / TextNode.
  // Defined with useCallback so the factory reference is stable; the returned
  // function closes over the element id captured at call time.
  const makeOnChange = useCallback((id: string) => (fields: EditorElementPatch) => {
    const element = elements.find(e => e.id === id);
    // Typing over a placed date field's own text detaches it from the format
    // control (ElementToolbar's cycle button reads dateFormatId/dateValue) -
    // otherwise a later click on that control would silently discard whatever
    // was retyped. Only a plain text write does this; the cycle action itself
    // always sends dateFormatId alongside text, so it passes through.
    const patch = (element?.type === 'text' && isDateFormatId(element.dateFormatId) && element.dateValue
      && !('dateFormatId' in fields) && 'text' in fields && fields.text !== undefined
      && fields.text !== formatDate(element.dateValue, element.dateFormatId))
      ? { ...fields, dateFormatId: undefined, dateValue: undefined }
      : fields;
    updateElement(id, patch);
    // SIGN-33: whatever the person sets on an element (colour, font, A-/A+ or
    // a resize drag, direction, alignment, bold, italic, date format, mark
    // mark and size, line thickness, whiteout colour, signature width) becomes
    // this document's carried style, so the next element starts in it. A
    // placement's own fit-shrink never comes through here, so it never
    // carries. SIGN-35: the same explicit change also writes the app-wide
    // style, so a new document starts from it too - see chooseStyle.ts.
    if (element) chooseStyle(element, fields, dispatch);
    recordAction(editActionOf(fields));
  }, [updateElement, elements, dispatch]);

  const makeOnSelect = useCallback((id: string) => (e: Event) => {
    e.stopPropagation();
    dispatch({ type: 'SET_ACTIVE_ELEMENT_ID', payload: id });
  }, [dispatch]);

  // Opening an edit session selects first, so the reducer's guard (editing must
  // match the selection) holds even when the double-click lands on an element
  // that was not the selected one.
  const makeOnBeginEdit = useCallback((id: string) => () => {
    dispatch({ type: 'SET_ACTIVE_ELEMENT_ID', payload: id });
    dispatch({ type: 'SET_EDITING_ELEMENT_ID', payload: id });
  }, [dispatch]);

  const cloneElement = useCallback((original: EditorElement) => {
    // A copy of an auto whiteout sits somewhere else on the page, so it matches what is there.
    const sampled = original.type === 'whiteout' && followsPage(original) ? samplePageColor(original.pageIndex, original) : null;
    const cloneInfo = sampled ? { ...original, color: sampled } : original;
    dispatch({ type: 'ADD_ELEMENT', payload: cloneInfo });
    dispatch({ type: 'SET_ACTIVE_ELEMENT_ID', payload: cloneInfo.id });
    logAction('add', 'DUPLICATE_ELEMENT', cloneInfo.pageIndex, formatMessage(t.duplicatedElementDescriptionTemplate, { label: signElementTypeLabel(t, cloneInfo.type) }), [captureAddedElement(cloneInfo, elements.length)]);
    recordAction('place_mark');
  }, [dispatch, elements.length, logAction, t]);

  // "Clear page" (the page header, same action the Redact editor has): removes
  // one page's annotations and leaves every other page alone. Logged with the
  // removed elements and original indexes as one command, so it restores the
  // whole page atomically without changing layer order.
  const clearPage = useCallback((pageIndex: number) => {
    const removed = elements.filter(el => el.pageIndex === pageIndex);
    if (removed.length === 0) return;
    const snapshots = captureElementSnapshots(elements, (element) => element.pageIndex === pageIndex);
    dispatch({ type: 'CLEAR_PAGE', payload: pageIndex });
    logAction(
      'delete',
      'CLEAR_PAGE',
      pageIndex,
      formatMessage(removed.length === 1 ? t.clearedPageDescriptionOne : t.clearedPageDescriptionOther, { count: removed.length, page: pageIndex + 1 }),
      snapshots
    );
    recordAction('delete_mark');
    setAnnouncement(formatMessage(t.clearedPageAnnouncementTemplate, { page: pageIndex + 1 }));
  }, [elements, dispatch, logAction, setAnnouncement, t]);

  return { deleteElement, makeOnChange, makeOnSelect, makeOnBeginEdit, cloneElement, clearPage };
}
