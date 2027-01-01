/**
 * SNG-08: the one owner of Redact's island state. Pure: no React, no DOM, no
 * pdf.js calls (the pdf.js document is only held here, typed, never touched).
 *
 * Every transition the island performs is an action named for what happened,
 * and setters that always changed together are one action, so no render can
 * see half of a transition.
 *
 * Deliberately NOT here (see PdfRedactTool.tsx):
 *   - anything that moves during a gesture: the drawing preview's geometry is
 *     written to the DOM by the gesture controller (golden rule). Only the
 *     start (`DRAW_STARTED`) and the end (`DRAW_ENDED`) of a draw reach state.
 *   - refs: file bytes, load ids and controllers, the rendered-page set, the
 *     undo chip's timer, the export run's ticket.
 *   - Find (`useFind`), the Delete tool (`useDeleteTool`), Peek (`usePeekAll`)
 *     and the Share bytes (`usePdfShare`), which keep their own hooks.
 */
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { formatMessage } from '#lib/text/formatMessage.ts';
import {
  applyHistoryEntries,
  removedPlaces,
  revertHistoryEntries,
  type ActionHistoryEntry,
  type HistoryElement,
  type HistoryPlace,
  type PlaceHistoryEntry,
} from '#editor/model/actionHistory.ts';
import { pushCommand, redoStep, revertCommands, type HistoryStack } from '#editor/model/historyStack.ts';
import type { BlurStrength } from '#editor/model/blurStrength.ts';
import type { DocumentStyle } from '#editor/model/documentStyle.ts';
import type { RedactToolType } from '#editor/model/editorModel.ts';
import type { PlainAction } from '../lib/plainActions.ts';
import type { BrushSettings } from '../components/BrushControls.tsx';
import type { FinishPhase } from '../lib/finishState.ts';
import { isCover, type RedactElement } from '../lib/redactElements.ts';
import { hasUnreadColour } from '../lib/unreadColour.ts';
import type { DetailEdit, DetailEdits } from '../lib/documentTraces.js';
import { placesAfter, quietAfter, type PlacesWalk, type PlacesWalkAction } from '../lib/placesWalk.ts';
import { askAfter, type SaveAsking } from '../lib/saveAsk.ts';
import { isSaving, NOTHING_SAVED, saveAfter, type SaveAction, type SaveStep } from '../lib/saveStep.ts';

/** The document's own story. Saving it is `save`'s, and an editor stays an editor meanwhile. */
export type RedactStatus = 'idle' | 'loading' | 'editing' | 'error';

type DrawnRedactTool = Exclude<RedactToolType, 'delete'>;

/** The box being drawn. Set when the press lands, cleared on release or cancel. */
export interface RedactDrawing {
  pageIndex: number;
  startX: number;
  startY: number;
  type: DrawnRedactTool;
  color?: string;
  strength?: BlurStrength;
}

/** The five-second Undo chip (Redact design-review finding #3). */
export interface RedactUndoChip {
  message: string;
  entryId: string;
  extra?: { label: string; onSelect: () => void };
}

