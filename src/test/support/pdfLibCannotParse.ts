/**
 * Turns a PDF saved by pdf-lib with `useObjectStreams: false` into one pdf-lib cannot parse but pdf.js
 * opens: a stray `startxref` line with no number goes in just before the last classic `xref` table.
 * (A header with its version cut is repaired by openPdfDoc now, so it no longer makes a pictures-only file.)
 */
export function pdfLibCannotParse(bytes: Uint8Array): Uint8Array {
  // One char per byte: TextDecoder('latin1') is windows-1252 in Node and would change bytes.
  const text = Array.from(bytes, (b) => String.fromCharCode(b)).join('');
  const at = text.lastIndexOf('\nxref');
  if (at < 0) throw new Error('pdfLibCannotParse needs a classic xref table: save with useObjectStreams: false');
  const broken = `${text.slice(0, at + 1)}startxref\n${text.slice(at + 1)}`;
  return Uint8Array.from(broken, (c) => c.charCodeAt(0));
}
