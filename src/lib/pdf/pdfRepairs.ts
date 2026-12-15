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

/** `%PDF-` with no `d.d` after it (for example `%PDF-\n`): gets `1.7`, so the line ending stays as it was. */
function headerVersion(bytes: Uint8Array): Uint8Array | null {
  const head = latin1(bytes.subarray(0, HEAD));
  const found = /%PDF-(?!\d\.\d)/.exec(head);
  if (!found) return null;
  const at = found.index + found[0].length;
  const out = new Uint8Array(bytes.byteLength + 3);
  out.set(bytes.subarray(0, at));
  out.set(toBytes('1.7'), at);
  out.set(bytes.subarray(at), at + 3);
  return out;
}

/** The last `startxref` followed by no number before `%%EOF` (or the end): gets `0`. */
function startxrefNumber(bytes: Uint8Array): Uint8Array | null {
  const start = Math.max(0, bytes.byteLength - TAIL);
  const tail = latin1(bytes.subarray(start));
  const at = tail.lastIndexOf('startxref');
  if (at < 0) return null;
  const after = at + 'startxref'.length;
  if (/^\s*\d/.test(tail.slice(after))) return null;
  const insertAt = start + after;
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
