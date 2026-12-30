import { uniqueId } from './ids.ts';

/** Minimum identity required by the shared undo command model. */
export interface HistoryElement {
  id: string;
  pageIndex: number;
}

/**
 * An immutable element capture at its original position in the editor's flat
 * paint-order array. Lower indexes paint first; restoring at this index
 * therefore restores the original stacking order as well as the element.
 */
interface HistoryElementSnapshot<TElement extends HistoryElement = HistoryElement> {
  element: TElement;
  index: number;
}

type SnapshotOperation = 'add' | 'delete';
/**
 * One element's change, as the fields that changed and nothing else: `before`
 * holds their values as they were, `after` as they became. A key that was
 * absent before is present in `before` with the value `undefined`, so
 * reverting clears it again. Only the changed fields are kept (never the
 * whole element) because a signature's image would otherwise be copied twice
 * into every persisted move.
 */
export interface ElementUpdate<TElement extends HistoryElement = HistoryElement> {
  id: string;
  before: Partial<TElement>;
  after: Partial<TElement>;
}

interface HistoryEntryBase {
  id: string;
  type: string;
  /**
   * The page the action started from (e.g. where the user clicked). For a
   * snapshot entry this is not a guarantee that every snapshot lives on this
   * page: an add or delete can place or remove elements across several pages
   * (e.g. "repeat on every page"), each snapshot carrying its own
   * `element.pageIndex`.
   */
  pageIndex: number;
  /** The entry's label, e.g. "Moved signature". Every entry has one. */
  description: string;
  timestamp: number;
}

/**
 * An add or a delete. Both retain complete snapshots so persisted history is
 * self-contained and redo never reconstructs an element from live editor
 * state. Snapshots need not all share `entry.pageIndex` - an entry may add or
 * remove elements across multiple pages in one step.
 */
interface SnapshotHistoryEntry<TElement extends HistoryElement = HistoryElement> extends HistoryEntryBase {
  operation: SnapshotOperation;
  elements: HistoryElementSnapshot<TElement>[];
  /** Names the typing that placed (or emptied) this text, which is one step with it: see `foldIntoPlacement`. */
  group?: string;
}

/**
 * A move, resize, style change or text edit (UNDO-04). `group` names a text
 * edit session: consecutive entries in the same group are one step however
 * long the typing took (see `canCoalesce`).
 */
export interface UpdateHistoryEntry<TElement extends HistoryElement = HistoryElement> extends HistoryEntryBase {
  operation: 'update';
  updates: ElementUpdate<TElement>[];
  group?: string;
}

/**
 * A place outside page content that a saved file carried (a comment, a title,
 * an attachment...). Declared here because the editor must not import from a
 * tool; the Redact check's `SavedPlace` is structurally the same.
 */
export interface HistoryPlace {
  kind: string;
  text: string;
  pageIndex?: number;
  removable?: boolean;
}

/**
 * "Remove it" on a place in the saved-file check (RED-60). It changes no
 * element: every export replays it onto the file. `pageIndex` is
 * `place.pageIndex ?? 0`, so a document-level place reports page 0.
 */
export interface PlaceHistoryEntry extends HistoryEntryBase {
  operation: 'remove-place';
  place: HistoryPlace;
}

type Matrix = readonly [number, number, number, number, number, number];

/**
 * A page's geometry, structurally the same as geometry/coords.ts's
 * `PageGeometry` (the model may not import geometry code), so one is
 * assignable to the other.
 */
interface TurnedPageGeometry {
  cropBox: { x: number; y: number; width: number; height: number };
  rotation: 0 | 90 | 180 | 270;
  userUnit: number;
  width: number;
  height: number;
  pdfToViewport: Matrix;
  viewportToPdf: Matrix;
  editorToPdf: Matrix;
  pdfToEditor: Matrix;
}

