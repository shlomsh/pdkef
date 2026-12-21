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