export interface RedactState {
  document: {
    file: File | null;
    numPages: number;
    pdfDocument: PDFDocumentProxy | null;
    status: RedactStatus;
    showWelcomeTip: boolean;
    /** RED-45: reopened with its work, said quietly until the first edit. */
    restoredWithWork: boolean;
    /** pdf-lib cannot parse this file (found when a read of it fails): it can only be saved as pictures. */
    picturesOnly: boolean;
    /** The person agreed to that, at open. */
    picturesOnlyAccepted: boolean;
  };
  edits: {
    elements: RedactElement[];
    history: HistoryStack<RedactElement>;
    /** Advances on every real document operation. */
    documentRevision: number;
    /** The revision a load or restore captured; draft saving is dirty past it. */
    draftBaselineRevision: number;
    /** The `documentRevision` a copy was last taken at; null when none was, since the file opened. */
    takenRevision: number | null;
    undoAction: RedactUndoChip | null;
    /** RED-59: the person's edits to the file's details, by detail id. Rides in the draft's `extra.details`. */
    details: DetailEdits;
  };
  tool: {
    activeStyle: RedactToolType | null;
    toolLocked: boolean;
    activeColor: string;
    activeBlurStrength: BlurStrength;
    /** Only what this document's owner explicitly chose (it rides in the draft). */
    carried: Partial<DocumentStyle> | undefined;
    brush: BrushSettings;
    eyedropping: 'brush' | 'box' | null;
    drawingState: RedactDrawing | null;
  };
  selection: {
    /** Hover / touch target: shows a box's delete and resize controls. */
    activeBoxId: string | null;
    /** The sticky, click-set selection (its colour-picker toolbar). */
    selectedBoxId: string | null;
    /** Selected by being drawn, not picked: the toolbar's Delete is then still the tool, not this box's bin (PDK-188). */
    byDrawing?: boolean;
  };
  /** PDK-227: the note about the same words elsewhere, under the box just drawn; null when there is none. */
  places: PlacesWalk | null;
  /** The places left as they are in this file, for when the note is picked up again. */
  skippedPlaces: readonly string[];
  /** The boxes the note was closed at, which do not bring it back. */
  quietPlaces: readonly string[];
  /** PDK-186: the save waiting for the person's word about the places left; null when none is. */
  asking: SaveAsking | null;
  /** Where the save is: making a copy, checking it, waiting for the person's answer, saved (saveStep.ts). */
  save: SaveStep;
  /** The last try to open the copy in another tool failed. */
  handoffFailed: boolean;
  view: {
    isFullscreen: boolean;
    isPseudoFullscreen: boolean;
    /** The polite live region's text. */
    announcement: string;
  };
}

/** Read once from the person's preferences by the island; this module never reads storage. */
export interface RedactInitialValues {
  activeColor: string;
  activeBlurStrength: BlurStrength;
  brush: BrushSettings;
}

export function initialRedactState(init: RedactInitialValues): RedactState {
  return {
    document: {
      file: null,
      numPages: 0,
      pdfDocument: null,
      status: 'idle',
      showWelcomeTip: true,
      restoredWithWork: false,
      picturesOnly: false,
      picturesOnlyAccepted: false,
    },
    edits: {
      elements: [],
      history: { past: [], future: [] },
      documentRevision: 0,
      draftBaselineRevision: 0,
      takenRevision: null,
      undoAction: null,
      details: {},
    },
    tool: {
      activeStyle: null,
      toolLocked: false,
      activeColor: init.activeColor,
      activeBlurStrength: init.activeBlurStrength,
      carried: undefined,
      brush: init.brush,
      eyedropping: null,
      drawingState: null,
    },
    selection: { activeBoxId: null, selectedBoxId: null },
    places: null,
    skippedPlaces: [],
    quietPlaces: [],
    asking: null,
    save: NOTHING_SAVED,
    handoffFailed: false,
    view: { isFullscreen: false, isPseudoFullscreen: false, announcement: '' },
  };
}

/** What one edit does to `elements`. */
export type ElementEdit<T> =
  | { kind: 'add'; additions: readonly T[] }
  | { kind: 'remove'; ids: ReadonlySet<string> }
  | { kind: 'update'; changesById: ReadonlyMap<string, Partial<T>> };

/** One edit, whole: the change to the elements plus the history entry that undoes it (null: none logged). */
export interface EditCommit<T extends HistoryElement> {
  edit: ElementEdit<T>;
  entry: ActionHistoryEntry<T> | null;
}

