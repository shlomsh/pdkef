import type { EditorElement, ElementType } from '../model/editorModel.ts';
import type { DocumentStyle } from '../model/documentStyle.ts';
import {
  isActionHistoryEntry, revertHistoryEntries, type ActionHistoryEntry, type HistoryElement,
} from '../model/actionHistory.ts';
import type { PageTurns } from '../geometry/pageTurn.ts';
import { MAX_HISTORY_DEPTH } from '../model/historyStack.ts';
import { getElementDefinition } from './index.ts';
import { hasNumber, hasString, isRecord } from './schema.ts';
import { isBlurStrengthValue, resolveBlurStrength } from '../model/blurStrength.ts';
import { isDateFormatId } from '../text/dateFormat.ts';
// The version constant lives with the draft layer in src/lib/drafts/ (it is
// stamped there); re-exported so the editor-side callers and tests keep one
// name for it. `migrateDraftRecord` below is where a bump gets its step.
import { DRAFT_SCHEMA_VERSION } from '#lib/drafts/draftPolicy.js';
/** @testSeam */
export { DRAFT_SCHEMA_VERSION };

const ELEMENT_TYPES: readonly ElementType[] = [
  'text', 'rectangle', 'ellipse', 'line', 'symbol', 'signature', 'whiteout', 'blackout', 'blur',
  'blurStroke', 'whiteoutStroke', 'highlight', 'comment',
];

/**
 * Redact's queued deletion. Not part of the shared `ElementType` union or
 * registry (that unification is SIGN-14 scope), so it needs its own shape
 * guard here or every real Redact draft carrying one would be quarantined as
 * invalid. `start`/`end` are the byte span in the page's merged content
 * stream, or in the Form XObject stream named by `formPath` (the forms from
 * page to the stream holding the span; absent in older drafts, meaning the
 * page's own content), required because both the download and the on-screen preview
 * (RED-13) key off them - a restored draft missing them would otherwise pass
 * validation and then break the save.
 */
export interface DeleteElement extends HistoryElement {
  type: 'delete';
  sourceObjectId: string;
  kind: string;
  left: number;
  top: number;
  width: number;
  height: number;
  start: number;
  end: number;
  formPath?: string[];
  preview?: string;
  [field: string]: unknown;
}

/** @testSeam */
export type DraftElement = EditorElement | DeleteElement;

function isDeleteElement(value: unknown): value is DeleteElement {
  return isRecord(value) && value.type === 'delete' && hasString(value, 'id')
    && hasNumber(value, 'pageIndex') && hasString(value, 'sourceObjectId') && hasString(value, 'kind')
    && hasNumber(value, 'left') && hasNumber(value, 'top') && hasNumber(value, 'width') && hasNumber(value, 'height')
    && hasNumber(value, 'start') && hasNumber(value, 'end')
    && (value.formPath === undefined
      || (Array.isArray(value.formPath) && value.formPath.every((tag) => typeof tag === 'string')));
}

export function isEditorElement(value: unknown): value is EditorElement {
  if (!isRecord(value) || !hasString(value, 'type')) return false;
  const type = value.type as ElementType;
  return ELEMENT_TYPES.includes(type) && getElementDefinition(type).schema(value);
}

export function isDraftElement(value: unknown): value is DraftElement {
  return isEditorElement(value) || isDeleteElement(value);
}

/**
 * RED-30: a blur `strength` saved as light|medium|strong becomes its number.
 * Idempotent and applied to a record of any version: to the live elements and
 * to every element or patch inside the persisted history (`before`, `after`,
 * and add/delete snapshots), so undo and redo of a pre-slider entry restore
 * the right blur. Nothing here touches history order or length.
 */
function legacyStrengthToNumber<T>(value: T): T {
  if (!isRecord(value) || typeof value.strength !== 'string' || !isBlurStrengthValue(value.strength)) return value;
  return { ...value, strength: resolveBlurStrength(value.strength) };
}