/**
 * SIGN-43: a page turned a quarter turn clockwise. `geometry` is the page's
 * displayed geometry before the turn. It changes no element by itself: the
 * document reducer maps the page's elements and `pageTurns` (undo and redo
 * here pass it over, like 'remove-place').
 */
interface TurnPageHistoryEntry extends HistoryEntryBase {
  operation: 'turn-page';
  type: 'ROTATE_PAGE';
  geometry: TurnedPageGeometry;
  /** Rendered widths of the page's point-anchored text at the press, by element id, in page-width percent of `geometry`. */
  textWidths?: Record<string, number>;
}

/** One atomic, reversible editor command. */
export type ActionHistoryEntry<TElement extends HistoryElement = HistoryElement> =
  | SnapshotHistoryEntry<TElement>
  | UpdateHistoryEntry<TElement>
  | PlaceHistoryEntry
  | TurnPageHistoryEntry;

/** The places of every remove-place entry, in past order. */
export function removedPlaces<TElement extends HistoryElement>(
  past: readonly ActionHistoryEntry<TElement>[],
): HistoryPlace[] {
  return past.flatMap((entry) => (entry.operation === 'remove-place' ? [entry.place] : []));
}

/** Everything in these steps that carries an id: the steps, the elements they captured and the changes they made. */
export function recordsIn<TElement extends HistoryElement>(past: readonly ActionHistoryEntry<TElement>[]): object[] {
  return past.flatMap((entry): object[] => {
    if (entry.operation === 'update') return [entry, ...entry.updates.flatMap((update) => [update, update.before, update.after])];
    return 'elements' in entry ? [entry, ...entry.elements.map(({ element }) => element)] : [entry];
  });
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

type NewActionHistoryEntry<TElement extends HistoryElement> = DistributiveOmit<
  ActionHistoryEntry<TElement>,
  'id' | 'timestamp'
>;

export type HistoryLogger<TElement extends HistoryElement> = (
  operation: SnapshotOperation,
  type: string,
  pageIndex: number,
  description: string,
  elements: HistoryElementSnapshot<TElement>[],
) => void;

/** Captures selected elements without retaining mutable live-state objects. */
export function captureElementSnapshots<TElement extends HistoryElement>(
  elements: readonly TElement[],
  include: (element: TElement) => boolean,
): HistoryElementSnapshot<TElement>[] {
  return elements.flatMap((element, index) => (
    include(element) ? [{ element: { ...element }, index }] : []
  ));
}

/** Captures a newly-created element at the index where it was appended. */
export function captureAddedElement<TElement extends HistoryElement>(
  element: TElement,
  index: number,
): HistoryElementSnapshot<TElement> {
  return { element: { ...element }, index };
}

export function createActionEntry<TElement extends HistoryElement>(
  entry: Omit<SnapshotHistoryEntry<TElement>, 'id' | 'timestamp'>,
): SnapshotHistoryEntry<TElement>;
export function createActionEntry<TElement extends HistoryElement>(
  entry: Omit<UpdateHistoryEntry<TElement>, 'id' | 'timestamp'>,
): UpdateHistoryEntry<TElement>;
export function createActionEntry(
  entry: Omit<TurnPageHistoryEntry, 'id' | 'timestamp'>,
): TurnPageHistoryEntry;
export function createActionEntry<TElement extends HistoryElement>(
  entry: NewActionHistoryEntry<TElement>,
): ActionHistoryEntry<TElement> {
  return { id: uniqueId(), timestamp: Date.now(), ...entry };
}

/** Same-element changes of one kind this close together are one step. */
const COALESCE_WINDOW_MS = 500;

/**
 * Whether `incoming` folds into `top` rather than becoming its own step: both
 * change the same single element, and either they share a text edit session
 * (`group`), or they are the same kind of change to the same fields within
 * COALESCE_WINDOW_MS of the last one folded in (a burst of nudges, A+ presses
 * or colour picks). Bold then Italic in quick succession are both style
 * changes but touch different fields, so they stay two steps.
 */
export function canCoalesce<TElement extends HistoryElement>(
  top: ActionHistoryEntry<TElement>,
  incoming: ActionHistoryEntry<TElement>,
): boolean {
  if (top.operation !== 'update' || incoming.operation !== 'update') return false;
  if (top.updates.length !== 1 || incoming.updates.length !== 1) return false;
  if (top.updates[0].id !== incoming.updates[0].id) return false;
  if (top.group || incoming.group) return top.group === incoming.group;
  const elapsed = incoming.timestamp - top.timestamp;
  return top.type === incoming.type && elapsed >= 0 && elapsed <= COALESCE_WINDOW_MS
    && sameFields(top.updates[0].after, incoming.updates[0].after);
}

function sameFields(a: object, b: object): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => key in b);
}

