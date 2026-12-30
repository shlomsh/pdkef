import { useEffect, useRef, useState } from 'preact/hooks';
import type { PdfDocument as PDFDocumentProxy, PdfPage as PDFPageProxy } from '#lib/pdf/pdfTypes.ts';
import type { CombRegion, FieldRegion } from '../lib/combPlacement.ts';
import type { PageGeometry } from '#editor/geometry/coords.ts';
import type { TextDirection } from '#editor/model/editorModel.ts';
import { pageTextDirection } from '#editor/text/textDirection.js';
import { readTextItems } from '#lib/pdf/pdfTextItems.ts';
import { describeFormDetectionFailure } from '../lib/formDetectionDetail.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { codeFailed, documentFailed } from '#lib/telemetry/failed.ts';
import { DocumentError } from '#lib/telemetry/diagnosedError.ts';
import type { PageKind, FormDetectionMissing } from '#lib/telemetry/maintenanceEventSchema.ts';

/** A page-percent `{left, top, width, height}` box - what `toPagePercentBox`
 * actually returns, which is `FieldRegion` minus `pageIndex` (the caller's to
 * add, since the transform itself never sees which page it is on). */
type PercentBox = Omit<FieldRegion, 'pageIndex'>;

/**
 * Where the one detection run for the current file got to. `pending` covers
 * both "no file yet" and "still walking"; nothing is claimed about the
 * document until it leaves that state.
 *
 * `unavailable` and `failed` are separate because only one of them is the
 * person's to act on. The detector arrives by dynamic import, `sw.js` serves
 * HTML navigations cache-first, and it deliberately has no `skipWaiting()` -
 * so a shell cached before a deploy goes on asking for chunk names that
 * deploy replaced. The import rejects, and before this the whole thing came
 * out as "this PDF has no fields", permanently, for as long as that shell
 * kept being served. That is a stale copy of the site, not a fact about the
 * document, and reopening the page fixes it. `failed` means the detector
 * really ran on this file and threw, which is ours to fix, not theirs.
 *
 * `not-started` is the one that was never a state at all, and is the hardest
 * kind of bug to see: the effect's own precondition bail. No error is thrown,
 * no catch runs, nothing is logged - if the bytes, the page count or the
 * pdf.js document are not all there when the effect runs, detection simply
 * never happens, and the result is indistinguishable from a form with nothing
 * in it. It is reported only after a grace period, because during a load
 * those three arrive in two separate steps and a bail on the way through is
 * the normal case, not a fault.
 */
export type FormDetectionState = 'pending' | 'done' | 'failed' | 'unavailable' | 'not-started';

/**
 * The printed grids on the loaded PDF, detected once per file.
 *
 * Runs entirely on-device, like everything else here: the bytes are already in
 * memory and nothing is fetched. The detector and `@cantoo/pdf-lib` arrive via
 * a dynamic import for the same reason the serializers do - neither belongs in
 * the editor's initial hydration, and a document with no grids in it should
 * cost nothing but the walk.
 *
 * `cells` (MOBI-11) is the ordinary free-text fields `combs`/`checkboxes`
 * (MOBI-03) deliberately leave alone: a name, an address line, a date written
 * on a blank line - a closed printed cell with no comb teeth and no fixed
 * pitch. Finding them needs the page's own text, on top of its ink, so this
 * hook also takes the already-loading `pdfDocument` (the same `pdfjs`
 * instance `PdfWorkspace` renders pages from) rather than parsing the file a
 * third time. `formCells.js`'s docstring has the detection rules; recall on
 * the two spike forms is 53-67% (see `docs/mobi-10-field-map-spike.md`), so
 * this is an accelerator, same as combs and checkboxes, never a claim of
 * completeness.
 *
 * Two sources feed it, because a form can be either kind or both. The ink
 * detectors above read the page's own drawing operators, which is where a
 * flat form - the kind people are usually sent - puts its boxes. A form that
 * still carries live `/Tx` widgets paints each box inside that widget's own
 * appearance stream instead, so the page stream is blank where the fields
 * are and the ink pass correctly finds nothing; `detectWidgetRegions` reads
 * those widgets' rectangles directly. Our own practice form is the second
 * kind, and the ink pass alone found 1 of its 7 writable fields.
 *
 * Detection failure stays silent *for the person*. This is an accelerator on
 * top of placing a text box by hand, so a PDF whose content stream cannot be
 * walked should leave the editor exactly as it was rather than raise an error
 * about a feature nobody asked for.
 *
 * It is no longer silent for everyone else, and that distinction is the whole
 * of FORM-11. A bare `catch` that reset the regions made "detection threw" and
 * "this PDF has no detectable fields" the same observable state - the exact
 * hole `useFormFieldRegions.wiring.test.js` was written after a total failure
 * went unnoticed through a green build. `detection` below tells the two apart,
 * so the status line can say something honest about each and the caller can
 * report the failure as maintenance telemetry.
 */
