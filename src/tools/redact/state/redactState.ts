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
import type { BrushSettings } from '../components/BrushControls.tsx';
import type { FinishPhase } from '../lib/finishState.ts';
import type { RedactElement } from '../lib/redactElements.ts';
import { hasUnreadColour } from '../lib/unreadColour.ts';
import type { DetailEdit, DetailEdits } from '../lib/documentTraces.js';
import { placesAfter, quietAfter, type PlacesWalk, type PlacesWalkAction } from '../lib/placesWalk.ts';
import { askAfter, type SaveAsking } from '../lib/saveAsk.ts';

export type RedactStatus = 'idle' | 'loading' | 'editing' | 'redacting' | 'error';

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

/** PDK-179: what the person asked for when the check held the copy. */
export type HeldAction = 'download' | 'share' | 'handoff';

export interface SavedExport {
  blob: Blob;
  name: string;
  /** Redact took file details that had the covered words out of this copy by itself (cleanDetails.ts). */
  cleaned?: 'title' | 'details';
}

export interface RedactState {
  document: {
    file: File | null;
    numPages: number;
    pdfDocument: PDFDocumentProxy | null;
    status: RedactStatus;
    /** A recoverable export failure; a failed load uses `status: 'error'`. */
    errorDetail: string | null;
    /** RED-36: an edit retired a running export. */
    exportCancelled: boolean;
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
  };
  /** PDK-227: the note about the same words elsewhere, under the box just drawn; null when there is none. */
  places: PlacesWalk | null;
  /** The places left as they are in this file, for when the note is picked up again. */
  skippedPlaces: readonly string[];
  /** The boxes the note was closed at, which do not bring it back. */
  quietPlaces: readonly string[];
  /** PDK-186: the save waiting for the person's word about the places left; null when none is. */
  asking: SaveAsking | null;
  finish: {
    exportedForHandoff: SavedExport | null;
    handoffFailed: boolean;
    /** A PDF pdf-lib cannot parse: which export to redo as pictures once the person agrees. */
    picturesOffer: 'download' | 'share' | null;
    /** PDK-179: the made copy is being checked before it leaves the page. */
    checking: boolean;
    /** PDK-179: the check found something; the copy waits for Fix it or the person's way on (named for what they asked). */
    held: HeldAction | null;
  };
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
      errorDetail: null,
      exportCancelled: false,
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
    finish: { exportedForHandoff: null, ...NO_FINISH },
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
  // Selection
  | { type: 'BOX_HOVERED'; id: string }
  | { type: 'BOX_UNHOVERED'; id: string }
  | { type: 'BOX_SELECTED'; id: string }
  | { type: 'SELECTION_CLEARED' }
  | { type: 'ESCAPED' }
  | PlacesWalkAction
  // Exporting and what follows it
  | { type: 'EXPORT_STARTED'; announcement: string }
  | { type: 'EXPORT_SAVED'; saved: SavedExport }
  | { type: 'EXPORT_CHECK_STARTED' }
  | { type: 'EXPORT_HELD'; action: HeldAction; announcement: string }
  /** Fix it: the held copy is let go rather than delivered. */
  | { type: 'EXPORT_HOLD_RELEASED' }
  | { type: 'EXPORT_DELIVERED'; announcement: string }
  | { type: 'EXPORT_FAILED'; detail: string; announcement: string }
  | { type: 'EXPORT_PICTURES_OFFERED'; action: 'download' | 'share'; announcement: string }
  | { type: 'EXPORT_PICTURES_DECLINED' }
  | { type: 'EXPORT_CANCELLED'; announcement: string }
  | { type: 'EXPORT_ERROR_CLEARED' }
  | { type: 'SAVED_EXPORT_DISCARDED' }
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
export function finishPhaseOf(state: RedactState): FinishPhase {
  if (state.document.status === 'redacting') return state.finish.checking ? 'checking' : 'exporting';
  if (state.finish.held) return 'held';
  if (state.finish.exportedForHandoff) return 'saved';
  if (state.document.exportCancelled) return 'cancelled';
  if (state.edits.elements.length === 0) return 'empty';
  return 'ready';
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
function withFinish(state: RedactState, patch: Partial<RedactState['finish']>): RedactState {
  return { ...state, finish: { ...state.finish, ...patch } };
}
function withView(state: RedactState, patch: Partial<RedactState['view']>): RedactState {
  return { ...state, view: { ...state.view, ...patch } };
}

/** The finish fields a new file starts with; `exportedForHandoff` is not here, the island's invalidation effect owns it. */
const NO_FINISH = { handoffFailed: false, picturesOffer: null, checking: false, held: null } as const;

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
  };
}

