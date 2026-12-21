// ARCH-39 guards: one pdf.js loader, no hand-written AbortError, no cross-realm-unsafe
// `instanceof ArrayBuffer`. Source-grep style, like pdfjsWasm.test.js.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const srcRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const rel = (file) => path.relative(srcRoot, file).split(path.sep).join('/');

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(js|jsx|ts|tsx)$/.test(entry.name) && !/\.test\./.test(entry.name) && !/test-helper/.test(entry.name)) out.push(full);
  }
  return out;
}

const stripComments = (source) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

function offenders(pattern, { allowed = [] } = {}) {
  return walk(srcRoot)
    .filter((file) => !/\/e2e\//.test(file) && !rel(file).includes('/corpus/'))
    .filter((file) => pattern.test(stripComments(fs.readFileSync(file, 'utf8'))))
    .map(rel)
    .filter((file) => !allowed.includes(file))
    .sort();
}

describe('one set of PDF primitives (ARCH-39)', () => {
  it('imports pdfjs-dist in exactly one module (lib/pdf/loadPdfjs.js)', () => {
    const found = offenders(/(?<!typeof )import\(\s*['"]pdfjs-dist['"]\s*\)/, {
      allowed: ['lib/pdf/loadPdfjs.js'],
    });
    expect(found).toEqual([]);
  });

  it('declares no second getPdfjs memo', () => {
    const found = offenders(/function getPdfjs\b|(?:const|let) getPdfjs\b/, {
      allowed: ['lib/pdf/loadPdfjs.js'],
    });
    expect(found).toEqual([]);
  });

  it('builds no AbortError by hand (use signal.throwIfAborted() or lib/output/abort.js)', () => {
    const found = offenders(/new DOMException\([^)]*['"]AbortError['"]|\.name\s*=\s*['"]AbortError['"]/, {
      allowed: ['lib/output/abort.js'],
    });
    expect(found).toEqual([]);
  });

  it('never tests bytes with `instanceof ArrayBuffer` (use lib/output/toBytes.js)', () => {
    expect(offenders(/instanceof ArrayBuffer/)).toEqual([]);
  });
});

// PDK-170: a pdf.js open that runs out of time waited on our code files too (pdf.js, its worker, its wasm), and the
// report could not say whether the network was why. Every such limit reads it, one `codeLoadFacts` per limit.
it('every PdfOpenTimedOut limit carries the network facts', () => {
  const count = (source, pattern) => (source.match(pattern) ?? []).length;
  const missing = walk(srcRoot)
    .map((file) => [rel(file), stripComments(fs.readFileSync(file, 'utf8'))])
    .filter(([, source]) => count(source, /new PdfOpenTimedOut\(/g) > count(source, /codeLoadFacts\(/g))
    .map(([file]) => file);
  expect(missing).toEqual([]);
});

// PDK-170 follow-up: a PdfOpenTimedOut limit on the parse began only once pdf.js's own code had arrived, so a stuck
// download of it hung with nothing on screen and nothing reported. A file that sets one also waits on the import within
// a limit, `pdfjsWithinLimit(getPdfjs(), ...)`. The exceptions run only once an editor's open has imported pdf.js under
// its own limit (`loadPdf.ts`), so their `getPdfjs()` is the memoized module, already there.
it('every file with a PdfOpenTimedOut limit waits on the pdf.js import within one', () => {
  const ALREADY_IMPORTED = [
    'editor/workspace/loadPdf.ts', // the editors' open: one visible-time limit over import and parse, stage pdfjs_import
    'tools/redact/lib/previewWorker.ts', // previews of a document the editor has open
    'tools/redact/lib/check/runCheck.ts', // the check after an export of a document the editor has open
    'tools/sign/lib/rebuildAsPicturePdf.ts', // Sign's export of a document the editor has open
  ];
  const count = (source, pattern) => (source.match(pattern) ?? []).length;
  const unguarded = walk(srcRoot)
    .map((file) => [rel(file), stripComments(fs.readFileSync(file, 'utf8'))])
    .filter(([, source]) => /new PdfOpenTimedOut\(/.test(source))
    .filter(([, source]) => count(source, /getPdfjs\(\)/g) > count(source, /pdfjsWithinLimit\(getPdfjs\(\)/g))
    .map(([file]) => file)
    .filter((file) => !ALREADY_IMPORTED.includes(file));
  expect(unguarded).toEqual([]);
});
