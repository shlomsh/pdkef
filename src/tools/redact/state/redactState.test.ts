import { assert, describe, expect, it } from 'vitest';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  brushKindOf,
  canRedo,
  finishPhaseOf,
  initialRedactState,
  hasUnsavedWork,
  isDirty,
  isFullscreenActive,
  redactReducer,
  restoredNoteVisible,
  selectDetailEdits,
  selectRemovedPlaces,
  type EditCommit,
  type RedactAction,
  type RedactState,
} from './redactState.ts';
import { captureAddedElement, captureElementSnapshots, createActionEntry, type PlaceHistoryEntry } from '#editor/model/actionHistory.ts';
import { createUpdateEntry } from '#editor/model/updateKind.ts';
import type { RedactElement } from '../lib/redactElements.ts';

const INIT = { activeColor: '#ffffff', activeBlurStrength: 0.3, brush: { mode: 'box', size: 12 } } as const;
const fresh = (): RedactState => initialRedactState(INIT);
const run = (state: RedactState, ...actions: RedactAction[]) => actions.reduce(redactReducer, state);

const file = new File(['x'], 'a.pdf', { type: 'application/pdf' });
const pdfDocument = { numPages: 3 } as unknown as PDFDocumentProxy;
const blob = new Blob(['y']);

function box(id: string, overrides: Partial<RedactElement> = {}): RedactElement {
  return { id, pageIndex: 0, type: 'blackout', left: 1, top: 2, width: 10, height: 5, ...overrides } as RedactElement;
}

function addCommit(additions: RedactElement[], baseIndex = 0, type = 'ADD_BLACKOUT'): EditCommit<RedactElement> & { type: 'EDIT_COMMITTED' } {
  const entry = createActionEntry<RedactElement>({
    operation: 'add', type, pageIndex: additions[0].pageIndex, description: `Added ${additions.length}`,
    elements: additions.map((el, i) => captureAddedElement(el, baseIndex + i)),
  });
  return { type: 'EDIT_COMMITTED', edit: { kind: 'add', additions }, entry };
}

function load(state = fresh(), over: Partial<Extract<RedactAction, { type: 'FILE_INITIALIZED' }>> = {}): RedactState {
  return redactReducer(state, {
    type: 'FILE_INITIALIZED', file, restored: false, elements: [], past: [], carried: undefined,
    brush: INIT.brush, activeColor: INIT.activeColor, activeBlurStrength: INIT.activeBlurStrength, ...over,
  });
}

describe('initialRedactState', () => {
  it('starts idle and empty, with the preference values it was given', () => {
    const s = initialRedactState({ activeColor: '#123456', activeBlurStrength: 0.6, brush: { mode: 'brush', size: 20 } });
    expect(s.document).toMatchObject({ file: null, status: 'idle', numPages: 0, showWelcomeTip: true, restoredWithWork: false });
    expect(s.edits).toMatchObject({ elements: [], history: { past: [], future: [] }, documentRevision: 0, draftBaselineRevision: 0 });
    expect(s.tool).toMatchObject({ activeStyle: null, toolLocked: false, activeColor: '#123456', activeBlurStrength: 0.6, brush: { mode: 'brush', size: 20 }, drawingState: null });
    expect(s.selection).toEqual({ activeBoxId: null, selectedBoxId: null });
  });
});

describe('loading a file', () => {
  it('FILE_INITIALIZED sets the file and the document-owned settings, and starts clean', () => {
    let s = run(fresh(), { type: 'TOOL_ARMED', tool: 'blur', locked: false }, { type: 'BOX_SELECTED', id: 'b' });
    s = run(s, { type: 'EXPORT_MADE', copy: { blob, name: 'x' } }, { type: 'EXPORT_DELIVERED', announcement: 'd' }, { type: 'HANDOFF_FAILED' });
    const el = box('r1');
    s = load(s, {
      restored: true, elements: [el], past: [], carried: { whiteoutColor: '#ff0000' },
      brush: { mode: 'brush', size: 30 }, activeColor: '#ff0000', activeBlurStrength: 0.9,
    });
    expect(s.tool.activeStyle).toBeNull();
    expect(s.selection).toEqual({ activeBoxId: null, selectedBoxId: null });
    expect(s.document).toMatchObject({
      file, pdfDocument: null, numPages: 0, showWelcomeTip: false, restoredWithWork: true,
    });
    expect(s).toMatchObject({ save: { at: 'idle' }, handoffFailed: false });
    expect(s.tool).toMatchObject({ carried: { whiteoutColor: '#ff0000' }, brush: { mode: 'brush', size: 30 }, activeColor: '#ff0000', activeBlurStrength: 0.9 });
    expect(s.edits.elements).toEqual([el]);
    expect(s.edits.history).toEqual({ past: [], future: [] });
  });

  it('FILE_INITIALIZED for a fresh pick shows the welcome tip and not the restored note', () => {
    const s = load(fresh(), { restored: false, elements: [box('a')] });
    expect(s.document.showWelcomeTip).toBe(true);
    expect(s.document.restoredWithWork).toBe(false);
  });

  it('FILE_INITIALIZED of a restored draft with no boxes is not "restored with work"', () => {
    expect(load(fresh(), { restored: true, elements: [] }).document.restoredWithWork).toBe(false);
  });

  it('FILE_INITIALIZED captures the current revision as the draft baseline and carries the past, with no future', () => {
    let s = run(fresh(), addCommit([box('a')]), addCommit([box('b')], 1));
    expect(s.edits.documentRevision).toBe(2);
    const entry = s.edits.history.past[0];
    s = load(s, { past: [entry] });
    expect(s.edits.draftBaselineRevision).toBe(2);
    expect(s.edits.documentRevision).toBe(2);
    expect(s.edits.history).toEqual({ past: [entry], future: [] });
    expect(isDirty(s)).toBe(false);
  });

  it('FILE_INITIALIZED disarms even a locked tool: a new file starts with nothing armed (RED-39)', () => {
    const s = load(run(fresh(), { type: 'TOOL_ARMED', tool: 'blur', locked: true }));
    expect(s.tool).toMatchObject({ activeStyle: null, toolLocked: false });
  });

  it('FILE_LOAD_STARTED / FILE_LOADED / FILE_LOAD_FAILED move the status', () => {
    expect(redactReducer(fresh(), { type: 'FILE_LOAD_STARTED' }).document.status).toBe('loading');
    expect(redactReducer(fresh(), { type: 'FILE_LOADED' }).document.status).toBe('editing');
    expect(redactReducer(fresh(), { type: 'FILE_LOAD_FAILED' }).document.status).toBe('error');
  });

  it('DOCUMENT_READY sets the pdf.js document and page count', () => {
    const s = run(fresh(), { type: 'DOCUMENT_READY', pdfDocument, numPages: 3 });
    expect(s.document).toMatchObject({ pdfDocument, numPages: 3 });
  });
});