export type RedactAction =
  // Loading a file
  | {
      type: 'FILE_INITIALIZED';
      file: File;
      /** Opened from a restored draft rather than picked. */
      restored: boolean;
      elements: RedactElement[];
      /** The restored past; a restored draft never has a redoable future. */
      past: ActionHistoryEntry<RedactElement>[];
      carried: Partial<DocumentStyle> | undefined;
      /** Restored detail edits; absent starts empty. */
      details?: DetailEdits;
      /** PDK-186: places skipped before; absent starts with none. */
      skipped?: readonly string[];
      brush: BrushSettings;
      activeColor: string;
      activeBlurStrength: BlurStrength;
    }
  | { type: 'FILE_LOAD_STARTED' }
  | { type: 'PICTURES_ONLY_DETECTED' }
  | { type: 'PICTURES_ONLY_ACCEPTED' }
  | { type: 'DOCUMENT_READY'; pdfDocument: PDFDocumentProxy; numPages: number }
  | { type: 'FILE_LOADED' }
  | { type: 'FILE_LOAD_FAILED' }
  // Edits
  | ({ type: 'EDIT_COMMITTED' } & EditCommit<RedactElement>)
  /** Colours read from their page for whiteouts placed before it was drawn (unreadColour.ts), by element id. */
  | { type: 'COLOURS_READ'; colours: ReadonlyMap<string, string> }
  | { type: 'PLACE_REMOVED'; entry: PlaceHistoryEntry }
  | { type: 'DETAIL_EDITED'; id: string; edit: DetailEdit }
  | { type: 'DETAIL_RESTORED'; id: string }
  | { type: 'DETAILS_COMMITTED' }
  /** `announceTemplate` is the tool's "Undid: {description}" wording; without one the announcement is the description alone. */
  | { type: 'UNDO'; entryId?: string; announceTemplate?: string }
  | { type: 'REDO'; announceTemplate?: string }
  | { type: 'UNDO_CHIP_SHOWN'; message: string; entryId: string; extra?: RedactUndoChip['extra'] }
  | { type: 'UNDO_CHIP_DISMISSED' }
  // Tool
  | { type: 'TOOL_ARMED'; tool: RedactToolType; locked: boolean }
  | { type: 'TOOL_DISARMED' }
  | { type: 'PLACEMENT_COMMITTED' }
  | { type: 'COLOR_CHOSEN'; color: string }
  | { type: 'BLUR_STRENGTH_CHOSEN'; strength: BlurStrength }
  | { type: 'BRUSH_CHOSEN'; brush: BrushSettings; carriedPatch: Partial<DocumentStyle> }
  | { type: 'EYEDROPPER_TOGGLED'; target: 'brush' | 'box' }
  | { type: 'EYEDROPPER_STOPPED' }
  | { type: 'DRAW_STARTED'; drawing: RedactDrawing }
  | { type: 'DRAW_ENDED' }
  /** The person did something that changes nothing here, for the action log alone (plainActions.ts). */
  | { type: 'NOTED'; did: PlainAction }
  // Selection
  | { type: 'BOX_HOVERED'; id: string }
  | { type: 'BOX_UNHOVERED'; id: string }
  | { type: 'BOX_SELECTED'; id: string }
  | { type: 'SELECTION_CLEARED' }
  | { type: 'ESCAPED' }
  | PlacesWalkAction
  // Exporting and what follows it
  | SaveAction
  | { type: 'HANDOFF_STARTED' }
  | { type: 'HANDOFF_FAILED' }
  // The question before a save (saveAsk.ts), and the places it lets go as they are
  | { type: 'SAVE_ASKED'; asking: SaveAsking }
  | { type: 'SAVE_ASK_CLOSED' }
  | { type: 'PLACES_LET_GO'; ids: readonly string[] }
  // View
  | { type: 'FULLSCREEN_CHANGED'; active: boolean }
  | { type: 'PSEUDO_FULLSCREEN_CHANGED'; active: boolean }
  | { type: 'ANNOUNCED'; message: string };

// ---- selectors ---------------------------------------------------------

/** The brush is Blur or Whiteout armed in brush mode, and nothing else. */
export function brushKindOf(state: RedactState): 'blur' | 'whiteout' | null {
  const { brush, activeStyle } = state.tool;
  return brush.mode === 'brush' && (activeStyle === 'blur' || activeStyle === 'whiteout') ? activeStyle : null;
}

/** Edited since the load or restore that set the baseline: draft saving is wanted. */
export function isDirty(state: RedactState): boolean {
  return state.edits.documentRevision !== state.edits.draftBaselineRevision;
}

