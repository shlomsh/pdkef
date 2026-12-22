import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as fontkit from 'fontkit';
import { PDFDocument, rgb } from '@cantoo/pdf-lib';

/**
 * What the two practice documents share. Both come from the same invented bakery: the form
 * (`generate-practice-form.mjs`) is filled in and signed in Sign, the letter
 * (`generate-practice-letter.mjs`) is redacted in Redact. Here are its letterhead, the page and pen
 * they are drawn with, the site's own colours, read from `global.css` when a document is
 * generated, and a picture of the finished page.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
export const GLOBAL_CSS_PATH = path.resolve(here, '../src/styles/global.css');
export const fontPath = (name) => path.resolve(here, `../public/fonts/${name}.ttf`);

export const BAKERY = { name: 'Paper Lantern Bakery', line: 'Bread, buns and good company' };

/** Which `global.css` `:root` property each drawing role uses: names only, never a colour. */
export const PALETTE_TOKENS = {
  ink: '--color-text',
  muted: '--color-muted',
  accent: '--color-primary',
  soft: '--color-primary-soft',
  rule: '--color-border',
  paper: '--color-paper',
  paperEdge: '--color-clay',
};

/** A paper lantern, 26 x 35 points. */
const LANTERN = {
  body: 'M7 6C0 9 0 25 7 28H19C26 25 26 9 19 6Z',
  frame: 'M8 3.500H18V6H8ZM8 28H18V30.500H8ZM12.500 0H13.500V3.500H12.500ZM12.500 30.500H13.500V35H12.500Z',
};

/**
 * Reads every requested `--custom-property` out of `cssText`'s first top-level `:root { ... }`
 * block. Strict on purpose: throws if there is no `:root` block, or if a requested token is absent
 * or is not a literal `#rrggbb` hex colour, rather than silently drawing the wrong ink. Pure (no
 * filesystem access) so it can be unit-tested against a fabricated stylesheet.
 */
export function readColorTokens(cssText, tokenNames) {
  const rootMatch = cssText.match(/:root\s*\{([\s\S]*?)\n\}/);
  if (!rootMatch) {
    throw new Error("practice document palette: no top-level ':root { ... }' block found in global.css");
  }
  const rootBody = rootMatch[1];
  const resolved = {};
  for (const tokenName of tokenNames) {
    const tokenPattern = new RegExp(`${tokenName}\\s*:\\s*(#[0-9a-fA-F]{6})\\s*;`);
    const match = rootBody.match(tokenPattern);
    if (!match) {
      throw new Error(
        `practice document palette: ${tokenName} is missing from global.css's :root, or is not a `
        + 'literal #rrggbb hex colour (var()/rgba()/color-mix() cannot be resolved here)',
      );
    }
    resolved[tokenName] = match[1].toLowerCase();
  }
  return resolved;
}

/** `#rrggbb` to an `[r, g, b]` triple in the 0-1 range `rgb()` (`@cantoo/pdf-lib`) expects. */
function hexToRgb01(hex) {
  const value = Number.parseInt(hex.slice(1), 16);
  return [((value >> 16) & 0xff) / 255, ((value >> 8) & 0xff) / 255, (value & 0xff) / 255];
}

/** Resolves every role of a `{ role: '--token-name' }` table to a drawable `[r, g, b]` triple. */
export function resolvePalette(cssText, tokens) {
  const hexByToken = readColorTokens(cssText, Object.values(tokens));
  return Object.fromEntries(
    Object.entries(tokens).map(([role, tokenName]) => [role, hexToRgb01(hexByToken[tokenName])]),
  );
}