describe('COLOURS_READ', () => {
  const waiting = { ...box('a'), type: 'whiteout', colorMode: 'auto', color: undefined } as RedactElement;
  it('fills in a colour that was not read yet, without an edit: no history, and a saved export stays good', () => {
    const before = run(fresh(), addCommit([waiting, { ...waiting, id: 'b', color: '#111111' } as RedactElement]), { type: 'EXPORT_MADE', copy: { blob, name: 'x' } });
    const s = redactReducer(before, { type: 'COLOURS_READ', colours: new Map([['a', '#fafafa'], ['b', '#fafafa'], ['gone', '#fafafa']]) });
    expect(s.edits.elements.map((el) => (el as { color?: string }).color)).toEqual(['#fafafa', '#111111']);
    expect(s.edits.documentRevision).toBe(before.edits.documentRevision);
    expect(s.edits.history).toBe(before.edits.history);
    expect(s.save).toBe(before.save);
    expect(redactReducer(s, { type: 'COLOURS_READ', colours: new Map([['a', '#000000']]) })).toBe(s);
  });
});

describe('EDIT_COMMITTED', () => {
  it('add appends the elements, logs one entry, clears the future and advances the revision', () => {
    const s = run(fresh(), addCommit([box('a')]));
    expect(s.edits.elements.map((e) => e.id)).toEqual(['a']);
    expect(s.edits.history.past).toHaveLength(1);
    expect(s.edits.history.future).toEqual([]);
    expect(s.edits.documentRevision).toBe(1);
    expect(isDirty(s)).toBe(true);
  });

  it('a new command clears an existing redo future', () => {
    let s = run(fresh(), addCommit([box('a')]), { type: 'UNDO' });
    expect(canRedo(s)).toBe(true);
    s = run(s, addCommit([box('b')]));
    expect(canRedo(s)).toBe(false);
  });

  it('remove drops the elements, logs one entry and forgets a removed hover and selection only', () => {
    const a = box('a');
    const b = box('b');
    let s = run(fresh(), addCommit([a, b]), { type: 'BOX_HOVERED', id: 'a' }, { type: 'BOX_SELECTED', id: 'a' }, { type: 'BOX_HOVERED', id: 'b' });
    const entry = createActionEntry<RedactElement>({
      operation: 'delete', type: 'DELETE_ELEMENT', pageIndex: 0, description: 'Removed',
      elements: captureElementSnapshots(s.edits.elements, (el) => el.id === 'a'),
    });
    s = redactReducer(s, { type: 'EDIT_COMMITTED', edit: { kind: 'remove', ids: new Set(['a']) }, entry });
    expect(s.edits.elements.map((e) => e.id)).toEqual(['b']);
    expect(s.selection).toEqual({ activeBoxId: 'b', selectedBoxId: null });
    expect(s.edits.history.past[0]).toBe(entry);
    expect(s.edits.documentRevision).toBe(2);
  });

  it('update merges the changes into the named elements only, and logs the entry', () => {
    const a = box('a');
    const b = box('b');
    let s = run(fresh(), addCommit([a, b]));
    const entry = createUpdateEntry(a, { left: 40 }, () => 'Moved');
    s = redactReducer(s, { type: 'EDIT_COMMITTED', edit: { kind: 'update', changesById: new Map([['a', { left: 40 }]]) }, entry });
    expect(s.edits.elements).toEqual([{ ...a, left: 40 }, b]);
    expect(s.edits.history.past[0]).toBe(entry);
  });

  it('an edit with no entry still advances the revision and logs nothing', () => {
    let s = run(fresh(), addCommit([box('a')]));
    s = redactReducer(s, { type: 'EDIT_COMMITTED', edit: { kind: 'update', changesById: new Map([['a', { left: 9 }]]) }, entry: null });
    expect(s.edits.history.past).toHaveLength(1);
    expect(s.edits.documentRevision).toBe(2);
  });
});