/** Work that no copy has: made here or brought back, and not taken since its last change. A copy only made, as for a share, is not taken. */
export function hasUnsavedWork({ edits }: RedactState): boolean {
  return edits.takenRevision !== edits.documentRevision
    && (edits.elements.length > 0 || Object.keys(edits.details).length > 0 || removedPlaces(edits.history.past).length > 0);
}

/** The quiet "your work is back" note, until the first edit. */
export function restoredNoteVisible(state: RedactState): boolean {
  return state.document.restoredWithWork && !isDirty(state);
}

/** RED-60: the places "Remove it" took out, in order; every export replays them. */
export const selectDetailEdits = (state: RedactState): DetailEdits => state.edits.details;

export const selectRemovedPlaces = (state: RedactState): HistoryPlace[] => removedPlaces(state.edits.history.past);

export function canRedo(state: RedactState): boolean {
  return state.edits.history.future.length > 0;
}

export function isFullscreenActive(state: RedactState): boolean {
  return state.view.isFullscreen || state.view.isPseudoFullscreen;
}

/** RED-36: where the finish row is in its story. */
export function finishPhaseOf({ save, edits }: RedactState): FinishPhase {
  switch (save.at) {
    case 'making': return 'exporting';
    case 'checking': case 'held': case 'saved': case 'cancelled': return save.at;
    default: return edits.elements.length === 0 ? 'empty' : 'ready';
  }
}

// ---- reducer -----------------------------------------------------------

function applyEdit(elements: RedactElement[], edit: ElementEdit<RedactElement>): RedactElement[] {
  switch (edit.kind) {
    case 'add':
      return [...elements, ...edit.additions];
    case 'remove':
      return elements.filter((el) => !edit.ids.has(el.id));
    case 'update':
      return elements.map((el) => {
        const changes = edit.changesById.get(el.id);
        return changes ? ({ ...el, ...changes } as RedactElement) : el;
      });
  }
}

/** Drops a selection id that no longer names an element. */
function keepIfAlive(id: string | null, alive: ReadonlySet<string>): string | null {
  return id && !alive.has(id) ? null : id;
}

function selectionSurviving(state: RedactState, elements: RedactElement[]): RedactState['selection'] {
  const alive = new Set(elements.map((el) => el.id));
  const activeBoxId = keepIfAlive(state.selection.activeBoxId, alive);
  const selectedBoxId = keepIfAlive(state.selection.selectedBoxId, alive);
  if (activeBoxId === state.selection.activeBoxId && selectedBoxId === state.selection.selectedBoxId) return state.selection;
  return { activeBoxId, selectedBoxId };
}

/** The live-region line for an undo or redo: the tool's template with the command's description in it. */
function announcedWith(template: string | undefined, description: string): string {
  return template ? formatMessage(template, { description }) : description;
}

function withDocument(state: RedactState, patch: Partial<RedactState['document']>): RedactState {
  return { ...state, document: { ...state.document, ...patch } };
}
function withEdits(state: RedactState, patch: Partial<RedactState['edits']>): RedactState {
  return { ...state, edits: { ...state.edits, ...patch } };
}
function withTool(state: RedactState, patch: Partial<RedactState['tool']>): RedactState {
  return { ...state, tool: { ...state.tool, ...patch } };
}
function withView(state: RedactState, patch: Partial<RedactState['view']>): RedactState {
  return { ...state, view: { ...state.view, ...patch } };
}

const NO_SELECTION: RedactState['selection'] = { activeBoxId: null, selectedBoxId: null };

/** Disarms; a locked tool is kept by `PLACEMENT_COMMITTED`, not by this. */
function disarmed(state: RedactState): RedactState {
  const { activeStyle, toolLocked } = state.tool;
  if (activeStyle === null && !toolLocked) return state;
  return withTool(state, { activeStyle: null, toolLocked: false });
}

