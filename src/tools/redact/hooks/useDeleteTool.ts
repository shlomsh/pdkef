import { useMemo, useRef, useState } from 'preact/hooks';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { uniqueId } from '#editor/model/ids.ts';
import useDeletableObjects from './useDeletableObjects.js';
import useDeletePreviews from './useDeletePreviews.ts';
import useObjectPreviews from './useObjectPreviews.ts';
import type { DeletablePdfObject } from '../components/DeletableObjectOverlay.tsx';
import { snapshotRect, type Lift } from '../components/DeleteLift.tsx';
import type { RedactCommands } from './useRedactCommands.ts';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import { deletedSummary } from '../lib/deleteMarquee.ts';
import { isDeleteElement, type RedactElement } from '../lib/redactElements.ts';
import { restOfImage, sharedImageMessage } from '../lib/sameImage.ts';
import { isTwin } from '../lib/twins.ts';
import { spanKey } from '../lib/spanKey.ts';
import { pageCanvas } from '../lib/pageCanvas.ts';

// See redactElements.ts's own comment on RedactElement for why the
// island's element type, not RedactElement, is what this hook takes.
type RedactElementLike = RedactElement;

export interface UseDeleteToolDeps {
  elements: readonly RedactElementLike[];
  file: File | null;
  fileBytes: ArrayBuffer | null;
  pdfDocument: PDFDocumentProxy | null;
  pageWrapperRefs: { current: (HTMLDivElement | null)[] };
  add: RedactCommands<RedactElementLike>['add'];
  announce: (message: string) => void;
  disarmTool: () => void;
  /** pdf-lib cannot parse the file, so there is nothing to list. */
  onPicturesOnly?: () => void;
  /** True while Delete is the armed tool; the first time it is, the scan and the text read begin. */
  deleteArmed?: boolean;
  /** Told the first mark of a deletion that took out text, for the note about the same phrase elsewhere (PDK-227). */
  onDeleted?: (id: string) => void;
}

interface MarkOptions {
  summary?: string;
  /** From the note, which has its own Undo and is already open. */
  fromNote?: boolean;
}

export interface UseDeleteToolResult {
  deletableObjects: DeletablePdfObject[];
  markedForDeletionIds: ReadonlySet<string>;
  deletePreviews: ReadonlyMap<number, PDFDocumentProxy>;
  lifts: Lift[];
  finishLift: (id: string) => void;
  clearLifts: () => void;
  markObject: (object: DeletablePdfObject) => void;
  markObjects: (objects: readonly DeletablePdfObject[], options?: MarkOptions) => void;
}

/**
 * RED-14: the Delete tool's own state - what it can offer to click on, what's
 * already queued, the "what you see is what you save" previews (RED-13), and
 * the lift-off animation for the object just marked. Moved out of the island
 * wholesale; PdfRedactTool.tsx still renders DeleteLift/DeletableObjectOverlay,
 * reading everything else from here.
 */