describe('UNDO and REDO', () => {
  it('UNDO reverts the newest command, keeps it redoable, bumps the revision and announces it', () => {
    let s = run(fresh(), addCommit([box('a')]), addCommit([box('b')], 1));
    s = redactReducer(s, { type: 'UNDO', announceTemplate: 'Undid: {description}' });
    expect(s.edits.elements.map((e) => e.id)).toEqual(['a']);
    expect(s.edits.history.past).toHaveLength(1);
    expect(s.edits.history.future).toHaveLength(1);
    expect(s.edits.documentRevision).toBe(3);
    expect(s.view.announcement).toBe('Undid: Added 1');
  });

  it('UNDO with nothing to undo returns the same state', () => {
    const s = fresh();
    expect(redactReducer(s, { type: 'UNDO' })).toBe(s);
  });

  it('two UNDOs in a row act on each other\'s result (key auto-repeat)', () => {
    const s = run(fresh(), addCommit([box('a')]), addCommit([box('b')], 1), { type: 'UNDO' }, { type: 'UNDO' });
    expect(s.edits.elements).toEqual([]);
    expect(s.edits.history.future).toHaveLength(2);
  });

  it('UNDO clears a hover or selection whose box the revert removed, and keeps the others', () => {
    let s = run(fresh(), addCommit([box('a')]), addCommit([box('b')], 1), { type: 'BOX_HOVERED', id: 'b' });
    s = redactReducer(s, { type: 'BOX_SELECTED', id: 'b' });
    s = redactReducer(s, { type: 'UNDO' });
    expect(s.selection).toEqual({ activeBoxId: null, selectedBoxId: null });
    s = run(fresh(), addCommit([box('a')]), addCommit([box('b')], 1), { type: 'BOX_SELECTED', id: 'a' }, { type: 'UNDO' });
    expect(s.selection).toEqual({ activeBoxId: 'a', selectedBoxId: 'a' });
  });

  it('UNDO by entry id reverts that entry from the middle of the stack and drops the future', () => {
    let s = run(fresh(), addCommit([box('a')]), addCommit([box('b')], 1), addCommit([box('c')], 2));
    const middle = s.edits.history.past[1];
    s = redactReducer(s, { type: 'UNDO', entryId: middle.id, announceTemplate: 'Undid: {description}' });
    expect(s.edits.elements.map((e) => e.id).sort()).toEqual(['a', 'c']);
    expect(s.edits.history.future).toEqual([]);
    expect(s.view.announcement).toBe(`Undid: ${middle.description}`);
  });

  it('UNDO by entry id from the middle drops a future that already existed', () => {
    let s = run(fresh(), addCommit([box('a')]), addCommit([box('b')], 1), addCommit([box('c')], 2), { type: 'UNDO' });
    expect(s.edits.history.future).toHaveLength(1);
    s = redactReducer(s, { type: 'UNDO', entryId: s.edits.history.past[1].id });
    expect(s.edits.elements.map((e) => e.id)).toEqual(['b']);
    expect(s.edits.history.future).toEqual([]);
    expect(canRedo(s)).toBe(false);
  });

  it('UNDO and REDO without a template announce the bare description', () => {
    let s = run(fresh(), addCommit([box('a')]));
    const description = s.edits.history.past[0].description;
    s = redactReducer(s, { type: 'UNDO' });
    expect(s.view.announcement).toBe(description);
    s = redactReducer(s, { type: 'REDO' });
    expect(s.view.announcement).toBe(description);
  });

  it('UNDO by a stale entry id is a silent no-op', () => {
    const s = run(fresh(), addCommit([box('a')]));
    expect(redactReducer(s, { type: 'UNDO', entryId: 'gone' })).toBe(s);
  });

  it('REDO reapplies the most recently undone command, bumps the revision and announces it', () => {
    let s = run(fresh(), addCommit([box('a')]), { type: 'UNDO' });
    const revision = s.edits.documentRevision;
    s = redactReducer(s, { type: 'REDO', announceTemplate: 'Redid: {description}' });
    expect(s.edits.elements.map((e) => e.id)).toEqual(['a']);
    expect(s.edits.history.future).toEqual([]);
    expect(s.edits.history.past).toHaveLength(1);
    expect(s.edits.documentRevision).toBe(revision + 1);
    expect(s.view.announcement).toBe('Redid: Added 1');
  });

  it('REDO with nothing undone returns the same state', () => {
    const s = fresh();
    expect(redactReducer(s, { type: 'REDO' })).toBe(s);
  });

  it('REDO of a delete clears a selection on the box it removed again', () => {
    let s = run(fresh(), addCommit([box('a')]));
    const entry = createActionEntry<RedactElement>({
      operation: 'delete', type: 'DELETE_ELEMENT', pageIndex: 0, description: 'Removed',
      elements: captureElementSnapshots(s.edits.elements, () => true),
    });
    s = run(s, { type: 'EDIT_COMMITTED', edit: { kind: 'remove', ids: new Set(['a']) }, entry }, { type: 'UNDO' }, { type: 'BOX_SELECTED', id: 'a' }, { type: 'REDO' });
    expect(s.edits.elements).toEqual([]);
    expect(s.selection).toEqual({ activeBoxId: null, selectedBoxId: null });
  });
});

describe('the undo chip', () => {
  it('UNDO_CHIP_SHOWN sets the chip and announces its message with a full stop, replacing an earlier chip', () => {
    let s = redactReducer(fresh(), { type: 'UNDO_CHIP_SHOWN', message: 'Removed the blur box', entryId: 'e1' });
    expect(s.edits.undoAction).toEqual({ message: 'Removed the blur box', entryId: 'e1', extra: undefined });
    expect(s.view.announcement).toBe('Removed the blur box.');
    const extra = { label: 'Every page', onSelect: () => {} };
    s = redactReducer(s, { type: 'UNDO_CHIP_SHOWN', message: 'Second', entryId: 'e2', extra });
    expect(s.edits.undoAction).toEqual({ message: 'Second', entryId: 'e2', extra });
  });

  it('UNDO_CHIP_DISMISSED clears it, and is a no-op when there is none', () => {
    const shown = redactReducer(fresh(), { type: 'UNDO_CHIP_SHOWN', message: 'm', entryId: 'e' });
    expect(redactReducer(shown, { type: 'UNDO_CHIP_DISMISSED' }).edits.undoAction).toBeNull();
    const s = fresh();
    expect(redactReducer(s, { type: 'UNDO_CHIP_DISMISSED' })).toBe(s);
  });

  it('a new file does not inherit the last file\'s chip', () => {
    const shown = redactReducer(fresh(), { type: 'UNDO_CHIP_SHOWN', message: 'm', entryId: 'e' });
    expect(load(shown).edits.undoAction).toBeNull();
  });

  it('a keyboard Undo of the entry the chip names clears the chip', () => {
    let s = run(fresh(), addCommit([box('a')]));
    s = run(s, { type: 'UNDO_CHIP_SHOWN', message: 'm', entryId: s.edits.history.past[0].id }, { type: 'UNDO' });
    expect(s.edits.undoAction).toBeNull();
  });

  it('an Undo of a different, newer entry keeps the chip', () => {
    let s = run(fresh(), addCommit([box('a')]));
    const chipId = s.edits.history.past[0].id;
    s = run(s, { type: 'UNDO_CHIP_SHOWN', message: 'm', entryId: chipId }, addCommit([box('b')], 1), { type: 'UNDO' });
    expect(s.edits.undoAction).toMatchObject({ entryId: chipId });
  });
});

