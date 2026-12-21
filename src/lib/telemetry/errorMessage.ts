/**
 * One best-effort scrubber for every message that leaves the device (owner decision 2026-12-14:
 * technical context only, a light scrub, no hardening rounds). It keeps what describes code and
 * replaces what could be somebody's data: quoted runs that are not code-shaped, path-shaped and
 * filename-shaped tokens, anything outside printable ASCII, and whole tokens past `MAX_MESSAGE`.
 * Used by Sign's form-detection line (FORM-11) and by error reports (PDK-147).
 */

/** Long enough for the engine messages above, short enough that nothing else fits. */
const MAX_MESSAGE = 200;

/**
 * A second net under the engine-errors-only rule, for the shapes content
 * arrives in when it does reach a message: a path (`/home/me/private.pdf`), a
 * PDF name object (`/Full_Name`), a quoted blob. Whole tokens go, because half
 * a filename is still a filename. Engine messages about code survive it - the
 * one that matters here, `undefined is not an object (evaluating
 * 'page.getOrInsertComputed')`, has no slash in it.
 */
const CONTENT_SHAPED = /[\\/"<>]/;

/**
 * A quoted run in an engine message is usually the identifier the engine
 * choked on, which is the whole diagnostic value here. But an identifier is
 * only safe when it came from the program: `obj[valueReadFromThePdf]` puts a
 * field label or a line of somebody's form in exactly the same position, and
 * `Cannot read properties of undefined (reading 'Student Social Security
 * Number')` is a real shape. So a quoted run survives only if it looks like
 * code - a dotted identifier chain, nothing else - and is replaced wholesale
 * otherwise. Measured against the case this exists for: `page.getOrInsertComputed`
 * passes, `Patient diagnosis: diabetes` does not.
 */
const QUOTED = /(['"`])([\s\S]*?)\1/g;
const CODE_SHAPED = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/;

/**
 * WebKit puts a snippet of the SOURCE in its TypeErrors - `undefined is not a
 * function (near '...')` - and that snippet is the single most useful token in
 * the whole line. It is program text, not data, so it is safe; it just is not a
 * bare dotted identifier, because it carries call and index syntax.
 *
 * The discriminator that actually matters is whitespace. A field label ("Student
 * Social Security Number") and a line of a form ("Patient diagnosis: diabetes")
 * have spaces; a code snippet does not. So a quoted run also survives when it is
 * whitespace-free and made only of code punctuation. A single-token field name
 * could still pass, which is the accepted cost of being able to diagnose a device
 * we cannot reproduce; anything with a space in it, which is what a person's
 * answers look like, cannot.
 */
const CODE_SNIPPET = /^[\w$.()[\]]{1,60}$/;

/**
 * A filename keeps leaking through as a bare token once its path is gone
 * (`/home/me/tax return 2024.pdf` loses the path token and leaves `2024.pdf`).
 * Matched against real extensions rather than "a short dotted tail", because
 * the latter also eats `Object.x`, which is code and is worth keeping.
 */
const FILE_SHAPED = /^[\w.-]+\.(?:pdf|png|jpe?g|gif|webp|docx?|xlsx?|pptx?|txt|csv|json|xml|zip)$/i;

/**
 * The message cut to `MAX_MESSAGE` without splitting a token (PDK-170): a fact our errors write is one
 * `key=value` token, and Merge's report ended at `oth`, half a fact. Whole tokens go from the end, the
 * lowest priority in a diagnosed error's fact order, and ` (+N more)` says how many. A single token longer
 * than the limit is the one case still cut, since there is nothing whole to keep.
 */
function fitTokens(line: string): string {
  if (line.length <= MAX_MESSAGE) return line;
  const tokens = line.split(' ');
  for (let kept = tokens.length - 1; kept > 0; kept--) {
    const fitted = `${tokens.slice(0, kept).join(' ')} (+${tokens.length - kept} more)`;
    if (fitted.length <= MAX_MESSAGE) return fitted;
  }
  return line.slice(0, MAX_MESSAGE);
}

/** The message as one printable-ASCII line with content-shaped runs and tokens replaced by `...`. */
export function scrubMessage(message: string): string {
  return fitTokens(String(message ?? '')
    // One line, printable ASCII only: a newline would smuggle a stack into a
    // single-line field, and anything outside this range is not something an
    // engine message is made of.
    .replace(/\s+/g, ' ')
    // eslint-disable-next-line no-control-regex
    .replace(/[^\x20-\x7E]/g, '')
    // Quoted runs first, whole: a label with spaces in it would otherwise
    // survive as several innocent-looking tokens.
    .replace(QUOTED, (run, quote, inner) => (CODE_SHAPED.test(inner) || CODE_SNIPPET.test(inner) ? run : `${quote}...${quote}`))
    .split(' ')
    .map((token) => (CONTENT_SHAPED.test(token) || FILE_SHAPED.test(token) ? '...' : token))
    .join(' ')
    .trim());
}