function migrateBlurStrengths(record: Record<string, unknown>): Record<string, unknown> {
  const elements = Array.isArray(record.elements) ? record.elements.map(legacyStrengthToNumber) : record.elements;
  let extra = record.extra;
  if (isRecord(extra) && Array.isArray(extra.actionHistory)) {
    const actionHistory = extra.actionHistory.map((entry) => {
      if (!isRecord(entry)) return entry;
      const updates = Array.isArray(entry.updates)
        ? entry.updates.map((update) => (isRecord(update)
          ? { ...update, before: legacyStrengthToNumber(update.before), after: legacyStrengthToNumber(update.after) }
          : update))
        : entry.updates;
      const captured = Array.isArray(entry.elements)
        ? entry.elements.map((item) => (isRecord(item) ? { ...item, element: legacyStrengthToNumber(item.element) } : item))
        : entry.elements;
      return { ...entry, ...(updates !== undefined ? { updates } : {}), ...(captured !== undefined ? { elements: captured } : {}) };
    });
    extra = { ...extra, actionHistory };
  }
  return { ...record, ...(elements !== undefined ? { elements } : {}), ...(extra !== undefined ? { extra } : {}) };
}

/**
 * SIGN-44: a comment became its own element. A highlight with a non-blank `comment` splits into the
 * highlight plus a comment element `<id>-comment` anchored to it (same page and box, same
 * `commentedAt`), placed right after it; a blank comment element is dropped. History follows:
 * `comment`/`commentedAt` leave a highlight's update entries (an emptied entry is dropped) and its
 * snapshots. Only highlights are touched, so a comment element's own history stays as written.
 * Idempotent and applied to a record of any version.
 */
const LEGACY_COMMENT_KEYS = ['comment', 'commentedAt'] as const;

function withoutLegacyComment<T>(value: T): T {
  if (!isRecord(value) || LEGACY_COMMENT_KEYS.every((key) => !(key in value))) return value;
  const rest = { ...value };
  for (const key of LEGACY_COMMENT_KEYS) delete rest[key];
  return rest;
}

function isHighlightRecord(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && value.type === 'highlight';
}

function splitHighlightComment(element: unknown, present: ReadonlySet<unknown>): unknown[] {
  if (isRecord(element) && element.type === 'comment' && typeof element.comment === 'string' && !element.comment.trim()) return [];
  if (!isHighlightRecord(element)) return [element];
  const highlight = withoutLegacyComment(element);
  if (typeof element.comment !== 'string' || !element.comment.trim()) return [highlight];
  if (present.has(`${String(element.id)}-comment`)) return [highlight];
  const { id, pageIndex, left, top, width, height, comment, commentedAt } = element;
  return [highlight, {
    id: `${String(id)}-comment`, type: 'comment', pageIndex, left, top, width, height, comment,
    ...(commentedAt !== undefined ? { commentedAt } : {}),
    anchor: { kind: 'element', elementId: id },
  }];
}

function highlightIdsIn(elements: unknown[] | undefined, history: unknown[]): Set<unknown> {
  const ids = new Set<unknown>(elements?.filter(isHighlightRecord).map((el) => el.id));
  const snapshots = history.flatMap((entry) => (isRecord(entry) && Array.isArray(entry.elements) ? entry.elements : []));
  for (const item of snapshots) if (isRecord(item) && isHighlightRecord(item.element)) ids.add(item.element.id);
  return ids;
}