describe('the tool', () => {
  it('TOOL_ARMED arms with the given lock', () => {
    expect(redactReducer(fresh(), { type: 'TOOL_ARMED', tool: 'blur', locked: false }).tool).toMatchObject({ activeStyle: 'blur', toolLocked: false });
    expect(redactReducer(fresh(), { type: 'TOOL_ARMED', tool: 'delete', locked: true }).tool).toMatchObject({ activeStyle: 'delete', toolLocked: true });
  });

  it('TOOL_DISARMED disarms and clears the lock; a no-op when already resting', () => {
    const armed = redactReducer(fresh(), { type: 'TOOL_ARMED', tool: 'blur', locked: true });
    expect(redactReducer(armed, { type: 'TOOL_DISARMED' }).tool).toMatchObject({ activeStyle: null, toolLocked: false });
    const s = fresh();
    expect(redactReducer(s, { type: 'TOOL_DISARMED' })).toBe(s);
  });

  it('PLACEMENT_COMMITTED disarms a one-shot tool and keeps a locked one', () => {
    const once = redactReducer(fresh(), { type: 'TOOL_ARMED', tool: 'blur', locked: false });
    expect(redactReducer(once, { type: 'PLACEMENT_COMMITTED' }).tool.activeStyle).toBeNull();
    const locked = redactReducer(fresh(), { type: 'TOOL_ARMED', tool: 'blur', locked: true });
    expect(redactReducer(locked, { type: 'PLACEMENT_COMMITTED' })).toBe(locked);
  });

  it('COLOR_CHOSEN sets the colour and carries it for the document, keeping other carried keys', () => {
    const s = run(fresh(), { type: 'BLUR_STRENGTH_CHOSEN', strength: 0.6 }, { type: 'COLOR_CHOSEN', color: '#ff0000' });
    expect(s.tool.activeColor).toBe('#ff0000');
    expect(s.tool.carried).toEqual({ blurStrength: 0.6, whiteoutColor: '#ff0000' });
  });

  it('BLUR_STRENGTH_CHOSEN sets the strength and carries it', () => {
    const s = redactReducer(fresh(), { type: 'BLUR_STRENGTH_CHOSEN', strength: 0.9 });
    expect(s.tool.activeBlurStrength).toBe(0.9);
    expect(s.tool.carried).toEqual({ blurStrength: 0.9 });
  });

  it('BRUSH_CHOSEN sets the brush and merges its patch into carried', () => {
    const s = run(fresh(), { type: 'COLOR_CHOSEN', color: '#00ff00' }, { type: 'BRUSH_CHOSEN', brush: { mode: 'brush', size: 24 }, carriedPatch: { brushMode: 'brush', brushSize: 24 } });
    expect(s.tool.brush).toEqual({ mode: 'brush', size: 24 });
    expect(s.tool.carried).toEqual({ whiteoutColor: '#00ff00', brushMode: 'brush', brushSize: 24 });
  });

  it('EYEDROPPER_TOGGLED arms a target, the same target again turns it off, the other switches', () => {
    expect(fresh().tool.eyedropping).toBeNull();
    const brush = redactReducer(fresh(), { type: 'EYEDROPPER_TOGGLED', target: 'brush' });
    expect(brush.tool.eyedropping).toBe('brush');
    expect(redactReducer(brush, { type: 'EYEDROPPER_TOGGLED', target: 'brush' }).tool.eyedropping).toBeNull();
    const box = redactReducer(brush, { type: 'EYEDROPPER_TOGGLED', target: 'box' });
    expect(box.tool.eyedropping).toBe('box');
    expect(redactReducer(box, { type: 'EYEDROPPER_TOGGLED', target: 'box' }).tool.eyedropping).toBeNull();
    expect(redactReducer(box, { type: 'EYEDROPPER_TOGGLED', target: 'brush' }).tool.eyedropping).toBe('brush');
  });

  it('EYEDROPPER_STOPPED turns it off (unchanged identity when already off)', () => {
    const on = redactReducer(fresh(), { type: 'EYEDROPPER_TOGGLED', target: 'box' });
    expect(redactReducer(on, { type: 'EYEDROPPER_STOPPED' }).tool.eyedropping).toBeNull();
    const off = fresh();
    expect(redactReducer(off, { type: 'EYEDROPPER_STOPPED' })).toBe(off);
  });

  it('DRAW_STARTED records the drawing and deselects; DRAW_ENDED clears it', () => {
    const drawing = { pageIndex: 1, startX: 10, startY: 20, type: 'blackout', color: '#000000' } as const;
    let s = run(fresh(), { type: 'BOX_SELECTED', id: 'a' }, { type: 'DRAW_STARTED', drawing });
    expect(s.tool.drawingState).toEqual(drawing);
    expect(s.selection).toEqual({ activeBoxId: null, selectedBoxId: null });
    s = redactReducer(s, { type: 'DRAW_ENDED' });
    expect(s.tool.drawingState).toBeNull();
    expect(redactReducer(s, { type: 'DRAW_ENDED' })).toBe(s);
  });
});