/** The document slice a new file starts with: nothing exported, nothing known to be pictures-only, nothing agreed to. */
function documentForNewFile(document: RedactState['document'], action: Extract<RedactAction, { type: 'FILE_INITIALIZED' }>): RedactState['document'] {
  return {
    ...document,
    file: action.file,
    pdfDocument: null,
    numPages: 0,
    errorDetail: null,
    exportCancelled: false,
    showWelcomeTip: !action.restored,
    restoredWithWork: action.restored && action.elements.length > 0,
    picturesOnly: false,
    picturesOnlyAccepted: false,
  };
}

/** PDK-179: the check of the made copy before it leaves the page, the hold when it finds something, and the copy leaving. */
function checkReducer(state: RedactState, action: Extract<RedactAction, { type: 'EXPORT_CHECK_STARTED' | 'EXPORT_HELD' | 'EXPORT_HOLD_RELEASED' | 'EXPORT_DELIVERED' }>): RedactState {
  switch (action.type) {
    case 'EXPORT_DELIVERED':
      return {
        ...state,
        document: { ...state.document, status: 'editing' },
        finish: { ...state.finish, checking: false, held: null },
        view: { ...state.view, announcement: action.announcement },
      };
    case 'EXPORT_CHECK_STARTED':
      return withFinish(state, { checking: true });
    case 'EXPORT_HELD':
      // The editor comes back so the person can fix what was found.
      return {
        ...state,
        document: { ...state.document, status: 'editing' },
        finish: { ...state.finish, checking: false, held: action.action },
        view: { ...state.view, announcement: action.announcement },
      };
    case 'EXPORT_HOLD_RELEASED':
      // Fix it makes another copy; the one let go as it is leaves through EXPORT_DELIVERED.
      return state.finish.held === null ? state : withFinish(state, { held: null, exportedForHandoff: null });
  }
}