function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  return typeof a === 'object' && a !== null && typeof b === 'object' && b !== null
    && JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Folds `incoming` into `top` (callers check `canCoalesce` first): the
 * earliest `before` of each field and the latest `after`, labelled and timed
 * as the latest change so a sustained burst keeps folding. Returns null when
 * the folded change is no change at all (nudged right then back), so the
 * step disappears instead of leaving an Undo that does nothing.
 */
export function coalesceUpdates<TElement extends HistoryElement>(
  top: UpdateHistoryEntry<TElement>,
  incoming: UpdateHistoryEntry<TElement>,
): UpdateHistoryEntry<TElement> | null {
  const [earlier] = top.updates;
  const [later] = incoming.updates;
  const before: Partial<TElement> = { ...later.before, ...earlier.before };
  const after: Partial<TElement> = { ...earlier.after, ...later.after };
  const changed = (Object.keys(after) as (keyof TElement)[]).filter((key) => !sameValue(before[key], after[key]));
  if (changed.length === 0) return null;
  const pick = (source: Partial<TElement>) => Object.fromEntries(
    changed.map((key) => [key, source[key]]),
  ) as Partial<TElement>;
  return {
    ...top,
    type: incoming.type,
    description: incoming.description,
    timestamp: incoming.timestamp,
    updates: [{ id: earlier.id, before: pick(before), after: pick(after) }],
  };
}

/**
 * The changed fields of one element as an ElementUpdate, or null when
 * `changes` changes nothing (a tap that ends where it started). `id` and
 * `pageIndex` are identity, never an edit, and are never captured.
 */
export function captureElementUpdate<TElement extends HistoryElement>(
  element: TElement,
  changes: Partial<TElement>,
): ElementUpdate<TElement> | null {
  const before: Partial<TElement> = {};
  const after: Partial<TElement> = {};
  for (const key of Object.keys(changes) as (keyof TElement)[]) {
    if (key === 'id' || key === 'pageIndex' || sameValue(element[key], changes[key])) continue;
    before[key] = element[key];
    after[key] = changes[key];
  }
  return Object.keys(after).length > 0 ? { id: element.id, before, after } : null;
}

/**
 * PDK-208: text typed into an empty field enters the document at its first
 * letter, so the letters after it are part of the same placement. `incoming`
 * folds into the add when both carry its `group`: an update rewrites the
 * snapshot Redo restores, and a delete (the field was emptied again) returns
 * null, because then nothing was ever placed. Undefined when it is no part of
 * that placement.
 */
export function foldIntoPlacement<TElement extends HistoryElement>(
  top: ActionHistoryEntry<TElement>,
  incoming: ActionHistoryEntry<TElement>,
): ActionHistoryEntry<TElement> | null | undefined {
  if (top.operation !== 'add' || !top.group) return undefined;
  if (incoming.operation === 'delete') return incoming.group === top.group ? null : undefined;
  if (incoming.operation !== 'update' || incoming.group !== top.group) return undefined;
  const elements = top.elements.map(({ element, index }) => (
    { element: patchElements([element], incoming.updates, 'after')[0], index }
  ));
  return { ...top, elements };
}