describe('selection', () => {
  it('BOX_HOVERED sets only the hover target', () => {
    const s = redactReducer(fresh(), { type: 'BOX_HOVERED', id: 'a' });
    expect(s.selection).toEqual({ activeBoxId: 'a', selectedBoxId: null });
    expect(redactReducer(s, { type: 'BOX_HOVERED', id: 'a' })).toBe(s);
  });

  it('a box just drawn is selected once its tool is off, and only then (PDK-188)', () => {
    const [once, kept] = [false, true].map((locked) => run(
      load(), { type: 'TOOL_ARMED', tool: 'blur', locked }, addCommit([box('a')]),
      { type: 'PLACEMENT_COMMITTED' }, { type: 'PLACES_OFFERED', markId: 'a' },
    ));
    expect(once!.selection).toEqual({ activeBoxId: 'a', selectedBoxId: 'a', byDrawing: true });
    expect(run(once!, { type: 'BOX_SELECTED', id: 'a' }).selection).toEqual({ activeBoxId: 'a', selectedBoxId: 'a' });
    expect(once!.places).toMatchObject({ markId: 'a', offering: true });
    expect(kept!.selection.selectedBoxId).toBeNull();
  });

  it('a deletion selects nothing, and lets go of the box selected before it', () => {
    const s = run(load(), addCommit([box('a'), { ...box('d'), type: 'delete' } as RedactElement]), { type: 'BOX_SELECTED', id: 'a' }, { type: 'PLACES_OFFERED', markId: 'd' });
    expect(s.selection.selectedBoxId).toBeNull();
  });

  it('arming a tool lets go of the selected box, whose handles would take the next press (PDK-188)', () => {
    const s = run(load(), addCommit([box('a')]), { type: 'BOX_SELECTED', id: 'a' }, { type: 'TOOL_ARMED', tool: 'whiteout', locked: false });
    expect(s.selection.selectedBoxId).toBeNull();
  });

  it('BOX_UNHOVERED clears the hover only when it is that box', () => {
    const s = redactReducer(fresh(), { type: 'BOX_HOVERED', id: 'a' });
    expect(redactReducer(s, { type: 'BOX_UNHOVERED', id: 'b' })).toBe(s);
    expect(redactReducer(s, { type: 'BOX_UNHOVERED', id: 'a' }).selection.activeBoxId).toBeNull();
  });

  it('BOX_SELECTED sets both the hover target and the sticky selection', () => {
    const s = redactReducer(fresh(), { type: 'BOX_SELECTED', id: 'a' });
    expect(s.selection).toEqual({ activeBoxId: 'a', selectedBoxId: 'a' });
    expect(redactReducer(s, { type: 'BOX_SELECTED', id: 'a' })).toBe(s);
  });

  it('SELECTION_CLEARED clears both; a no-op when nothing is selected', () => {
    const s = redactReducer(fresh(), { type: 'BOX_SELECTED', id: 'a' });
    expect(redactReducer(s, { type: 'SELECTION_CLEARED' }).selection).toEqual({ activeBoxId: null, selectedBoxId: null });
    const none = fresh();
    expect(redactReducer(none, { type: 'SELECTION_CLEARED' })).toBe(none);
  });

  it('ESCAPED disarms even a locked tool and clears the selection', () => {
    const s = run(fresh(), { type: 'TOOL_ARMED', tool: 'blur', locked: true }, { type: 'BOX_SELECTED', id: 'a' }, { type: 'ESCAPED' });
    expect(s.tool).toMatchObject({ activeStyle: null, toolLocked: false });
    expect(s.selection).toEqual({ activeBoxId: null, selectedBoxId: null });
  });
});

describe('saving (each step is lib/saveStep.ts)', () => {
  const copy = { blob, name: 'redacted_a.pdf' };
  const MAKING: RedactAction = { type: 'EXPORT_STARTED', announcement: 'Saving…' };
  const MADE: RedactAction = { type: 'EXPORT_MADE', copy };
  const HELD: RedactAction = { type: 'EXPORT_HELD', copy, action: 'share', announcement: 'held' };
  const DELIVERED: RedactAction = { type: 'EXPORT_DELIVERED', announcement: 'Saved. Download started.' };
  const OUTDATED: RedactAction = { type: 'EXPORT_OUTDATED', announcement: 'You changed something' };

  it('the editor stays an editor through a save, and each step says its line', () => {
    let s = run(fresh(), { type: 'FILE_LOADED' });
    for (const [action, at, line] of [
      [MAKING, 'making', 'Saving…'],
      [MADE, 'checking', 'Saving…'],
      [HELD, 'held', 'held'],
      [DELIVERED, 'saved', 'Saved. Download started.'],
      [{ type: 'EXPORT_FAILED', detail: 'd', announcement: 'stopped' }, 'failed', 'stopped'],
      [{ type: 'EXPORT_PICTURES_OFFERED', action: 'share', announcement: 'Title' }, 'pictures', 'Title'],
    ] as Array<[RedactAction, string, string]>) {
      s = redactReducer(s, action);
      expect(s.save.at).toBe(at);
      expect(s.view.announcement).toBe(line);
      expect(s.document.status).toBe('editing');
    }
  });

  it('a changed document says so only when that stopped a save', () => {
    const stopped = run(fresh(), MAKING, OUTDATED);
    expect(stopped.save).toEqual({ at: 'cancelled' });
    expect(stopped.view.announcement).toBe('You changed something');
    const dropped = run(fresh(), MAKING, MADE, DELIVERED, OUTDATED);
    expect(dropped.save).toEqual({ at: 'idle' });
    expect(dropped.view.announcement).toBe('Saved. Download started.');
  });

  it.each<[string, RedactAction]>([
    ['a changed document', OUTDATED],
    ['an error cleared', { type: 'EXPORT_ERROR_CLEARED' }],
    ['a hold let go', { type: 'EXPORT_HOLD_RELEASED' }],
    ['a declined offer', { type: 'EXPORT_PICTURES_DECLINED' }],
  ])('%s with nothing saved changes nothing at all', (_label, action) => {
    const s = fresh();
    expect(redactReducer(s, action)).toBe(s);
  });

  it('another file being opened stops a save, and leaves a copy already made until it is there', () => {
    expect(run(fresh(), MAKING, { type: 'FILE_LOAD_STARTED' }).save).toEqual({ at: 'idle' });
    expect(run(fresh(), MAKING, MADE, DELIVERED, { type: 'FILE_LOAD_STARTED' }).save.at).toBe('saved');
  });

  it('finishPhaseOf names the step while there is one, and what is on the pages otherwise', () => {
    const phases = (state: RedactState) => [[], [MAKING], [MAKING, MADE], [MAKING, MADE, HELD], [MAKING, MADE, DELIVERED], [MAKING, OUTDATED]]
      .map((actions) => finishPhaseOf(run(state, ...actions as RedactAction[])));
    const saving = ['exporting', 'checking', 'held', 'saved', 'cancelled'];
    expect(phases(fresh())).toEqual(['empty', ...saving]);
    const withBox = run(fresh(), addCommit([box('a')]));
    expect(phases(withBox)).toEqual(['ready', ...saving]);
    expect(finishPhaseOf(run(withBox, MAKING, { type: 'EXPORT_FAILED', detail: 'd', announcement: 'a' }))).toBe('ready');
  });
});

