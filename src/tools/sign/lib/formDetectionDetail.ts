/**
 * The one sanitised line a person may relay about a form-field detection
 * failure (FORM-11).
 *
 * Why this exists: detection runs on open and fails silently by design, and
 * the failures that matter most are the ones we cannot reproduce. The report
 * that forced this was an iPhone seeing no field outlines and no snapping on
 * a document that detects and snaps correctly in a desktop browser at the same
 * width. The five detector modules use no modern JS APIs; every risky one in
 * the bundle (`getOrInsertComputed`, `Promise.withResolvers`, `structuredClone`,
 * `Object.hasOwn`, `findLast`) is inside the pdf.js chunk, and
 * `useFormFieldRegions.ts` calls `pdfDocument.getPage()` and reads page text
 * inside its `try`. So an older WebKit throwing on one of those looks exactly
 * like a PDF with no fields in it, and nothing anywhere said otherwise.
 *
 * What may travel, and the reasoning, because this is the product's one
 * absolute rule: **no file bytes and no document content ever leave the
 * device.** An exception's *message* is not automatically safe - a PDF library
 * builds messages out of the objects it choked on, so one can quote a field
 * name, a string from the page, or a filename. An exception's *name* always
 * is: it is an identifier out of the program text.
 *
 * Hence the boundary drawn here: the name is always kept; the message is kept
 * **only for the six errors the JavaScript engine itself throws**, whose
 * messages describe code (a missing method, a bad argument) and are generated
 * from the program, never from the data it was handed. Everything a PDF
 * library constructed is reported by its name alone. That keeps precisely the
 * case this was built for - `TypeError: undefined is not an object (evaluating
 * 'x.getOrInsertComputed')` - and gives up the messages that could carry
 * somebody's form.
 *
 * Nothing here is sent anywhere on its own. It is shown to the person (in the
 * prefilled Feedback report they choose to open) and written to their own
 * console. The maintenance telemetry never sees it: that boundary
 * (`maintenanceTelemetry.ts`) emits a code off a closed list and cannot
 * express free text at all.
 */

import { errorName, topFrame } from '#lib/telemetry/errorIdentity.ts';
import { scrubMessage } from '#lib/telemetry/errorMessage.ts';

/**
 * The errors a JS engine raises about code. `Error` itself is deliberately not
 * here: it is what a library subclass reports when it never set a `name`, so
 * treating it as engine-thrown would open the message path to exactly the
 * errors this is guarding against.
 */
const ENGINE_ERROR_NAMES = new Set([
  'TypeError',
  'ReferenceError',
  'RangeError',
  'SyntaxError',
  'EvalError',
  'URIError',
]);

/**
 * One line, safe to show and safe to paste into a public issue: either
 * `Name: message` for an engine error, or the bare `Name` for everything else.
 * Never a stack, never the error object.
 */
export function describeFormDetectionFailure(error: unknown): string {
  if (!(error instanceof Error)) return 'Error';
  const name = errorName(error);
  if (!ENGINE_ERROR_NAMES.has(name)) return name;
  const message = scrubMessage(error.message);
  const line = message ? `${name}: ${message}` : name;
  const frame = topFrame(error);
  return frame ? `${line} [${frame}]` : line;
}