function migrateHighlightComments(record: Record<string, unknown>): Record<string, unknown> {
  const elements = Array.isArray(record.elements) ? record.elements : undefined;
  const present = new Set(elements?.map((el) => (isRecord(el) ? el.id : undefined)));
  const split = elements?.flatMap((el) => splitHighlightComment(el, present));
  let extra = record.extra;
  if (isRecord(extra) && Array.isArray(extra.actionHistory)) {
    const highlightIds = highlightIdsIn(elements, extra.actionHistory);
    const actionHistory = extra.actionHistory.flatMap((entry) => {
      if (!isRecord(entry)) return [entry];
      const captured = Array.isArray(entry.elements)
        ? entry.elements.map((item) => (isRecord(item) && isHighlightRecord(item.element) ? { ...item, element: withoutLegacyComment(item.element) } : item))
        : entry.elements;
      if (!Array.isArray(entry.updates)) return [captured === undefined ? entry : { ...entry, elements: captured }];
      const updates = entry.updates.flatMap((update) => {
        if (!isRecord(update) || !highlightIds.has(update.id)) return [update];
        const cleaned = { ...update, before: withoutLegacyComment(update.before), after: withoutLegacyComment(update.after) };
        const size = (part: unknown) => (isRecord(part) ? Object.keys(part).length : 0);
        return size(cleaned.before) + size(cleaned.after) === 0 && size(update.before) + size(update.after) > 0 ? [] : [cleaned];
      });
      return updates.length === 0 && entry.updates.length > 0 ? [] : [{ ...entry, updates }];
    });
    extra = { ...extra, actionHistory };
  }
  return { ...record, ...(split !== undefined ? { elements: split } : {}), ...(extra !== undefined ? { extra } : {}) };
}

/**
 * Version-to-version step function. Records written before this change (or
 * whose `schemaVersion` is behind the current one) pass through every step in
 * order; a record already at `DRAFT_SCHEMA_VERSION` is returned unchanged.
 * Add the next step here, not as a one-off `if` at a call site.
 */
export function migrateDraftRecord(record: unknown): unknown {
  if (!isRecord(record)) return record;
  const version = typeof record.schemaVersion === 'number' ? record.schemaVersion : 0;
  let migrated = record;

  if (version < 1) {
    // Redact wrote elements keyed by `style` before E4.4's flat `type`
    // discriminant. Verbatim behavior moved here from PdfRedactTool.tsx.
    const elements = Array.isArray(migrated.elements)
      ? migrated.elements.map((element) => {
          if (!isRecord(element) || element.type) return element;
          const { style, ...rest } = element as Record<string, unknown>;
          return { ...rest, type: style || 'blackout' };
        })
      : migrated.elements;
    migrated = { ...migrated, elements };
  }

  if (version < 2 && isRecord(migrated.extra) && Array.isArray(migrated.extra.actionHistory)) {
    const liveElements = Array.isArray(migrated.elements) ? migrated.elements : [];
    const actionHistory = migrated.extra.actionHistory.flatMap((candidate) => {
      if (!isRecord(candidate) || !hasString(candidate, 'id') || !hasString(candidate, 'type')) return [];
      const legacySnapshots = Array.isArray(candidate.snapshot) ? candidate.snapshot : null;
      // A legacy deletion retained the element but not its former array index.
      // Appending it would silently change z-order, so it is not a dependable
      // command and is intentionally dropped. Legacy additions are recoverable:
      // their still-live element supplies both the complete snapshot and index.
      if (legacySnapshots) return [];
      const captured = liveElements.flatMap((element, index) => (
        isRecord(element) && element.id === candidate.elementId ? [{ element, index }] : []
      ));
      if (captured.length === 0) return [];
      return [{
        id: candidate.id,
        type: candidate.type,
        operation: legacySnapshots ? 'delete' : 'add',
        pageIndex: candidate.pageIndex,
        description: candidate.description,
        timestamp: candidate.timestamp,
        elements: captured,
      }];
    });
    migrated = { ...migrated, extra: { ...migrated.extra, actionHistory } };
  }

  return { ...migrateHighlightComments(migrateBlurStrengths(migrated)), schemaVersion: DRAFT_SCHEMA_VERSION };
}

