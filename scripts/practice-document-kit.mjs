import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as fontkit from 'fontkit';
import { PDFDocument, rgb } from '@cantoo/pdf-lib';

/**
 * What the practice documents share. Two of them come from the same invented bakery: the form
 * (`generate-practice-form.mjs`) is filled in and signed in Sign, the letter
 * (`generate-practice-letter.mjs`) is redacted in Redact. The third is a paper to highlight
 * (`generate-practice-paper.mjs`). Here are the bakery's letterhead, the page and pen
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

const escapeXml = (value) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const hexOf = (triple) => `#${triple.map((part) => Math.round(part * 255).toString(16).padStart(2, '0')).join('')}`;
const short = (value) => +value.toFixed(2);

/**
 * Draws in points from the page's top edge, with colours by role. Every mark goes on the page and
 * into `picture(height)`, the page, or its top `height` points, as an SVG for the site: sharp at any
 * size, a few kilobytes, and never out of step with the document: each line keeps the width it has there,
 * whatever font the device draws it in, so marks drawn over the picture stay on their words.
 */
function createPen(page, fonts, palette, [pageWidth, pageHeight], margin) {
  const left = margin;
  const right = pageWidth - margin;
  const color = (role) => rgb(...palette[role]);
  const ink = (role) => hexOf(palette[role]);
  const marks = [];
  const mark = (top, svg) => marks.push({ top, svg });
  const text = (value, x, y, { size = 10.5, role = 'ink', bold = false, end = false } = {}) => {
    const font = bold ? fonts.bold : fonts.regular;
    const width = font.widthOfTextAtSize(value, size);
    page.drawText(value, {
      x: end ? x - width : x, y: pageHeight - y, size, font, color: color(role),
    });
    mark(y, `<text x="${short(x)}" y="${short(y)}" font-size="${size}" textLength="${short(width)}"${bold ? ' font-weight="700"' : ''}${end ? ' text-anchor="end"' : ''} fill="${ink(role)}">${escapeXml(value)}</text>`);
  };
  const rule = (x0, x1, y, { role = 'rule', thickness = 0.6 } = {}) => {
    page.drawLine({
      start: { x: x0, y: pageHeight - y }, end: { x: x1, y: pageHeight - y }, thickness, color: color(role),
    });
    mark(y, `<path d="M${short(x0)} ${short(y)}H${short(x1)}" stroke="${ink(role)}" stroke-width="${thickness}"/>`);
  };
  const box = (x, y, width, height, role) => {
    page.drawRectangle({ x, y: pageHeight - y - height, width, height, color: color(role) });
    mark(y, `<path d="M${short(x)} ${short(y)}h${short(width)}v${short(height)}H${short(x)}z" fill="${ink(role)}"/>`);
  };
  const shape = (svgPath, x, y, role, scale = 1) => {
    page.drawSvgPath(svgPath, { x, y: pageHeight - y, scale, color: color(role) });
    mark(y, `<path transform="translate(${short(x)} ${short(y)}) scale(${+scale.toFixed(4)})" d="${svgPath}" fill="${ink(role)}"/>`);
  };
  /** `drawing` is a picture from `embedDrawing`: its PNG goes on the page, its SVG source into `picture()`. */
  const image = (drawing, x, y, width, height) => {
    page.drawImage(drawing.png, { x, y: pageHeight - y - height, width, height });
    mark(y, drawing.svg.replace(/^<svg [^>]*(viewBox="[^"]*")[^>]*>/, `<svg x="${short(x)}" y="${short(y)}" width="${short(width)}" height="${short(height)}" $1>`));
  };
  /** An empty box to write in, `cells` wide, in `picture()` only: the form draws its own on the page (see there). */
  const pictureField = ({ x, y, width, height }, cells = 1) => {
    const dividers = Array.from({ length: cells - 1 }, (_, cell) => `M${short(x + ((cell + 1) * width) / cells)} ${short(y)}v${short(height)}`);
    mark(y, `<path d="M${short(x)} ${short(y)}h${short(width)}v${short(height)}H${short(x)}z${dividers.join('')}" fill="${ink('soft')}" stroke="${ink('accent')}" stroke-width=".8"/>`);
  };
  const picture = (height = pageHeight) => {
    const shown = marks.filter(({ top }) => top < height).map(({ svg }) => svg).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${pageWidth}" height="${height}" viewBox="0 0 ${pageWidth} ${height}" font-family="Arimo,Arial,Helvetica,sans-serif"><path d="M0 0h${pageWidth}v${height}H0z" fill="#fff"/>${shown}</svg>\n`;
  };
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
  return { left, right, text, rule, box, shape, image, pictureField, picture, letterhead, sectionHeading, note, footer };
}

/**
 * One empty page and the pen to draw on it; `addPage()` gives the pen of a further one. Two builds of a document give the same bytes: the date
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
  const penOn = (target) => createPen(target, fonts, palette, pageSize, margin);
  return { pdf, page, palette, pen: penOn(page), addPage: () => penOn(pdf.addPage(pageSize)) };
}

/** `scripts/<name>.svg`, a drawing of ours, with the PNG made from it, which is what the page carries. */
export async function embedDrawing(pdf, name) {
  const read = (extension) => fs.readFileSync(path.resolve(here, `./${name}.${extension}`));
  return {
    png: await pdf.embedPng(read('png')),
    svg: read('svg').toString().replace(/<!--.*?-->/gs, '').replace(/>\s+</g, '><').trim(),
  };
}