describe('the hand-off', () => {
  it('HANDOFF_FAILED flags it and HANDOFF_STARTED clears it', () => {
    const failed = redactReducer(fresh(), { type: 'HANDOFF_FAILED' });
    expect(failed.handoffFailed).toBe(true);
    expect(redactReducer(failed, { type: 'HANDOFF_STARTED' }).handoffFailed).toBe(false);
    const s = fresh();
    expect(redactReducer(s, { type: 'HANDOFF_STARTED' })).toBe(s);
  });
});

describe('PDK-186: the question before a save', () => {
  const asking = { action: 'download', at: 'toolbar' } as const;
  const ask: RedactAction = { type: 'SAVE_ASKED', asking };
  const withSelected = () => run(fresh(), addCommit([box('a')]), { type: 'BOX_SELECTED', id: 'a' });

  it('SAVE_ASKED sets the question, lets go of the selected box and closes the places note', () => {
    const before = withSelected();
    expect(before.selection.selectedBoxId).toBe('a');
    expect(before.places).not.toBeNull();
    const s = run(before, ask);
    expect(s.asking).toEqual(asking);
    expect(s.selection).toEqual({ activeBoxId: null, selectedBoxId: null });
    expect(s.places).toBeNull();
  });

  it('SAVE_ASK_CLOSED clears the question and changes nothing else', () => {
    const asked = run(withSelected(), ask);
    expect(run(asked, { type: 'SAVE_ASK_CLOSED' })).toEqual({ ...asked, asking: null });
  });

  it('PLACE_REACHED records the place that was skipped on the way, once, where the count reads it too (PDK-233)', () => {
    const walked = run(load(fresh()), { type: 'PLACE_REACHED', id: 'c', skipped: 'b' }, { type: 'PLACE_REACHED', id: 'c', skipped: 'b' }, { type: 'PLACE_REACHED', id: 'd' });
    expect(walked.skippedPlaces).toEqual(['b']);
  });

  it('PLACES_LET_GO adds the places after those already skipped, clears the question and is not an edit', () => {
    const asked = run(load(fresh(), { skipped: ['1:8-20'] }), ask);
    const s = run(asked, { type: 'PLACES_LET_GO', ids: ['3:0-12', '3:13-19'] });
    expect(s.skippedPlaces).toEqual(['1:8-20', '3:0-12', '3:13-19']);
    expect(s.asking).toBeNull();
    expect(s.edits.documentRevision).toBe(asked.edits.documentRevision);
  });

  it.each<[string, RedactAction]>([
    ['an undo', { type: 'UNDO' }],
    ['a box added', addCommit([box('b')], 1)],
  ])('%s clears the question', (_label, edit) => {
    const asked = run(withSelected(), ask);
    const s = run(asked, edit);
    expect(s.edits.documentRevision).toBeGreaterThan(asked.edits.documentRevision);
    expect(s.asking).toBeNull();
  });

  it('FILE_INITIALIZED clears the question', () => {
    expect(load(run(withSelected(), ask)).asking).toBeNull();
  });
});

describe('the view', () => {
  it('FULLSCREEN_CHANGED and PSEUDO_FULLSCREEN_CHANGED set their flags; either makes fullscreen active', () => {
    const real = redactReducer(fresh(), { type: 'FULLSCREEN_CHANGED', active: true });
    expect(real.view.isFullscreen).toBe(true);
    expect(isFullscreenActive(real)).toBe(true);
    expect(redactReducer(real, { type: 'FULLSCREEN_CHANGED', active: true })).toBe(real);
    const pseudo = redactReducer(fresh(), { type: 'PSEUDO_FULLSCREEN_CHANGED', active: true });
    expect(pseudo.view.isPseudoFullscreen).toBe(true);
    expect(isFullscreenActive(pseudo)).toBe(true);
    expect(isFullscreenActive(redactReducer(pseudo, { type: 'PSEUDO_FULLSCREEN_CHANGED', active: false }))).toBe(false);
  });

  it('ANNOUNCED sets the live-region text', () => {
    expect(redactReducer(fresh(), { type: 'ANNOUNCED', message: 'Added blur box.' }).view.announcement).toBe('Added blur box.');
  });
});