/**
 * The document's carried style (SIGN-33), validated one key at a time: a
 * malformed value drops only that key - wrong type, an empty string, a
 * non-positive number, or a value outside its enum - never the whole
 * object, so a corrupt `strokeWidth` cannot cost the document its carried
 * font. `migrateLegacyCarried` below folds a SIGN-32 draft's flat
 * `carriedFont`/`carriedFontSize`/`carriedDirection` fields into this shape.
 * The app-wide style (SIGN-35, preferenceStore.ts's `getAppStyle`) is read
 * back through this same validator.
 */
export function validateDocumentStyle(value: unknown): Partial<DocumentStyle> {
  if (!isRecord(value)) return {};
  const carried: Partial<DocumentStyle> = {};
  if (hasString(value, 'font') && (value.font as string)) carried.font = value.font as string;
  if (hasNumber(value, 'fontSize') && (value.fontSize as number) > 0) carried.fontSize = value.fontSize as number;
  if (value.direction === 'ltr' || value.direction === 'rtl') carried.direction = value.direction;
  if (hasString(value, 'color') && (value.color as string)) carried.color = value.color as string;
  if (value.textAlign === 'left' || value.textAlign === 'center' || value.textAlign === 'right') {
    carried.textAlign = value.textAlign;
  }
  if (typeof value.bold === 'boolean') carried.bold = value.bold;
  if (typeof value.italic === 'boolean') carried.italic = value.italic;
  if (isDateFormatId(value.dateFormat)) carried.dateFormat = value.dateFormat;
  if (value.symbolMark === 'check' || value.symbolMark === 'x' || value.symbolMark === 'dot') {
    carried.symbolMark = value.symbolMark;
  }
  if (hasNumber(value, 'symbolWidth') && (value.symbolWidth as number) > 0) carried.symbolWidth = value.symbolWidth as number;
  if (hasNumber(value, 'strokeWidth') && (value.strokeWidth as number) > 0) carried.strokeWidth = value.strokeWidth as number;
  if (hasString(value, 'whiteoutColor') && (value.whiteoutColor as string)) carried.whiteoutColor = value.whiteoutColor as string;
  if (hasString(value, 'highlightColor') && /^#[0-9a-fA-F]{6}$/.test(value.highlightColor as string)) carried.highlightColor = value.highlightColor as string;
  if (hasNumber(value, 'signatureWidth') && (value.signatureWidth as number) > 0) {
    carried.signatureWidth = value.signatureWidth as number;
  }
  if (value.brushMode === 'box' || value.brushMode === 'brush') carried.brushMode = value.brushMode;
  if (hasNumber(value, 'brushSize') && (value.brushSize as number) >= 2 && (value.brushSize as number) <= 40) {
    carried.brushSize = value.brushSize as number;
  }
  // RED-40: a legacy name resolves to its number, so only numbers are kept.
  if (isBlurStrengthValue(value.blurStrength)) carried.blurStrength = resolveBlurStrength(value.blurStrength);
  return carried;
}

/**
 * A SIGN-32 draft's flat `carriedFont`/`carriedFontSize`/`carriedDirection`
 * restore into `carried.font`/`fontSize`/`direction`, validated the same way
 * as any other key - only when `extra.carried` itself does not already carry
 * that key, so a SIGN-33 draft's own value always wins.
 */
function migrateLegacyCarried(extra: Record<string, unknown>, carried: Partial<DocumentStyle>): Partial<DocumentStyle> {
  const migrated = { ...carried };
  if (migrated.font === undefined && hasString(extra, 'carriedFont') && (extra.carriedFont as string)) {
    migrated.font = extra.carriedFont as string;
  }
  if (migrated.fontSize === undefined && hasNumber(extra, 'carriedFontSize') && (extra.carriedFontSize as number) > 0) {
    migrated.fontSize = extra.carriedFontSize as number;
  }
  if (migrated.direction === undefined && (extra.carriedDirection === 'ltr' || extra.carriedDirection === 'rtl')) {
    migrated.direction = extra.carriedDirection;
  }
  return migrated;
}

interface ValidatedElements<TElement extends HistoryElement = DraftElement> {
  valid: TElement[];
  droppedCount: number;
  /** Set when something was dropped: the closed type names and the checks that failed, for the report. */
  dropped?: { types: string[]; checks: string[] };
}

/** A stored type as a report may name it: one of ours, else `unknown` (a corrupt record can hold anything). */
const typeName = (value: unknown): string => (value === 'delete' || (ELEMENT_TYPES as readonly unknown[]).includes(value) ? value as string : 'unknown');

/**
 * Drops any element that isn't a recognized, well-formed shape instead of
 * throwing - a corrupt or foreign record should lose the offending elements,
 * not take down the whole restore. Logs a summary (never PDF content) when
 * anything was dropped.
 * @testSeam
 */
export function validateDraftElements<TElement extends HistoryElement = DraftElement>(
  elements: unknown[],
  isElement: (value: unknown) => value is TElement = isDraftElement as unknown as (value: unknown) => value is TElement,
): ValidatedElements<TElement> {
  const seenIds = new Set<string>();
  const valid: TElement[] = [];
  const droppedTypes: string[] = [];
  const failedChecks = new Set<string>();
  const drop = (type: unknown, check: string) => {
    droppedTypes.push(typeName(type));
    failedChecks.add(check);
  };

  for (const element of elements) {
    if (!isRecord(element)) {
      drop(undefined, 'not_object');
      continue;
    }
    if (!hasNumber(element, 'pageIndex') || !Number.isInteger(element.pageIndex) || (element.pageIndex as number) < 0) {
      drop(element.type, 'bad_page');
      continue;
    }
    if (!hasString(element, 'id') || !(element.id as string) || seenIds.has(element.id as string)) {
      drop(element.type, 'bad_id');
      continue;
    }
    if (!isElement(element)) {
      drop(element.type, 'bad_shape');
      continue;
    }
    seenIds.add(element.id as string);
    valid.push(element);
  }

  const droppedCount = droppedTypes.length;
  if (droppedCount === 0) return { valid, droppedCount };
  console.error(`draftValidation: dropped ${droppedCount} invalid element(s):`, droppedTypes);
  return { valid, droppedCount, dropped: { types: [...new Set(droppedTypes)], checks: [...failedChecks] } };
}

/**
 * Drops any 'update' history entry whose patches would corrupt an element -
 * `isActionHistoryEntry` checks an update's shape only, never its values, so a
 * persisted `after: { type: 'bogus' }` would otherwise pass validation and
 * crash the renderer the moment Undo or Redo wrote it onto a live element.
 * Walks `history` newest-first from the already-validated live `elements`
 * (history is newest-first, and reverting walks back in time): for an update
 * entry, each changed element is looked up in the walk's current state; if
 * present, both `{ ...element, ...before }` and `{ ...element, ...after }`
 * must be a valid element, or the whole entry is dropped and left unreverted.
 * An update whose element is absent at that point is kept, since applying it
 * is a no-op. Every kept entry (add and delete included) is then reverted
 * into the walk state so older entries are checked against elements as they
 * existed at that point in time - a kept newer delete brings its elements
 * back for an older update on them to be checked against.
 * @testSeam
 */
export function dropUnsafeUpdates<TElement extends HistoryElement>(
  elements: readonly TElement[],
  history: readonly ActionHistoryEntry<TElement>[],
  isElement: (value: unknown) => value is TElement,
): ActionHistoryEntry<TElement>[] {
  let current = elements;
  const kept: ActionHistoryEntry<TElement>[] = [];
  let droppedCount = 0;

  for (const entry of history) {
    if (entry.operation === 'update') {
      const byId = new Map(current.map((element) => [element.id, element]));
      const safe = entry.updates.every((update) => {
        const element = byId.get(update.id);
        if (!element) return true;
        return isElement({ ...element, ...update.before }) && isElement({ ...element, ...update.after });
      });
      if (!safe) {
        droppedCount += 1;
        continue;
      }
    }
    kept.push(entry);
    current = revertHistoryEntries(current, [entry]);
  }

  if (droppedCount > 0) {
    console.error(`draftValidation: dropped ${droppedCount} update(s) that would corrupt an element`);
  }
  return kept;
}

interface ValidatedDraftRecord<TElement extends HistoryElement = DraftElement> {
  fileName: string;
  fileType?: string;
  fileBytes: ArrayBuffer;
  elements: TElement[];
  /** The document's carried style (SIGN-33) is Sign-only; a Redact record
   * simply never carries one, and it comes back undefined for it. */
  /** Set when the restore left something behind, so the caller can report it. */
  dropped?: DraftDrops;
  extra?: {
    actionHistory?: ActionHistoryEntry<TElement>[];
    carried?: Partial<DocumentStyle>;
    /** RED-59: Redact's edits to the file's details, by detail id. */
    details?: DetailEdits;
    /** PDK-186: places Redact's person skipped, by place id. */
    skipped?: string[];
    /** SIGN-43: clockwise quarter turns by page index; Sign only. */
    pageTurns?: PageTurns;
    /** The elements include annotations read out of the source PDF, which is stored with them still in it. */
    readBack?: true;
  };
}

/** What a restore left behind: counts, closed type names and the checks that failed. */
export interface DraftDrops {
  marks: number;
  types: string[];
  checks: string[];
  undoSteps: number;
}

/** Which top-level check makes a record unusable as a draft, or null when it can be restored. */
export function draftRecordProblem(record: unknown): 'not_a_record' | 'no_file_name' | 'no_file_bytes' | null {
  if (!isRecord(record)) return 'not_a_record';
  if (!hasString(record, 'fileName') || !(record.fileName as string)) return 'no_file_name';
  return isNonEmptyArrayBuffer(record.fileBytes) ? null : 'no_file_bytes';
}

/** SIGN-43: an object of integer page index -> 1|2|3; any other entry is dropped, a non-record is `{}`. */
function validatePageTurns(value: unknown): PageTurns {
  const turns: Record<number, 1 | 2 | 3> = {};
  if (!isRecord(value)) return turns;
  for (const [key, turn] of Object.entries(value)) {
    const index = Number(key);
    if (Number.isInteger(index) && index >= 0 && String(index) === key && (turn === 1 || turn === 2 || turn === 3)) {
      turns[index] = turn;
    }
  }
  return turns;
}

/** PDK-186: only the strings are place ids; anything but an array is `[]`. */
function validateSkipped(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
}

/** RED-59: a detail edit is a delete or an alter with a string value. */
type DetailEdit = { action: 'delete' } | { action: 'alter'; value: string };
export type DetailEdits = Record<string, DetailEdit>;

/** Each key is checked on its own; anything unusable is dropped, a non-record is `{}`. */
const UNSAFE_DETAIL_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function validateDetailEdits(value: unknown): DetailEdits {
  // Null prototype: a stored key can never reach Object.prototype. A blank
  // alter would blank the field on export, so it is dropped (value kept as given).
  const out: DetailEdits = Object.create(null);
  if (!isRecord(value)) return out;
  for (const [id, edit] of Object.entries(value)) {
    if (UNSAFE_DETAIL_KEYS.has(id) || !isRecord(edit)) continue;
    if (edit.action === 'delete') out[id] = { action: 'delete' };
    else if (edit.action === 'alter' && typeof edit.value === 'string' && edit.value.trim() !== '') {
      out[id] = { action: 'alter', value: edit.value };
    }
  }
  return out;
}

function isNonEmptyArrayBuffer(value: unknown): value is ArrayBuffer {
  // Duck-typed rather than `instanceof ArrayBuffer` - an ArrayBuffer crossing a
  // realm boundary (e.g. Node's TextEncoder vs. jsdom's window.ArrayBuffer,
  // seen under Vitest) fails `instanceof` despite being a real ArrayBuffer.
  return isRecord(value) && typeof value.byteLength === 'number' && value.byteLength > 0;
}

/**
 * Top-level shape check, then validates `elements`. Returns `null` for
 * anything unusable as a draft (matching the existing "falsy fileBytes means
 * no draft" restore behavior), never throws.
 */
export function validateDraftRecord(record: unknown): ValidatedDraftRecord | null;
export function validateDraftRecord<TElement extends HistoryElement>(
  record: unknown,
  isElement: (value: unknown) => value is TElement,
): ValidatedDraftRecord<TElement> | null;
export function validateDraftRecord<TElement extends HistoryElement = DraftElement>(
  record: unknown,
  isElement: (value: unknown) => value is TElement = isDraftElement as unknown as (value: unknown) => value is TElement,
): ValidatedDraftRecord<TElement> | null {
  if (!isRecord(record) || draftRecordProblem(record)) return null;

  const elements = Array.isArray(record.elements) ? record.elements : [];
  const { valid, droppedCount, dropped } = validateDraftElements(elements, isElement);
  const rawHistory = isRecord(record.extra) && Array.isArray(record.extra.actionHistory)
    ? record.extra.actionHistory
    : [];
  const actionHistory = rawHistory.filter((entry): entry is ActionHistoryEntry<TElement> => (
    isActionHistoryEntry(entry, isElement)
  ));
  if (actionHistory.length !== rawHistory.length) {
    console.error(`draftValidation: dropped ${rawHistory.length - actionHistory.length} invalid history command(s)`);
  }
  // Each command is checked on its own (isActionHistoryEntry), so a malformed
  // 'update' drops alone and the rest of the history survives. Shape alone
  // does not catch a corrupted value (an `after.type` of a real string that
  // is not a real type), so dropUnsafeUpdates checks each update's patches
  // against the walked element state before a later undo/redo can write them
  // onto a live element.
  const safeHistory = dropUnsafeUpdates(valid, actionHistory, isElement);
  const undoSteps = rawHistory.length - safeHistory.length;
  // The depth cap pushCommand keeps is applied here too, so a draft saved
  // before UNDO-04 capped it comes back no deeper than one saved after.
  safeHistory.splice(MAX_HISTORY_DEPTH);
  // SIGN-33: Sign-only, optional - a Redact record or a draft written before
  // this existed simply has none, and it comes back undefined rather than
  // failing the whole restore. Each key is validated on its own
  // (validateDocumentStyle), and a SIGN-32 draft's flat carriedFont/
  // carriedFontSize/carriedDirection fields migrate into it.
  const carried: Partial<DocumentStyle> | undefined = isRecord(record.extra)
    ? migrateLegacyCarried(record.extra, validateDocumentStyle(record.extra.carried))
    : undefined;

  const details = validateDetailEdits(isRecord(record.extra) ? record.extra.details : undefined);

  return {
    fileName: record.fileName as string,
    fileType: typeof record.fileType === 'string' ? record.fileType : undefined,
    fileBytes: record.fileBytes as ArrayBuffer,
    elements: valid,
    ...(droppedCount || undoSteps ? { dropped: { marks: droppedCount, types: dropped?.types ?? [], checks: dropped?.checks ?? [], undoSteps } } : {}),
    extra: isRecord(record.extra)
      ? {
          actionHistory: safeHistory, carried, details, skipped: validateSkipped(record.extra.skipped), pageTurns: validatePageTurns(record.extra.pageTurns),
          ...(record.extra.readBack === true ? { readBack: true as const } : {}),
        }
      : undefined,
  };
}