export interface FormFieldRegions {
  /**
   * How the walk ended. `done` with every list empty is a real answer about
   * the document ("nothing detectable in it"); `failed` and `unavailable`
   * are answers about the app, and about two different things (see
   * `FormDetectionState`). Only the UI copy and the maintenance telemetry
   * read this - every consumer of the regions themselves treats all three
   * exactly as it treats an empty result, which is what keeps a failure
   * quiet in the editor.
   */
  detection: FormDetectionState;
  /**
   * Whatever `detection: 'failed'` was thrown by, carried so the caller can
   * classify it into a maintenance error code (`classifyExportError`) instead
   * of reporting every failure as the generic one. **Never render it and
   * never send it**: an exception message can quote a filename or a stretch
   * of the document, which is why the telemetry boundary takes the error and
   * emits only a code off a closed list. Absent in every other state.
   */
  detectionError?: unknown;
  /**
   * What page 1 is made of (text, vector ink, an image, or nothing). Set only
   * on `done`, and read only by FORM-35's maintenance telemetry, which counts
   * how often Sign opens an image-only page. **Never shown.**
   */
  pageKind?: PageKind;
  /**
   * One content-free line about the last thing that went wrong for this file,
   * kept even once a later run has succeeded (see `issueRef`). It is already
   * safe to show and to paste into a public issue - either
   * `describeUnmetPreconditions`' own words or a sanitised error line - and
   * it is what the report the status line links to carries. The line itself never shows it.
   */
  detectionIssue?: string;
  /** Which input was missing when detection never started; only on `not-started`. */
  detectionMissing?: FormDetectionMissing;
  combs: CombRegion[];
  checkboxes: FieldRegion[];
  cells: FieldRegion[];
  /**
   * The direction each page's printed text reads in, by page index - what
   * MOBI-06's field-to-field order walks a row by. It comes from the page's
   * own text runs (`dominantTextDirection`), not from the UI locale, because
   * the form decides which of its fields comes first, not the site's language.
   * A page with no letters (a scan) has no entry (undefined).
   */
  pageDirections: Array<TextDirection | undefined>;
  /**
   * Each page's text runs in page percent, by page index, so a press can read the
   * direction of the text under it (a highlight in an English passage of a Hebrew
   * paper). A page without a text layer has no entry.
   */
  pageTextRuns?: Array<Array<{ str: string } & PercentBox> | undefined>;
}

const NONE: FormFieldRegions = { detection: 'pending', combs: [], checkboxes: [], cells: [], pageDirections: [] };
/** The same "no fields" the rest of the editor sees, tagged so the status line
 * and the telemetry can tell it from an honest empty document. */
const FAILED: FormFieldRegions = { ...NONE, detection: 'failed' };
/** The detector itself never arrived - see `FormDetectionState`. */
const UNAVAILABLE: FormFieldRegions = { ...NONE, detection: 'unavailable' };
/** The effect bailed on its own preconditions and never ran - see `FormDetectionState`. */
const NOT_STARTED: FormFieldRegions = { ...NONE, detection: 'not-started' };

