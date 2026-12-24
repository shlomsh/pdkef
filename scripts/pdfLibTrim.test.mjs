import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { encode } from 'html-entities';
import { NodeType } from 'node-html-better-parser';
import { STUBS, pdfLibTrim } from './pdfLibTrim.mjs';

const loadStub = (name) => import(`data:text/javascript,${encodeURIComponent(STUBS[name])}`);
const PDF_LIB = '/x/node_modules/@cantoo/pdf-lib/es/';
const font = (name) => pdfLibTrim().load(`${PDF_LIB}packages/standard-fonts/${name}.compressed.json`);

// pdf-lib's calls that reach a removed module.
const REMOVED = /\b(?:drawSvg|embedSvg|colorString|getXFASignatures|getXFAJavaScripts|setXFAJavaScript)\s*\(/;
const callsRemoved = (text) => REMOVED.test(text);

describe('pdfLibTrim', () => {
  it('src/ calls nothing the client build leaves out', () => {
    const sources = fs.readdirSync('src', { recursive: true })
      .filter((file) => /\.(?:[jt]sx?|astro)$/.test(file) && !/\.(?:test|spec|test-helper)\.|(?:^|\/)(?:e2e|test)\//.test(file));
    expect(sources.length).toBeGreaterThan(100);
    expect(sources.filter((file) => callsRemoved(fs.readFileSync(path.join('src', file), 'utf8')))).toEqual([]);
  });

  it('recognises each way to reach one', () => {
    for (const text of ['page.drawSvg(svg)', 'doc.embedSvg(svg)', 'colorString (value)']) expect(callsRemoved(text)).toBe(true);
    expect(callsRemoved('page.drawSvgPath(d)')).toBe(false);
  });

  // A PDF may use any of the 14 standard fonts without listing its widths: Redact's Delete and Sign's detection
  // then read them from pdf-lib (pdfFonts.js, StandardFontEmbedder.for), so a build without one offers no text.
  it('keeps the metrics of every standard font', () => {
    const files = fs.readdirSync('node_modules/@cantoo/pdf-lib/es/packages/standard-fonts').filter((file) => file.endsWith('.compressed.json'));
    expect(files.length).toBeGreaterThanOrEqual(14);
    for (const file of files) expect(font(file.replace('.compressed.json', '')), file).toBeNull();
  });

  it('replaces a module for pdf-lib only', () => {
    const { resolveId } = pdfLibTrim();
    expect(resolveId('culori', `${PDF_LIB}api/colors.js`)).toContain('culori');
    expect(resolveId('culori', '/x/src/lib/colors.ts')).toBeNull();
    expect(resolveId('fflate', `${PDF_LIB}core/PDFContext.js`)).toBeNull();
  });

  it('encodes exactly as html-entities does', async () => {
    const stub = await loadStub('html-entities');
    for (const text of ['', `<a href="x">Tom & 'Jerry'</a>`, 'שלום é 😀 &amp;']) expect(stub.encode(text)).toBe(encode(text));
  });

  it('keeps the parser\'s node types, and says what is missing when a removed feature is used', async () => {
    const parser = await loadStub('node-html-better-parser');
    for (const [name, value] of Object.entries(parser.NodeType)) expect(NodeType[name]).toBe(value);
    expect(() => parser.parse('<svg/>')).toThrow(/left out of this build/);
    const { converter } = await loadStub('culori');
    expect(() => converter('rgb')('red')).toThrow(/left out of this build/);
  });
});