export default function useDeleteTool(deps: UseDeleteToolDeps): UseDeleteToolResult {
  const { elements, file, fileBytes, pdfDocument, pageWrapperRefs, add, announce, disarmTool, onPicturesOnly, deleteArmed = false, onDeleted } = deps;
  const t = useRedactMessages();

  // ENC-02: both pdf-lib readers wait for pdf.js to have opened the document, so a protected file
  // (which pdf-lib refuses) never reaches PDFDocument.load.
  // What the Delete tool can offer to click on: images and text runs the PDF
  // itself stores as a single object, found by parsing the source file's own
  // content streams (not what's on the page after any edits this session has
  // queued - the source never changes until export, only `elements` does).
  // RED-16: each text object carries the words pdf.js reads in its box, so the
  // hover label, the mark's preview and the saved-file check's deleted term all
  // say what the page shows, Hebrew in reading order.
  // PDK-165: neither the scan nor the text read starts until Delete is first picked for this
  // file, and once wanted it stays wanted for that file (disarming never undoes it).
  const wanted = useRef<{ file: File | null; value: boolean }>({ file, value: false });
  if (wanted.current.file !== file) wanted.current = { file, value: false };
  // PDK-179: a file with Delete marks wants the scan too, so Fix it can delete a repeat the same way after a reload.
  if (deleteArmed || elements.some((element) => element.type === 'delete')) wanted.current.value = true;
  const deleteWanted = wanted.current.value;
  const deletableObjects: DeletablePdfObject[] = useObjectPreviews(pdfDocument, useDeletableObjects(file, pdfDocument ? fileBytes : null, onPicturesOnly, deleteWanted), deleteWanted);
  // RED-13: a page with Delete marks renders from the same rewritten content
  // the download writes, so the deleted text/image disappears on screen
  // rather than only being outlined.
  const deletePreviews = useDeletePreviews(pdfDocument ? fileBytes : null, elements);
  const [lifts, setLifts] = useState<Lift[]>([]);
  // A mark is found by the bytes it removes, as the save finds it: an id counts what the scan listed before it, so
  // a mark saved by an older scan can carry another object's. With the twins of what is marked: they leave with it
  // (resolveDeletions), so nothing is left there to click.
  const markedForDeletionIds = useMemo(() => {
    const placeOf = (item: Parameters<typeof spanKey>[0] & { pageIndex: number }) => `${item.pageIndex}:${spanKey(item)}`;
    const places = new Set(elements.flatMap((element) => (element.type === 'delete' ? [placeOf(element)] : [])));
    const marked = deletableObjects.filter((object) => places.has(placeOf(object)));
    return new Set(deletableObjects.filter((object) => (
      places.has(placeOf(object)) || marked.some((unit) => isTwin(unit, object))
    )).map((object) => object.id));
  }, [elements, deletableObjects]);

  // Delete tool: clicking a highlighted object queues it for removal by
  // recording the byte span pdfObjects.js found for it. A marked object
  // renders no hover target of its own (DeletableObjectOverlay filters it
  // out), so this is only ever reached for an object not yet queued.
  const markObjects = (picks: readonly DeletablePdfObject[], options: MarkOptions = {}) => {
    if (picks.length === 0) return;
    // Each place once: a twin goes with the one marked before it, and the message counts what a person sees.
    let objects: DeletablePdfObject[] = [];
    for (const pick of picks) {
      if (objects.some((object) => isTwin(object, pick))) continue;
      // A piece of a Form drawn more than once takes the others in its place with it, and never the reverse.
      if (pick.repeatDepth) objects = objects.filter((object) => !isTwin(pick, object));
      objects.push(pick);
    }
    // RED-13: each object lifts off the page once the page is drawn without it.
    const reducedMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const newLifts: Lift[] = [];
    const created: RedactElementLike[] = objects.map((object) => {
      const id = uniqueId();
      const image = reducedMotion ? null : snapshotRect(pageCanvas(pageWrapperRefs.current[object.pageIndex]), object.rect);
      if (image) {
        newLifts.push({
          id, pageIndex: object.pageIndex, rect: object.rect, image,
          paintedFrom: deletePreviews.get(object.pageIndex) ?? pdfDocument,
        });
      }
      return {
        id,
        pageIndex: object.pageIndex,
        type: 'delete',
        sourceObjectId: object.id,
        kind: object.kind,
        preview: object.preview,
        left: object.rect.left,
        top: object.rect.top,
        width: object.rect.width,
        height: object.rect.height,
        start: object.start,
        end: object.end,
        formPath: object.formPath ?? [],
      };
    });
    if (newLifts.length) setLifts((prev) => [...prev, ...newLifts]);
    // RED-33: one drag is one history entry, so one undo restores them all.
    const summary = options.summary ?? deletedSummary(objects, t);
    // RED-26: one image that other pages also draw offers "Every page" on the
    // chip, which says so; the history entry keeps the plain summary.
    let chipMessage: string | undefined;
    let undoExtra: { label: string; onSelect: () => void } | undefined;
    if (!options.summary && objects.length === 1) {
      const { rest: draws, otherPages } = restOfImage(deletableObjects, markedForDeletionIds, objects[0]);
      // The pick's own twins are not marked yet on this render, and they leave with it.
      const rest = draws.filter((draw) => !isTwin(objects[0], draw));
      if (otherPages > 0) {
        chipMessage = sharedImageMessage(otherPages, t);
        // Through a ref: this runs on a later render, and `add` must see that render's elements.
        undoExtra = { label: t.deleted.everyPageLabel, onSelect: () => latest.current(rest, { summary: t.deleted.everyPageMessage }) };
      }
    }
    add(created, { type: 'ADD_DELETE', description: summary, undoChip: !options.fromNote, undoExtra, chipMessage });
    announce(`${chipMessage ?? summary}.`);
    // Marking is this tool's placement, so it spends the arming.
    disarmTool();
    const words = created.find((el) => isDeleteElement(el) && el.kind !== 'image' && el.preview);
    if (words && !options.fromNote) onDeleted?.(words.id);
  };
  const latest = useRef(markObjects);
  latest.current = markObjects;
  const markObject = (object: DeletablePdfObject) => markObjects([object]);

  const finishLift = (id: string) => setLifts((prev) => prev.filter((lift) => lift.id !== id));
  // The island calls this on file load, where it used to call setLifts([])
  // directly: a lift from the last file must never show over this one.
  const clearLifts = () => setLifts([]);

  return { deletableObjects, markedForDeletionIds, deletePreviews, lifts, finishLift, clearLifts, markObject, markObjects };
}
