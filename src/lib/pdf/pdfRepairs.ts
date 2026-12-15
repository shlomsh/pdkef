/**
 * Byte repairs for a PDF pdf-lib cannot parse but only slightly malformed. Each takes the file's bytes and returns
 * a repaired COPY, or null when the damage it fixes is not there. openPdfDoc applies them in order, each to the previous
 * output, only after a parse failure. pdf-lib reads objects sequentially: `startxref`'s number is only kept (for incremental saves), never
 * followed, so a placeholder is enough there. Pure.
 */

const HEAD = 1024;
const TAIL = 4096;
const latin1 = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes);
const toBytes = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));

/**
 * The FIRST `%PDF-` in the head, when no `d.d` follows it: `%PDF-\n` gets `1.7`, and a partial `%PDF-1\n` gets `.7`,
 * so the line ending stays as it was. Later `%PDF-` text (a comment, a stream) is never touched.
 */
function headerVersion(bytes: Uint8Array): Uint8Array | null {
  const head = latin1(bytes.subarray(0, HEAD));
  const first = head.indexOf('%PDF-');
  if (first < 0) return null;
  const at = first + '%PDF-'.length;
  const rest = head.slice(at);
  if (/^\d\.\d/.test(rest)) return null;
  // A lone digit (`%PDF-1`) keeps its digit and gets the minor; anything else gets a whole version.
  const partial = /^\d(?![.\d])/.test(rest);
  const insert = partial ? '.7' : '1.7';
  const insertAt = partial ? at + 1 : at;
  const out = new Uint8Array(bytes.byteLength + insert.length);
  out.set(bytes.subarray(0, insertAt));
  out.set(toBytes(insert), insertAt);
  out.set(bytes.subarray(insertAt), insertAt + insert.length);
  return out;
}

/** The last trailer `startxref` (at the start of a line, then only whitespace and `%%EOF` or the end): gets `0`. Not one inside a string or a comment. */
function startxrefNumber(bytes: Uint8Array): Uint8Array | null {
  const start = Math.max(0, bytes.byteLength - TAIL);
  const tail = latin1(bytes.subarray(start));
  const found = [...tail.matchAll(/(?:^|[\r\n])startxref(?=\s*(?:%%EOF|$))/g)].pop();
  if (!found) return null;
  const insertAt = start + found.index + found[0].length;
  const out = new Uint8Array(bytes.byteLength + 2);
  out.set(bytes.subarray(0, insertAt));
  out.set(toBytes('\n0'), insertAt);
  out.set(bytes.subarray(insertAt), insertAt + 2);
  return out;
}

/** The repairs in the order they are tried, each named for the `repaired_by` fact. */
export const PDF_REPAIRS = [
  { name: 'header_version', apply: headerVersion },
  { name: 'startxref', apply: startxrefNumber },
] as const;