describe('selectors', () => {
  it('brushKindOf is the armed Blur or Whiteout in brush mode only', () => {
    const brushMode = { type: 'BRUSH_CHOSEN', brush: { mode: 'brush', size: 12 }, carriedPatch: {} } as const;
    expect(brushKindOf(run(fresh(), { type: 'TOOL_ARMED', tool: 'blur', locked: false }))).toBeNull();
    expect(brushKindOf(run(fresh(), brushMode, { type: 'TOOL_ARMED', tool: 'blur', locked: false }))).toBe('blur');
    expect(brushKindOf(run(fresh(), brushMode, { type: 'TOOL_ARMED', tool: 'whiteout', locked: false }))).toBe('whiteout');
    expect(brushKindOf(run(fresh(), brushMode, { type: 'TOOL_ARMED', tool: 'blackout', locked: false }))).toBeNull();
    expect(brushKindOf(run(fresh(), brushMode))).toBeNull();
  });

  it('hasUnsavedWork is work no copy has: none without marks, none once taken, and again after an edit', () => {
    const marked = run(load(fresh(), { restored: true, elements: [box('a')] }), { type: 'FILE_LOADED' });
    expect(hasUnsavedWork(load(fresh()))).toBe(false);
    expect(hasUnsavedWork(marked)).toBe(true);
    // A copy made for a share that was never opened, or for Drive before the sign-in, is not in anyone's hands.
    const made = run(marked, { type: 'EXPORT_STARTED', announcement: '' }, { type: 'EXPORT_MADE', copy: { blob: new Blob(), name: 'a.pdf' } }, { type: 'EXPORT_DELIVERED', announcement: '' });
    expect(hasUnsavedWork(made)).toBe(true);
    expect(hasUnsavedWork(run(made, { type: 'NOTED', did: { action: 'get_file', to: 'drive' } }))).toBe(true);
    const taken = run(made, { type: 'NOTED', did: { action: 'get_file', to: 'download' } });
    expect(hasUnsavedWork(taken)).toBe(false);
    expect(hasUnsavedWork(run(taken, addCommit([box('b')], 1)))).toBe(true);
    expect(hasUnsavedWork(load(taken, { restored: true, elements: [box('a')] }))).toBe(true);
  });

  it('restoredNoteVisible holds until the first edit', () => {
    const s = load(fresh(), { restored: true, elements: [box('a')] });
    expect(restoredNoteVisible(s)).toBe(true);
    expect(restoredNoteVisible(run(s, addCommit([box('b')], 1)))).toBe(false);
  });
});

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    if (value instanceof Map || value instanceof Set) return value;
    if (value instanceof File || value instanceof Blob) return value;
    for (const child of Object.values(value as object)) deepFreeze(child);
  }
  return value;
}

describe('reducer purity', () => {
  const a = box('a');
  const withBox = () => run(fresh(), addCommit([a]));
  const undone = () => run(withBox(), { type: 'UNDO' });
  const cases: Array<[string, () => RedactState, RedactAction]> = [
    ['FILE_INITIALIZED', fresh, {
      type: 'FILE_INITIALIZED', file, restored: false, elements: [box('z')], past: [], carried: undefined,
      brush: INIT.brush, activeColor: INIT.activeColor, activeBlurStrength: INIT.activeBlurStrength,
    }],
    ['EDIT_COMMITTED add', fresh, addCommit([box('n')])],
    ['EDIT_COMMITTED remove', withBox, (() => {
      const entry = createActionEntry<RedactElement>({
        operation: 'delete', type: 'DELETE', pageIndex: 0, description: 'Removed',
        elements: captureElementSnapshots([a], (el) => el.id === 'a'),
      });
      return { type: 'EDIT_COMMITTED', edit: { kind: 'remove', ids: new Set(['a']) }, entry } as RedactAction;
    })()],
    ['EDIT_COMMITTED update', withBox, {
      type: 'EDIT_COMMITTED',
      edit: { kind: 'update', changesById: new Map([['a', { left: 40 }]]) },
      entry: createUpdateEntry(a, { left: 40 }, () => 'Moved'),
    }],
    ['UNDO', withBox, { type: 'UNDO' }],
    ['REDO', undone, { type: 'REDO' }],
    ['TOOL_ARMED', fresh, { type: 'TOOL_ARMED', tool: 'blur', locked: true }],
    ['BOX_SELECTED', withBox, { type: 'BOX_SELECTED', id: 'a' }],
    ['EXPORT_STARTED', withBox, { type: 'EXPORT_STARTED', announcement: 'Saving' }],
    ['SAVE_ASKED', withBox, { type: 'SAVE_ASKED', asking: { action: 'download', at: 'page' } }],
    ['SAVE_ASK_CLOSED', () => run(withBox(), { type: 'SAVE_ASKED', asking: { action: 'download', at: 'page' } }), { type: 'SAVE_ASK_CLOSED' }],
    ['PLACES_LET_GO', withBox, { type: 'PLACES_LET_GO', ids: ['1:8-20'] }],
  ];

  it.each(cases)('%s neither throws on a deep-frozen state (so mutates nothing), and returns a new object', (_name, make, action) => {
    const state = deepFreeze(make());
    let next!: RedactState;
    expect(() => { next = redactReducer(state, action); }).not.toThrow();
    expect(next).not.toBe(state);
  });
});

describe('EDIT_COMMITTED history coalescing', () => {
  const moveEntry = (el: RedactElement, changes: Partial<RedactElement>, timestamp: number) => {
    const entry = createUpdateEntry(el, changes, () => 'Moved');
    if (!entry) throw new Error('expected an entry');
    return { ...entry, timestamp };
  };
  const moveCommit = (el: RedactElement, left: number, timestamp: number): RedactAction => ({
    type: 'EDIT_COMMITTED',
    edit: { kind: 'update', changesById: new Map([[el.id, { left }]]) },
    entry: moveEntry(el, { left }, timestamp),
  });

  it('two moves of the same box inside the window fold into one history entry', () => {
    const a = box('a', { left: 1 });
    let s = run(fresh(), addCommit([a]));
    const t0 = s.edits.history.past[0].timestamp + 10_000;
    s = run(s, moveCommit(a, 20, t0), moveCommit({ ...a, left: 20 }, 40, t0 + 100));
    expect(s.edits.history.past).toHaveLength(2);
    const top = s.edits.history.past[0];
    expect(top.operation).toBe('update');
    assert(top.operation === 'update');
    expect(top.updates[0].before).toEqual({ left: 1 });
    expect(top.updates[0].after).toEqual({ left: 40 });
    expect(s.edits.elements[0].left).toBe(40);
    expect(s.edits.documentRevision).toBe(3);
  });

  it('a move outside the window stays its own entry', () => {
    const a = box('a', { left: 1 });
    let s = run(fresh(), addCommit([a]));
    const t0 = s.edits.history.past[0].timestamp + 10_000;
    s = run(s, moveCommit(a, 20, t0), moveCommit({ ...a, left: 20 }, 40, t0 + 501));
    expect(s.edits.history.past).toHaveLength(3);
  });

  it('a net-zero fold drops the step as historyStack defines it, yet still advances the revision', () => {
    const a = box('a', { left: 1 });
    let s = run(fresh(), addCommit([a]));
    const t0 = s.edits.history.past[0].timestamp + 10_000;
    s = run(s, moveCommit(a, 20, t0));
    expect(s.edits.history.past).toHaveLength(2);
    const revisionBefore = s.edits.documentRevision;
    s = run(s, moveCommit({ ...a, left: 20 }, 1, t0 + 100));
    expect(s.edits.history.past).toHaveLength(1);
    expect(s.edits.history.past[0].operation).toBe('add');
    expect(s.edits.elements[0].left).toBe(1);
    expect(s.edits.documentRevision).toBe(revisionBefore + 1);
  });
});