/**
 * How long the inputs may be incomplete before that is worth reporting.
 * `loadEditorPdf` sets the bytes in one step and the pdf.js document in a
 * later one, so an incomplete moment is ordinary; an incomplete second and a
 * half after the editor is up is not.
 */
const PRECONDITION_GRACE_MS = 1_500;

/**
 * Which of the effect's three inputs were not there, in one line with no
 * document content in it. The byte length is included deliberately: a
 * zero-length or detached `ArrayBuffer` is a real way to get here, and a size
 * is a number the file row already shows. Bytes themselves never leave this
 * module, and never leave the device at all.
 */
function describeUnmetPreconditions(
  bytes: ArrayBuffer | null,
  numPages: number,
  pdfDocument: PDFDocumentProxy | null,
): string | null {
  const unmet: string[] = [];
  if (!bytes) unmet.push('no bytes');
  else if (bytes.byteLength === 0) unmet.push('0 bytes (empty or detached)');
  if (numPages <= 0) unmet.push('no page count');
  if (!pdfDocument) unmet.push('no pdf.js document');
  if (unmet.length === 0) return null;
  return `Detection did not start: ${unmet.join(', ')}. bytes=${bytes ? bytes.byteLength : 'null'}, pages=${numPages}, document=${pdfDocument ? 'yes' : 'no'}`;
}

/** The same three inputs as a closed-list value for telemetry: the one that was missing, or `several`. */
function whichPreconditionMissing(
  bytes: ArrayBuffer | null,
  numPages: number,
  pdfDocument: PDFDocumentProxy | null,
): FormDetectionMissing {
  const missing: FormDetectionMissing[] = [];
  if (!bytes || bytes.byteLength === 0) missing.push('bytes');
  if (numPages <= 0) missing.push('pages');
  if (!pdfDocument) missing.push('document');
  return missing.length === 1 ? missing[0] : 'several';
}

/** The form field check could not start because the file, its pages or the document was missing. */
class SignFieldCheckNotStarted extends DocumentError {
  constructor({ bytes, pages, hasDocument, missing }: { bytes: number; pages: number; hasDocument: boolean; missing: string }) {
    super('SignFieldCheckNotStarted', 'form field check did not start', { bytes, pages, has_document: hasDocument, missing });
  }
}

/** The reason text stays on the device (console); only the closed value of what was missing is sent. */
function warnNotStarted(reason: string, missing: FormDetectionMissing, facts: { bytes: number; pages: number; has_document: boolean }): void {
  console.warn(reason);
  const notStarted = new SignFieldCheckNotStarted({ bytes: facts.bytes, pages: facts.pages, hasDocument: facts.has_document, missing });
  reportError('sign_form_detection', notStarted, `not_started_${missing}`);
}

/** The named error and step a detection that threw is reported under, or null when there is nothing to report. */
function nameDetectionFailure(
  error: unknown,
  detectorLoaded: boolean,
  facts: { bytes: number; pages: number; stage: string; page: number | 'none' },
) {
  if (detectorLoaded) return { named: documentFailed('SignDetectFields', error, facts), step: 'detect_fields' };
  // Offline is the expected way for the chunk not to come; online it is a stale or broken build.
  if (navigator.onLine === false) return null;
  return { named: codeFailed('SignLoadFieldDetector', error, { asset: 'field_detector' }), step: 'load_detector' };
}

/**
 * Says in the console that detection threw: the sanitised line first, so what a person can relay from the Feedback
 * report and what an engineer reads in the console are the same string; the error object after it, because a console
 * stays on the device and a stack is worth having there.
 */
function warnDetectionFailure(error: unknown, detectorLoaded: boolean): void {
  console.warn(
    detectorLoaded
      ? `Form field detection did not complete for this document. ${describeFormDetectionFailure(error)}`
      : `Form field detection could not be loaded - this page may be a stale cached copy. ${describeFormDetectionFailure(error)}`,
    error,
  );
}