/** Runtime guard used at the persisted-draft boundary. */
export function isActionHistoryEntry<TElement extends HistoryElement>(
  value: unknown,
  isElement: (candidate: unknown) => candidate is TElement,
): value is ActionHistoryEntry<TElement> {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Record<string, unknown>;
  if (typeof entry.id !== 'string' || !entry.id) return false;
  if (typeof entry.type !== 'string' || !entry.type) return false;
  if (!Number.isInteger(entry.pageIndex) || (entry.pageIndex as number) < 0) return false;
  if (typeof entry.description !== 'string') return false;
  if (typeof entry.timestamp !== 'number' || !Number.isFinite(entry.timestamp)) return false;
  if (entry.operation === 'update') return isUpdatePayload(entry);
  if (entry.operation === 'remove-place') return isPlacePayload(entry);
  if (entry.operation === 'turn-page') {
    return entry.type === 'ROTATE_PAGE' && isGeometryPayload(entry.geometry) && isTextWidths(entry.textWidths);
  }
  if (entry.operation !== 'add' && entry.operation !== 'delete') return false;
  if (!isGroup(entry.group)) return false;
  if (!Array.isArray(entry.elements) || entry.elements.length === 0) return false;

  const seenIds = new Set<string>();
  return entry.elements.every((candidate) => {
    if (!candidate || typeof candidate !== 'object') return false;
    const snapshot = candidate as Record<string, unknown>;
    if (!Number.isInteger(snapshot.index) || (snapshot.index as number) < 0) return false;
    if (!isElement(snapshot.element)) return false;
    if (!Number.isInteger(snapshot.element.pageIndex) || snapshot.element.pageIndex < 0) return false;
    if (seenIds.has(snapshot.element.id)) return false;
    seenIds.add(snapshot.element.id);
    return true;
  });
}

/** Absent, or the name of a typing session. */
function isGroup(value: unknown): boolean {
  return value === undefined || (typeof value === 'string' && value !== '');
}

function isPlacePayload(entry: Record<string, unknown>): boolean {
  const place = entry.place;
  if (!place || typeof place !== 'object' || Array.isArray(place)) return false;
  const { kind, text, pageIndex } = place as Record<string, unknown>;
  if (typeof kind !== 'string' || typeof text !== 'string') return false;
  return pageIndex === undefined || (Number.isInteger(pageIndex) && (pageIndex as number) >= 0);
}

function isTextWidths(value: unknown): boolean {
  if (value === undefined) return true;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  return Object.values(value).every((w) => typeof w === 'number' && Number.isFinite(w) && w >= 0);
}

function isGeometryPayload(value: unknown): boolean {
  if (!isPlainRecord(value)) return false;
  const finite = (n: unknown) => typeof n === 'number' && Number.isFinite(n);
  const { cropBox, rotation, userUnit, width, height } = value;
  if (!isPlainRecord(cropBox) || !['x', 'y', 'width', 'height'].every((key) => finite(cropBox[key]))) return false;
  if ((cropBox.width as number) <= 0 || (cropBox.height as number) <= 0) return false; // createPageGeometry throws on an empty box
  if (rotation !== 0 && rotation !== 90 && rotation !== 180 && rotation !== 270) return false;
  if (!finite(userUnit) || !finite(width) || !finite(height)) return false;
  return ['pdfToViewport', 'viewportToPdf', 'editorToPdf', 'pdfToEditor'].every((key) => {
    const matrix = value[key];
    return Array.isArray(matrix) && matrix.length === 6 && matrix.every(finite);
  });
}

const isPlainRecord = (value: unknown): value is Record<string, unknown> => (
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)
);

/**
 * An update carries field changes, not whole elements, so there is nothing
 * for `isElement` to check. What can be checked is that each change is
 * well-formed: a named element, `before` and `after` over the same non-empty
 * set of fields, and never its identity (`id`, `pageIndex`).
 */