describe('RED-60: Remove it is an undoable edit', () => {
  const placeEntry = (id = 'rp1', text = 'secret'): PlaceHistoryEntry => ({
    id, type: 'REMOVE_PLACE', operation: 'remove-place', pageIndex: 0,
    description: `Removed ${text}`, timestamp: 1, place: { kind: 'title', text },
  });

  it('PLACE_REMOVED pushes the entry, clears the future, bumps the revision and announces', () => {
    let s = load();
    s = run(s, addCommit([box('a')]), { type: 'UNDO' });
    expect(canRedo(s)).toBe(true);
    const rev = s.edits.documentRevision;
    s = run(s, { type: 'PLACE_REMOVED', entry: placeEntry() });
    expect(s.edits.history.past[0].id).toBe('rp1');
    expect(s.edits.history.future).toEqual([]);
    expect(s.edits.documentRevision).toBe(rev + 1);
    expect(s.view.announcement).toBe('Removed secret');
    expect(selectRemovedPlaces(s)).toEqual([{ kind: 'title', text: 'secret' }]);
  });

  it('undo leaves elements alone and drops the place; redo brings it back', () => {
    let s = load(fresh(), { elements: [box('a')] });
    s = run(s, { type: 'PLACE_REMOVED', entry: placeEntry() });
    const rev = s.edits.documentRevision;
    s = run(s, { type: 'UNDO' });
    expect(s.edits.elements.map((e) => e.id)).toEqual(['a']);
    expect(selectRemovedPlaces(s)).toEqual([]);
    expect(s.edits.documentRevision).toBe(rev + 1);
    s = run(s, { type: 'REDO' });
    expect(s.edits.elements.map((e) => e.id)).toEqual(['a']);
    expect(selectRemovedPlaces(s)).toHaveLength(1);
  });

  it('details start empty; DETAIL_EDITED and DETAIL_RESTORED set and clear one id without a revision bump', () => {
    let s = load();
    expect(s.edits.details).toEqual({});
    const rev = s.edits.documentRevision;
    s = run(s, { type: 'DETAIL_EDITED', id: 'author', edit: { action: 'delete' } }, { type: 'DETAIL_EDITED', id: 'title', edit: { action: 'alter', value: 'X' } });
    expect(selectDetailEdits(s)).toEqual({ author: { action: 'delete' }, title: { action: 'alter', value: 'X' } });
    s = run(s, { type: 'DETAIL_EDITED', id: 'title', edit: { action: 'delete' } });
    expect(s.edits.details.title).toEqual({ action: 'delete' });
    s = run(s, { type: 'DETAIL_RESTORED', id: 'author' }, { type: 'DETAIL_RESTORED', id: 'zzz' });
    expect(Object.keys(s.edits.details)).toEqual(['title']);
    expect(s.edits.documentRevision).toBe(rev);
  });

  it('DETAILS_COMMITTED bumps the revision and nothing else', () => {
    const s = run(load(), { type: 'DETAIL_EDITED', id: 'author', edit: { action: 'delete' } });
    const done = run(s, { type: 'DETAILS_COMMITTED' });
    expect(done.edits.documentRevision).toBe(s.edits.documentRevision + 1);
    expect(done.edits.details).toEqual(s.edits.details);
  });

  it('FILE_INITIALIZED takes the places skipped before, else starts with none (PDK-186)', () => {
    expect(load(fresh(), { skipped: ['1:8-20'] }).skippedPlaces).toEqual(['1:8-20']);
    expect(load(fresh()).skippedPlaces).toEqual([]);
  });

  it('FILE_INITIALIZED takes a details preset, else starts empty', () => {
    expect(load(fresh(), { details: { author: { action: 'delete' } } }).edits.details).toEqual({ author: { action: 'delete' } });
    const s = run(load(fresh(), { details: { author: { action: 'delete' } } }), { type: 'FILE_INITIALIZED', file, restored: false, elements: [], past: [], carried: undefined, brush: INIT.brush, activeColor: INIT.activeColor, activeBlurStrength: INIT.activeBlurStrength });
    expect(s.edits.details).toEqual({});
  });
});

describe('a PDF pdf-lib cannot parse (pictures only)', () => {
  it('starts false, is detected idempotently, and accepted separately', () => {
    expect(fresh().document).toMatchObject({ picturesOnly: false, picturesOnlyAccepted: false });
    const detected = redactReducer(fresh(), { type: 'PICTURES_ONLY_DETECTED' });
    expect(detected.document).toMatchObject({ picturesOnly: true, picturesOnlyAccepted: false });
    expect(redactReducer(detected, { type: 'PICTURES_ONLY_DETECTED' })).toBe(detected);
    const accepted = redactReducer(detected, { type: 'PICTURES_ONLY_ACCEPTED' });
    expect(accepted.document).toMatchObject({ picturesOnly: true, picturesOnlyAccepted: true });
    expect(redactReducer(accepted, { type: 'PICTURES_ONLY_ACCEPTED' })).toBe(accepted);
  });

  it('resets when a new file is opened', () => {
    const s = run(load(), { type: 'PICTURES_ONLY_DETECTED' }, { type: 'PICTURES_ONLY_ACCEPTED' });
    expect(load(s).document).toMatchObject({ picturesOnly: false, picturesOnlyAccepted: false });
  });
});