/** Draws in points from the page's top edge, with colours by role. */
function createPen(page, fonts, palette, [pageWidth, pageHeight], margin) {
  const left = margin;
  const right = pageWidth - margin;
  const color = (role) => rgb(...palette[role]);
  const text = (value, x, y, { size = 10.5, role = 'ink', bold = false, end = false } = {}) => {
    const font = bold ? fonts.bold : fonts.regular;
    page.drawText(value, {
      x: end ? x - font.widthOfTextAtSize(value, size) : x, y: pageHeight - y, size, font, color: color(role),
    });
  };
  const rule = (x0, x1, y, { role = 'rule', thickness = 0.6 } = {}) => page.drawLine({
    start: { x: x0, y: pageHeight - y }, end: { x: x1, y: pageHeight - y }, thickness, color: color(role),
  });
  const box = (x, y, width, height, role) => page.drawRectangle({
    x, y: pageHeight - y - height, width, height, color: color(role),
  });
  const shape = (svgPath, x, y, role, scale = 1) => page.drawSvgPath(svgPath, {
    x, y: pageHeight - y, scale, color: color(role),
  });
  const image = (picture, x, y, width, height) => page.drawImage(picture, {
    x, y: pageHeight - y - height, width, height,
  });
  /** The lantern, the bakery's name and its line, 35 points tall from `y`. */
  const letterhead = (y) => {
    shape(LANTERN.body, left, y, 'accent');
    shape(LANTERN.frame, left, y, 'ink');
    [11.5, 17, 22.5].forEach((band) => rule(left + 3, left + 23, y + band, { role: 'soft', thickness: 1 }));
    text(BAKERY.name, left + 36, y + 17, { size: 15, bold: true });
    text(BAKERY.line, left + 36, y + 31, { size: 9, role: 'muted' });
  };
  const sectionHeading = (heading, y) => {
    text(heading, left, y, { size: 12, bold: true, role: 'accent' });
    rule(left, right, y + 8, { role: 'accent', thickness: 1 });
  };
  /** A warm note with a clay edge: a bold first line, then `lines`. */
  const note = ({ heading, lines }, y) => {
    const height = 38 + lines.length * 16;
    box(left, y, right - left, height, 'paper');
    box(left, y, 3, height, 'paperEdge');
    text(heading, left + 18, y + 21, { size: 10, bold: true });
    lines.forEach((value, index) => text(value, left + 18, y + 39 + index * 16));
  };
  const footer = ({ disclaimer, source }) => {
    rule(left, right, pageHeight - 42);
    text(disclaimer, left, pageHeight - 27, { size: 8.5, role: 'muted' });
    text(source, right, pageHeight - 27, { size: 8.5, role: 'muted', end: true });
  };
  return { left, right, text, rule, box, shape, image, letterhead, sectionHeading, note, footer };
}

/**
 * One empty page and the pen to draw on it. Two builds of a document give the same bytes: the date
 * and producer are fixed, and the caller saves with `updateFieldAppearances: false`, whose default
 * would add an empty /AcroForm. The fonts are embedded, so a document looks the same on every
 * device, as people's own files do.
 */
export async function createPracticeDocument({ meta, producer, date, pageSize, margin }) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(meta.title);
  pdf.setAuthor(meta.author);
  pdf.setSubject(meta.subject);
  pdf.setProducer(producer);
  pdf.setCreator(producer);
  pdf.setCreationDate(date);
  pdf.setModificationDate(date);

  pdf.registerFontkit(fontkit);
  const embed = (name) => pdf.embedFont(fs.readFileSync(fontPath(name)), { subset: true });
  const fonts = { regular: await embed('Arimo-Regular'), bold: await embed('Arimo-Bold') };
  const palette = resolvePalette(fs.readFileSync(GLOBAL_CSS_PATH, 'utf8'), PALETTE_TOKENS);
  const page = pdf.addPage(pageSize);
  return { pdf, page, palette, pen: createPen(page, fonts, palette, pageSize, margin) };
}

/**
 * The first page as a WebP `width` pixels wide, drawn by pdf.js in Playwright's Chromium: the same
 * renderer the tools use, and no extra dependency. A throwaway server hands the tab pdf.js and the
 * PDF, because an ES module import needs a real origin.
 */
export async function renderPreview(pdfBytes, { width, quality }) {
  const { chromium } = await import('@playwright/test');
  const pdfjsDir = path.resolve(here, '../node_modules/pdfjs-dist');
  const types = { '.mjs': 'text/javascript', '.pdf': 'application/pdf', '.html': 'text/html' };
  const server = http.createServer((req, res) => {
    const send = (type, body) => { res.writeHead(200, { 'Content-Type': type }); res.end(body); };
    if (req.url === '/') return send(types['.html'], '<!doctype html><title>preview</title>');
    if (req.url === '/page.pdf') return send(types['.pdf'], pdfBytes);
    const file = path.join(pdfjsDir, path.normalize(req.url));
    if (!file.startsWith(pdfjsDir) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
    return send(types[path.extname(file)] ?? 'application/octet-stream', fs.readFileSync(file));
  });
  await new Promise((resolve) => { server.listen(0, resolve); });

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`http://localhost:${server.address().port}/`);
    const base64 = await page.evaluate(async (options) => {
      const pdfjs = await import('/build/pdf.mjs');
      pdfjs.GlobalWorkerOptions.workerSrc = '/build/pdf.worker.min.mjs';
      const data = await (await fetch('/page.pdf')).arrayBuffer();
      const doc = await pdfjs.getDocument({ data, standardFontDataUrl: '/standard_fonts/' }).promise;
      const first = await doc.getPage(1);
      const viewport = first.getViewport({ scale: options.width / first.getViewport({ scale: 1 }).width });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await first.render({ canvas, viewport }).promise;
      return canvas.toDataURL('image/webp', options.quality).split(',')[1];
    }, { width, quality });
    return Buffer.from(base64, 'base64');
  } finally {
    await browser.close();
    server.close();
  }
}