function selectionCleared(state: RedactState): RedactState {
  const { activeBoxId, selectedBoxId } = state.selection;
  if (activeBoxId === null && selectedBoxId === null) return state;
  return { ...state, selection: NO_SELECTION };
}

/** An Undo that reverts the entry the chip names makes the chip stale; a different entry leaves it. */
function chipAfterUndo(state: RedactState, revertedIds: readonly string[]): RedactState['edits']['undoAction'] {
  const chip = state.edits.undoAction;
  return chip && revertedIds.includes(chip.entryId) ? null : chip;
}

/** A new file's edits: its own elements, history and details, and no Undo chip from the last file. */
function editsForNewFile(
  edits: RedactState['edits'],
  action: Extract<RedactAction, { type: 'FILE_INITIALIZED' }>,
): RedactState['edits'] {
  return {
    ...edits,
    elements: action.elements,
    history: { past: action.past, future: [] },
    details: action.details ?? {},
    undoAction: null,
    draftBaselineRevision: edits.documentRevision,
    takenRevision: null,
  };
}

/** The document slice a new file starts with: nothing exported, nothing known to be pictures-only, nothing agreed to. */
function documentForNewFile(document: RedactState['document'], action: Extract<RedactAction, { type: 'FILE_INITIALIZED' }>): RedactState['document'] {
  return {
    ...document,
    file: action.file,
    pdfDocument: null,
    numPages: 0,
    showWelcomeTip: !action.restored,
    restoredWithWork: action.restored && action.elements.length > 0,
    picturesOnly: false,
    picturesOnlyAccepted: false,
  };
}

/** A file pdf-lib cannot parse, found at open, which is saved as pictures. */
function picturesReducer(state: RedactState, action: Extract<RedactAction, { type: 'PICTURES_ONLY_DETECTED' | 'PICTURES_ONLY_ACCEPTED' }>): RedactState {
  switch (action.type) {
    case 'PICTURES_ONLY_DETECTED':
      return state.document.picturesOnly ? state : withDocument(state, { picturesOnly: true });
    case 'PICTURES_ONLY_ACCEPTED':
      return state.document.picturesOnlyAccepted ? state : withDocument(state, { picturesOnlyAccepted: true });
  }
}

/** Not an edit: no history entry, and the revision stays, so a running or finished export is still this document's. */
function withColours(state: RedactState, colours: ReadonlyMap<string, string>): RedactState {
  const read = (el: RedactElement) => (hasUnreadColour(el) ? colours.get(el.id) : undefined);
  if (!state.edits.elements.some(read)) return state;
  const elements = state.edits.elements.map((el) => {
    const color = read(el);
    return color === undefined ? el : { ...el, color };
  });
  return withEdits(state, { elements });
}

/** The armed tool, its settings and the draw under way. */
function toolReducer(state: RedactState, action: Extract<RedactAction, { type: 'TOOL_ARMED' | 'TOOL_DISARMED' | 'PLACEMENT_COMMITTED' | 'COLOR_CHOSEN' | 'BLUR_STRENGTH_CHOSEN' | 'BRUSH_CHOSEN' | 'EYEDROPPER_TOGGLED' | 'EYEDROPPER_STOPPED' | 'DRAW_STARTED' | 'DRAW_ENDED' | 'NOTED' }>): RedactState {
  switch (action.type) {
    case 'TOOL_ARMED':
      // A selected box's handles and controls would take the press that starts the next one (PDK-188).
      return selectionCleared(withTool(state, { activeStyle: action.tool, toolLocked: action.locked }));
    case 'TOOL_DISARMED':
      return disarmed(state);
    case 'PLACEMENT_COMMITTED':
      return state.tool.toolLocked ? state : disarmed(state);
    case 'COLOR_CHOSEN':
      return withTool(state, {
        activeColor: action.color,
        carried: { ...state.tool.carried, whiteoutColor: action.color },
      });
    case 'BLUR_STRENGTH_CHOSEN':
      return withTool(state, {
        activeBlurStrength: action.strength,
        carried: { ...state.tool.carried, blurStrength: action.strength },
      });
    case 'BRUSH_CHOSEN':
      return withTool(state, {
        brush: action.brush,
        carried: { ...state.tool.carried, ...action.carriedPatch },
      });
    case 'EYEDROPPER_TOGGLED':
      return withTool(state, { eyedropping: state.tool.eyedropping === action.target ? null : action.target });
    case 'EYEDROPPER_STOPPED':
      return state.tool.eyedropping ? withTool(state, { eyedropping: null }) : state;
    case 'DRAW_STARTED':
      // Pressing blank page deselects, then the draw begins.
      return selectionCleared(withTool(state, { drawingState: action.drawing }));
    case 'DRAW_ENDED':
      return state.tool.drawingState === null ? state : withTool(state, { drawingState: null });
    case 'NOTED':
      // Save to Drive has the copy before the person has signed in there, so it may still go nowhere.
      return action.did.action === 'get_file' && action.did.to !== 'drive' ? withEdits(state, { takenRevision: state.edits.documentRevision }) : state;
  }
}