/** The page's own text runs, in `formCells.js`'s page-percent shape. Only the
 * opening of the document differs between this caller and the scored corpus,
 * so the conversion itself lives in `textRuns.js` and both perform the
 * identical one - see its docstring for why that matters to a measurement. */
async function pageTextRuns(
  pdfjsPage: PDFPageProxy,
  geometry: PageGeometry,
  convert: (items: object[], geometry: PageGeometry) => Array<{ str: string } & PercentBox>,
) {
  // The iOS-safe drain (why it avoids `getTextContent()`) lives in
  // `src/lib/pdf/pdfTextItems.ts`, shared with Redact's find.
  const items = await readTextItems(pdfjsPage);
  return convert(items, geometry);
}

export default function useFormFieldRegions(
  bytes: ArrayBuffer | null,
  numPages: number,
  pdfDocument: PDFDocumentProxy | null,
): FormFieldRegions {
  const [regions, setRegions] = useState<FormFieldRegions>(NONE);
  /**
   * The last thing that went wrong for *this* file, kept across the effect's
   * later runs. Detection re-runs whenever its inputs change, so a run that
   * eventually succeeds would otherwise erase the evidence that the first two
   * never started - and "it works if you wait" is exactly the shape of the
   * bug being hunted. The status line ignores this and reports the current
   * state honestly; only the report it links to reads it.
   */
  const issueRef = useRef<{ key: ArrayBuffer | null; issue: string | null }>({ key: null, issue: null });

  useEffect(() => {
    if (issueRef.current.key !== bytes) issueRef.current = { key: bytes, issue: null };
    let current = true;

    // The silent early return this hook shipped with. It is not an error and
    // must not read as one, but it is also not nothing: it is the only path
    // to "no fields" that leaves no trace anywhere, and it produces exactly
    // the reported symptom (no outlines, no snapping, nothing in the console)
    // without a single throw.
    const unmet = describeUnmetPreconditions(bytes, numPages, pdfDocument);
    // The two direct checks repeat what the helper already did: its answer is
    // a string, and a string does not narrow `bytes` or `pdfDocument` for the
    // walk below.
    if (unmet || !bytes || !pdfDocument) {
      setRegions(NONE);
      // Nothing has been opened at all - the editor before a file, not a
      // bail. Reporting that would be reporting an empty page.
      if (!bytes && numPages <= 0 && !pdfDocument) return undefined;
      const reason = unmet ?? 'Detection did not start.';
      const missing = whichPreconditionMissing(bytes, numPages, pdfDocument);
      const timer = setTimeout(() => {
        if (!current) return;
        issueRef.current.issue = reason;
        warnNotStarted(reason, missing, { bytes: bytes ? bytes.byteLength : 0, pages: numPages, has_document: !!pdfDocument });
        setRegions({ ...NOT_STARTED, detectionIssue: reason, detectionMissing: missing });
      }, PRECONDITION_GRACE_MS);
      return () => { current = false; clearTimeout(timer); };
    }

    // Named locals so the walk below reads the values this run started with
    // rather than the current props.
    const sourceBytes = bytes;
    const sourceDocument = pdfDocument;
    setRegions(NONE);

    (async () => {
      // Which side of the dynamic import a throw came from. The destructuring
      // below has to stay one array destructuring of one `await Promise.all`
      // (useFormFieldRegions.wiring.test.js parses that exact shape, after a
      // renamed export once made every document report zero fields - and its
      // parser reads backwards from the Promise.all, so this comment must not
      // contain that syntax either), so the two phases are told apart with a
      // flag rather than by splitting the block in two.
      let detectorLoaded = false;
      let stage = 'load_code';
      let page: number | 'none' = 'none';
      try {
        const [
          { getPdfLib },
          { loadPdfWithPages },
          { detectFormFields, firstPageKind, pageGeometry, toPageTextRuns },
        ] = await Promise.all([
          import('#lib/pdf/pdfLib.js'),
          import('#lib/pdf/loadPdfPages.ts'),
          import('../lib/fields/detectFormFields.ts'),
        ]);
        // pdf-lib's own chunk is part of "the detector loaded": a stale shell
        // that cannot fetch it stays 'unavailable', not a failed walk.
        await getPdfLib();
        detectorLoaded = true;
        // The shared loader (DEBT-55) repairs a catalog that lost its /Pages
        // when one page tree survives; pdf.js reads such files on its own, so
        // only pdf-lib's view needed the repair. Encryption is ignored as before.
        // Not counted here: the comment read-back counted it when the file opened.
        stage = 'open';
        const { doc: document } = await loadPdfWithPages(sourceBytes.slice(0), { report: false });
        if (!current) return;

        // The pdf.js text pass stays here, not in the detector
        // (`detectFormFields.ts`'s own docstring says why it never touches
        // pdf.js): every page's own text runs, in the detector's page-percent
        // shape, plus `pageDirections` - which is read straight off those same
        // runs (`dominantTextDirection`) rather than asked of a detector that
        // only knows geometry (see `FormFieldRegions.pageDirections`).
        const textRuns: Array<Array<{ str: string } & PercentBox>> = [];
        const pageDirections: Array<TextDirection | undefined> = [];
        for (let pageIndex = 0; pageIndex < document.getPageCount(); pageIndex += 1) {
          stage = 'page_text';
          page = pageIndex + 1;
          const pdfLibPage = document.getPage(pageIndex);
          // `pageGeometry` is the same function `detectFormFields` calls
          // internally for this same page - see its own docstring - so this
          // walk cannot drift from what the entry point uses.
          const geometry = pageGeometry(pdfLibPage);
          const pdfjsPage = await sourceDocument.getPage(pageIndex + 1);
          if (!current) return;
          const items = await pageTextRuns(pdfjsPage, geometry, toPageTextRuns);
          if (!current) return;
          textRuns[pageIndex] = items;
          pageDirections[pageIndex] = pageTextDirection(items.map((item) => item.str));
        }

        stage = 'detect';
        page = 'none';
        const detected = await detectFormFields(document, { textRuns });
        if (!current) return;
        const found: FormFieldRegions = {
          detection: 'done',
          combs: detected.combs,
          checkboxes: detected.checkboxes,
          // Signature cells aren't wired into a snap yet - signature
          // placement is a different creation mode (a saved-signature
          // dialog, not a point tap) and stays out of this first pass. Kept
          // out here, not inside the detector, so a caller that wants every
          // detected cell (the corpus, the scored corpus) still gets one.
          // `detected.cells` is `DetectedCell[]` (FORM-23), so `kind` is
          // already there - no widening cast needed to filter on it.
          cells: detected.cells.filter((cell) => cell.kind !== 'signature'),
          pageDirections,
          pageTextRuns: textRuns,
          pageKind: firstPageKind(document, textRuns),
        };
        if (current) setRegions({ ...found, detectionIssue: issueRef.current.issue ?? undefined });
      } catch (error) {
        // Quiet in the UI, loud in the console: the person gets the editor
        // they already had (neither state carries any regions), while anyone
        // debugging a "it does not detect my form" report gets the throw
        // itself instead of a blank. The reason is never shown on screen -
        // the status line says only which of the two happened.
        const failure = nameDetectionFailure(error, detectorLoaded, { bytes: sourceBytes.byteLength, pages: numPages, stage, page });
        if (failure) reportError('sign_form_detection', failure.named, failure.step);
        warnDetectionFailure(error, detectorLoaded);
        const outcome = detectorLoaded ? FAILED : UNAVAILABLE;
        issueRef.current.issue = describeFormDetectionFailure(error);
        if (current) setRegions({ ...outcome, detectionError: error, detectionIssue: issueRef.current.issue });
      }
    })();

    return () => { current = false; };
  }, [bytes, numPages, pdfDocument]);

  return regions;
}