/** The pictures-only path: a file pdf-lib cannot parse is saved as pictures, found at open or when an export fails. */
function picturesReducer(state: RedactState, action: Extract<RedactAction, { type: 'PICTURES_ONLY_DETECTED' | 'PICTURES_ONLY_ACCEPTED' | 'EXPORT_PICTURES_OFFERED' | 'EXPORT_PICTURES_DECLINED' }>): RedactState {
  switch (action.type) {
    case 'PICTURES_ONLY_DETECTED':
      return state.document.picturesOnly ? state : withDocument(state, { picturesOnly: true });
    case 'PICTURES_ONLY_ACCEPTED':
      return state.document.picturesOnlyAccepted ? state : withDocument(state, { picturesOnlyAccepted: true });
    case 'EXPORT_PICTURES_OFFERED':
      return {
        ...state,
        finish: { ...state.finish, exportedForHandoff: null, picturesOffer: action.action },
        document: { ...state.document, status: 'editing', errorDetail: null },
        view: { ...state.view, announcement: action.announcement },
      };
    case 'EXPORT_PICTURES_DECLINED':
      return state.finish.picturesOffer === null ? state : withFinish(state, { picturesOffer: null });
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
function toolReducer(state: RedactState, action: Extract<RedactAction, { type: 'TOOL_ARMED' | 'TOOL_DISARMED' | 'PLACEMENT_COMMITTED' | 'COLOR_CHOSEN' | 'BLUR_STRENGTH_CHOSEN' | 'BRUSH_CHOSEN' | 'EYEDROPPER_TOGGLED' | 'EYEDROPPER_STOPPED' | 'DRAW_STARTED' | 'DRAW_ENDED' }>): RedactState {
  switch (action.type) {
    case 'TOOL_ARMED':
      return withTool(state, { activeStyle: action.tool, toolLocked: action.locked });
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
      if (state.selection.activeBoxId === action.id && state.selection.selectedBoxId === action.id) return state;
      return { ...state, selection: { activeBoxId: action.id, selectedBoxId: action.id } };
    // Moving on to the next place lets go of the box at this one, and so does the question before a save.
    case 'SELECTION_CLEARED': case 'SAVE_ASKED':
      return selectionCleared(state);
    case 'PLACE_REACHED':
      return selectionCleared(action.skipped === undefined ? state : withSkipped(state, [action.skipped]));
    // The note is about what was just drawn or deleted, so a box selected before that is let go.
    case 'PLACES_OFFERED':
      return state.selection.selectedBoxId === action.markId ? state : selectionCleared(state);
    case 'PLACES_RESUMED': case 'PLACES_SETTLED': case 'PLACES_CLOSED': case 'SAVE_ASK_CLOSED':
      return state;
    case 'PLACES_LET_GO':
      return withSkipped(state, action.ids);
    case 'ESCAPED':
      // Disarms (even a locked tool) and drops the selection.
      return selectionCleared(disarmed(state));
  }
}

/** The export under way and what follows it: the saved copy and the hand-off. */
function finishReducer(state: RedactState, action: Extract<RedactAction, { type: 'EXPORT_STARTED' | 'EXPORT_SAVED' | 'EXPORT_FAILED' | 'EXPORT_CANCELLED' | 'EXPORT_ERROR_CLEARED' | 'SAVED_EXPORT_DISCARDED' | 'HANDOFF_STARTED' | 'HANDOFF_FAILED' }>): RedactState {
  switch (action.type) {
    case 'EXPORT_STARTED':
      return {
        ...state,
        document: { ...state.document, errorDetail: null, exportCancelled: false, status: 'redacting' },
        finish: { ...state.finish, picturesOffer: null, checking: false, held: null },
        view: { ...state.view, announcement: action.announcement },
      };
    case 'EXPORT_SAVED':
      // The bytes are kept before they are delivered (download or share) so the
      // hand-off has them; EXPORT_FAILED drops them again if delivery throws.
      return withFinish(state, { exportedForHandoff: action.saved });
    case 'EXPORT_FAILED':
      // RED-50: a failure never leaves a saved state behind, whichever step failed.
      return {
        ...state,
        finish: { ...state.finish, exportedForHandoff: null, checking: false, held: null },
        document: { ...state.document, status: 'editing', errorDetail: action.detail },
        view: { ...state.view, announcement: action.announcement },
      };
    case 'EXPORT_CANCELLED':
      return {
        ...state,
        document: { ...state.document, status: 'editing', exportCancelled: true },
        finish: { ...state.finish, checking: false },
        view: { ...state.view, announcement: action.announcement },
      };
    case 'EXPORT_ERROR_CLEARED':
      return state.document.errorDetail === null ? state : withDocument(state, { errorDetail: null });
    case 'SAVED_EXPORT_DISCARDED':
      return state.finish.exportedForHandoff === null && state.finish.held === null ? state : withFinish(state, { exportedForHandoff: null, held: null });
    case 'HANDOFF_STARTED':
      return state.finish.handoffFailed ? withFinish(state, { handoffFailed: false }) : state;
    case 'HANDOFF_FAILED':
      return state.finish.handoffFailed ? state : withFinish(state, { handoffFailed: true });
  }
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
      // nothing selected, no export in flight, its own style. The finish slice
      // resets except `exportedForHandoff`: the island's invalidation effect
      // clears that one (SAVED_EXPORT_DISCARDED on a file change), not here.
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
        finish: { exportedForHandoff: afterTool.finish.exportedForHandoff, ...NO_FINISH },
        view: afterTool.view,
      };
    }
    case 'FILE_LOAD_STARTED':
      return withDocument(state, { status: 'loading' });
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
    case 'DRAW_STARTED': case 'DRAW_ENDED':
      return toolReducer(state, action);

    case 'BOX_HOVERED': case 'BOX_UNHOVERED': case 'BOX_SELECTED': case 'SELECTION_CLEARED': case 'PLACE_REACHED':
    case 'PLACES_OFFERED': case 'PLACES_RESUMED': case 'PLACES_SETTLED': case 'PLACES_CLOSED': case 'ESCAPED':
    case 'SAVE_ASKED': case 'SAVE_ASK_CLOSED': case 'PLACES_LET_GO':
      return selectionReducer(state, action);

    case 'EXPORT_STARTED': case 'EXPORT_SAVED': case 'EXPORT_FAILED': case 'EXPORT_CANCELLED':
    case 'EXPORT_ERROR_CLEARED': case 'SAVED_EXPORT_DISCARDED': case 'HANDOFF_STARTED': case 'HANDOFF_FAILED':
      return finishReducer(state, action);
    case 'EXPORT_CHECK_STARTED': case 'EXPORT_HELD': case 'EXPORT_HOLD_RELEASED': case 'EXPORT_DELIVERED':
      return checkReducer(state, action);
    case 'PICTURES_ONLY_DETECTED': case 'PICTURES_ONLY_ACCEPTED': case 'EXPORT_PICTURES_OFFERED': case 'EXPORT_PICTURES_DECLINED':
      return picturesReducer(state, action);

    case 'FULLSCREEN_CHANGED':
      return state.view.isFullscreen === action.active ? state : withView(state, { isFullscreen: action.active });
    case 'PSEUDO_FULLSCREEN_CHANGED':
      return state.view.isPseudoFullscreen === action.active ? state : withView(state, { isPseudoFullscreen: action.active });
    case 'ANNOUNCED':
      return state.view.announcement === action.message ? state : withView(state, { announcement: action.message });
  }
}