/** The one record of the places left as they are. */
const withSkipped = (state: RedactState, ids: readonly string[]): RedactState => (
  { ...state, skippedPlaces: [...new Set([...state.skippedPlaces, ...ids])] }
);

/** Which box is under the pointer and which is selected. What an action means for the note under a box is placesWalk.ts's. */
function selectionReducer(state: RedactState, action: Extract<RedactAction, { type: 'BOX_HOVERED' | 'BOX_UNHOVERED' | 'BOX_SELECTED' | 'SELECTION_CLEARED' | 'PLACE_REACHED' | 'PLACES_OFFERED' | 'PLACES_RESUMED' | 'PLACES_SETTLED' | 'PLACES_CLOSED' | 'SAVE_ASKED' | 'SAVE_ASK_CLOSED' | 'PLACES_LET_GO' | 'ESCAPED' }>): RedactState {
  switch (action.type) {
    case 'BOX_HOVERED':
      return state.selection.activeBoxId === action.id ? state : { ...state, selection: { ...state.selection, activeBoxId: action.id } };
    case 'BOX_UNHOVERED':
      return state.selection.activeBoxId === action.id ? { ...state, selection: { ...state.selection, activeBoxId: null } } : state;
    case 'BOX_SELECTED':
      if (state.selection.activeBoxId === action.id && state.selection.selectedBoxId === action.id && !state.selection.byDrawing) return state;
      return { ...state, selection: { activeBoxId: action.id, selectedBoxId: action.id } };
    // Moving on to the next place lets go of the box at this one, and so does the question before a save.
    case 'SELECTION_CLEARED': case 'SAVE_ASKED':
      return selectionCleared(state);
    case 'PLACE_REACHED':
      return selectionCleared(action.skipped === undefined ? state : withSkipped(state, [action.skipped]));
    // The note is about what was just drawn or deleted, so a box selected before that is let go. A box drawn with a tool that
    // is off again is selected, ready to adjust (PDK-188). With a tool still on, its handles would take the next box's press.
    case 'PLACES_OFFERED': {
      const mark = state.edits.elements.find(({ id }) => id === action.markId);
      if (state.tool.activeStyle !== null || !mark || !isCover(mark)) return selectionCleared(state);
      return { ...state, selection: { activeBoxId: mark.id, selectedBoxId: mark.id, byDrawing: true } };
    }
    case 'PLACES_RESUMED': case 'PLACES_SETTLED': case 'PLACES_CLOSED': case 'SAVE_ASK_CLOSED':
      return state;
    case 'PLACES_LET_GO':
      return withSkipped(state, action.ids);
    case 'ESCAPED':
      // Disarms (even a locked tool) and drops the selection.
      return selectionCleared(disarmed(state));
  }
}

/** One step of a save, and what is said about it. */
function saveReducer(state: RedactState, action: SaveAction): RedactState {
  const save = saveAfter(state.save, action);
  const isSaid = 'announcement' in action && (action.type !== 'EXPORT_OUTDATED' || isSaving(state.save));
  if (isSaid) return { ...withView(state, { announcement: action.announcement }), save };
  return save === state.save ? state : { ...state, save };
}