function isUpdatePayload(entry: Record<string, unknown>): boolean {
  if (!isGroup(entry.group)) return false;
  if (!Array.isArray(entry.updates) || entry.updates.length === 0) return false;
  const seenIds = new Set<string>();
  return entry.updates.every((candidate) => {
    if (!isPlainRecord(candidate)) return false;
    const { id, before, after } = candidate;
    if (typeof id !== 'string' || !id || seenIds.has(id)) return false;
    if (!isPlainRecord(before) || !isPlainRecord(after)) return false;
    const keys = Object.keys(after);
    if (keys.length === 0 || keys.length !== Object.keys(before).length) return false;
    if (!keys.every((key) => key in before && key !== 'id' && key !== 'pageIndex')) return false;
    seenIds.add(id);
    return true;
  });
}

function restoreSnapshots<TElement extends HistoryElement>(
  elements: readonly TElement[],
  snapshots: readonly HistoryElementSnapshot<TElement>[],
): TElement[] {
  const restored = [...elements];
  const ordered = [...snapshots].sort((a, b) => a.index - b.index);
  for (const { element, index } of ordered) {
    if (restored.some((current) => current.id === element.id)) continue;
    restored.splice(Math.min(index, restored.length), 0, { ...element });
  }
  return restored;
}

/** Writes one side of each update back onto its element; a missing element is left alone. */
function patchElements<TElement extends HistoryElement>(
  elements: readonly TElement[],
  updates: readonly ElementUpdate<TElement>[],
  side: 'before' | 'after',
): TElement[] {
  const patches = new Map(updates.map((update) => [update.id, update[side]]));
  return elements.map((element) => {
    const patch = patches.get(element.id);
    return patch ? { ...element, ...patch } : element;
  });
}

/**
 * Reverts commands in the order supplied. History is newest-first, so passing
 * a filtered history array gives selective undo the same deterministic order
 * as repeatedly pressing Cmd/Ctrl+Z. An 'update' is reverted by writing its
 * `before` fields back, in place, so stacking order never moves.
 */
export function revertHistoryEntries<TElement extends HistoryElement>(
  elements: readonly TElement[],
  entries: readonly ActionHistoryEntry<TElement>[],
): TElement[] {
  return entries.reduce<TElement[]>((current, entry) => {
    if (entry.operation === 'remove-place' || entry.operation === 'turn-page') return current;
    if (entry.operation === 'update') return patchElements(current, entry.updates, 'before');
    if (entry.operation === 'add') {
      const addedIds = new Set(entry.elements.map(({ element }) => element.id));
      return current.filter((element) => !addedIds.has(element.id));
    }
    return restoreSnapshots(current, entry.elements);
  }, [...elements]);
}

/**
 * The exact mirror of revertHistoryEntries, for redo: an 'add' command is
 * reverted by removing its elements and re-applied by restoring their
 * snapshots (the same operation revert uses for 'delete'), and a 'delete'
 * command is reverted by restoring its snapshots and re-applied by removing
 * them again (the same operation revert uses for 'add'). An 'update' is
 * re-applied by writing its `after` fields. Snapshots make this safe either
 * direction without reconstructing live editor state.
 * Entries are applied in the order supplied, oldest-undone-first for a
 * multi-step redo, matching how revertHistoryEntries expects newest-first.
 */
export function applyHistoryEntries<TElement extends HistoryElement>(
  elements: readonly TElement[],
  entries: readonly ActionHistoryEntry<TElement>[],
): TElement[] {
  return entries.reduce<TElement[]>((current, entry) => {
    if (entry.operation === 'remove-place' || entry.operation === 'turn-page') return current;
    if (entry.operation === 'update') return patchElements(current, entry.updates, 'after');
    if (entry.operation === 'delete') {
      const removedIds = new Set(entry.elements.map(({ element }) => element.id));
      return current.filter((element) => !removedIds.has(element.id));
    }
    return restoreSnapshots(current, entry.elements);
  }, [...elements]);
}