/** The island's reducer: one action's own change, then what it means for the question before a save (saveAsk.ts) and the note under the last box (placesWalk.ts). */
export function redactReducer(state: RedactState, action: RedactAction): RedactState {
  const changed = reduceAction(state, action);
  const asking = askAfter(state.asking, action, changed.edits.documentRevision !== state.edits.documentRevision);
  const quietPlaces = quietAfter(state.quietPlaces, action);
  const next = asking === changed.asking && quietPlaces === changed.quietPlaces ? changed : { ...changed, asking, quietPlaces };
  const places = placesAfter(state.places, action, next.edits.elements, quietPlaces);
  return places === next.places ? next : { ...next, places };
}

function reduceAction(state: RedactState, action: RedactAction): RedactState {
  switch (action.type) {
    case 'FILE_INITIALIZED': {
      // A new file starts clean (RED-39): no tool armed, locked or not,
      // nothing selected, nothing saved or being saved, its own style.
      // Before SNG-08 `initialize` called `disarmTool`, which keeps a locked
      // tool, so a tool locked on the last file stayed armed on the next.
      const afterTool = disarmed(state);
      return {
        document: documentForNewFile(afterTool.document, action),
        edits: editsForNewFile(afterTool.edits, action),
        tool: {
          ...afterTool.tool,
          carried: action.carried,
          brush: action.brush,
          activeColor: action.activeColor,
          activeBlurStrength: action.activeBlurStrength,
        },
        selection: NO_SELECTION,
        places: null,
        skippedPlaces: action.skipped ?? [],
        quietPlaces: [],
        asking: null,
        save: NOTHING_SAVED,
        handoffFailed: false,
        view: afterTool.view,
      };
    }
    case 'FILE_LOAD_STARTED':
      // A save of the last file has no pages to go back to.
      return { ...withDocument(state, { status: 'loading' }), save: isSaving(state.save) ? NOTHING_SAVED : state.save };
    case 'DOCUMENT_READY':
      return withDocument(state, { pdfDocument: action.pdfDocument, numPages: action.numPages });
    case 'FILE_LOADED':
      return withDocument(state, { status: 'editing' });
    case 'FILE_LOAD_FAILED':
      return withDocument(state, { status: 'error' });

    case 'EDIT_COMMITTED': {
      const elements = applyEdit(state.edits.elements, action.edit);
      const history = action.entry
        ? pushCommand(state.edits.history.past, state.edits.history.future, action.entry)
        : state.edits.history;
      const selection = action.edit.kind === 'remove'
        ? {
            activeBoxId: state.selection.activeBoxId && action.edit.ids.has(state.selection.activeBoxId) ? null : state.selection.activeBoxId,
            selectedBoxId: state.selection.selectedBoxId && action.edit.ids.has(state.selection.selectedBoxId) ? null : state.selection.selectedBoxId,
          }
        : state.selection;
      return {
        ...state,
        edits: { ...state.edits, elements, history, documentRevision: state.edits.documentRevision + 1 },
        selection,
      };
    }
    case 'COLOURS_READ': return withColours(state, action.colours);
    case 'PLACE_REMOVED':
      return {
        ...state,
        edits: {
          ...state.edits,
          history: pushCommand(state.edits.history.past, state.edits.history.future, action.entry),
          documentRevision: state.edits.documentRevision + 1,
        },
        view: { ...state.view, announcement: action.entry.description },
      };
    case 'DETAIL_EDITED':
      return withEdits(state, { details: { ...state.edits.details, [action.id]: action.edit } });
    case 'DETAIL_RESTORED': {
      if (!(action.id in state.edits.details)) return state;
      const { [action.id]: _removed, ...rest } = state.edits.details;
      return withEdits(state, { details: rest });
    }
    case 'DETAILS_COMMITTED':
      return withEdits(state, { documentRevision: state.edits.documentRevision + 1 });
    case 'UNDO': {
      const { past, future } = state.edits.history;
      const reverted = action.entryId === undefined
        ? past.slice(0, 1)
        : past.filter((entry) => entry.id === action.entryId);
      if (reverted.length === 0) return state;
      const elements = revertHistoryEntries(state.edits.elements, reverted);
      const revertedIds = reverted.map((entry) => entry.id);
      return {
        ...state,
        edits: {
          ...state.edits,
          elements,
          history: revertCommands(past, future, new Set(revertedIds)),
          undoAction: chipAfterUndo(state, revertedIds),
          documentRevision: state.edits.documentRevision + 1,
        },
        selection: selectionSurviving(state, elements),
        view: { ...state.view, announcement: announcedWith(action.announceTemplate, reverted[0].description) },
      };
    }
    case 'REDO': {
      const step = redoStep(state.edits.history.past, state.edits.history.future);
      if (!step) return state;
      const elements = applyHistoryEntries(state.edits.elements, [step.entry]);
      return {
        ...state,
        edits: {
          ...state.edits,
          elements,
          history: { past: step.past, future: step.future },
          documentRevision: state.edits.documentRevision + 1,
        },
        selection: selectionSurviving(state, elements),
        view: { ...state.view, announcement: announcedWith(action.announceTemplate, step.entry.description) },
      };
    }
    case 'UNDO_CHIP_SHOWN':
      return {
        ...state,
        edits: { ...state.edits, undoAction: { message: action.message, entryId: action.entryId, extra: action.extra } },
        view: { ...state.view, announcement: `${action.message}.` },
      };
    case 'UNDO_CHIP_DISMISSED':
      return state.edits.undoAction === null ? state : withEdits(state, { undoAction: null });

    case 'TOOL_ARMED': case 'TOOL_DISARMED': case 'PLACEMENT_COMMITTED': case 'COLOR_CHOSEN':
    case 'BLUR_STRENGTH_CHOSEN': case 'BRUSH_CHOSEN': case 'EYEDROPPER_TOGGLED': case 'EYEDROPPER_STOPPED':
    case 'DRAW_STARTED': case 'DRAW_ENDED': case 'NOTED':
      return toolReducer(state, action);

    case 'BOX_HOVERED': case 'BOX_UNHOVERED': case 'BOX_SELECTED': case 'SELECTION_CLEARED': case 'PLACE_REACHED':
    case 'PLACES_OFFERED': case 'PLACES_RESUMED': case 'PLACES_SETTLED': case 'PLACES_CLOSED': case 'ESCAPED':
    case 'SAVE_ASKED': case 'SAVE_ASK_CLOSED': case 'PLACES_LET_GO':
      return selectionReducer(state, action);

    case 'EXPORT_STARTED': case 'EXPORT_MADE': case 'EXPORT_HELD': case 'EXPORT_HOLD_RELEASED': case 'EXPORT_DELIVERED': case 'EXPORT_DECLINED': case 'EXPORT_FAILED':
    case 'HANDOFF_WAITS': case 'EXPORT_ERROR_CLEARED': case 'EXPORT_OUTDATED': case 'EXPORT_PICTURES_OFFERED': case 'EXPORT_PICTURES_DECLINED':
      return saveReducer(state, action);
    case 'HANDOFF_STARTED': case 'HANDOFF_FAILED': {
      const handoffFailed = action.type === 'HANDOFF_FAILED';
      return state.handoffFailed === handoffFailed ? state : { ...state, handoffFailed };
    }
    case 'PICTURES_ONLY_DETECTED': case 'PICTURES_ONLY_ACCEPTED':
      return picturesReducer(state, action);

    case 'FULLSCREEN_CHANGED':
      return state.view.isFullscreen === action.active ? state : withView(state, { isFullscreen: action.active });
    case 'PSEUDO_FULLSCREEN_CHANGED':
      return state.view.isPseudoFullscreen === action.active ? state : withView(state, { isPseudoFullscreen: action.active });
    case 'ANNOUNCED':
      return state.view.announcement === action.message ? state : withView(state, { announcement: action.message });
  }
}
