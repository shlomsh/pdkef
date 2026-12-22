import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as fontkit from 'fontkit';
import { PDFDocument, rgb } from '@cantoo/pdf-lib';
import {
  PAGE_SIZE, DOCUMENT_META, PALETTE_TOKENS, LETTERHEAD, TITLE, DATE, OPENING, DETAILS, PAY, NOTE,
  CLOSING, FOOTER, money,
} from './practice-letter-content.mjs';
import { GLOBAL_CSS_PATH, renderPreview, resolvePalette } from './practice-document-kit.mjs';

/**
 * Draws the practice letter (`practice-letter-content.mjs` says what it is) and its picture for the
 * home page. Run `npm run generate:practice-letter` after any change here, in the content, or to
 * the palette; `buildPracticeLetter()` alone writes nothing.
 *
 * Two builds give the same bytes: the dates and producer are fixed, and no empty form is added.
 * The text is real text (Find reads it). The photo is a real image, which Blur and Delete meet in
 * people's own files. The signature is ink, not text, so it is its own thing to cover.
 *
 * `practice-letter-portrait.png` is `practice-letter-portrait.svg` at three pixels a point: nobody's face.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const OUTPUT_PDF = path.resolve(here, '../public/images/redaction-guide/practice-letter.pdf');
const OUTPUT_PREVIEW = path.resolve(here, '../public/images/redaction-guide/practice-letter-preview.webp');
const PORTRAIT_PATH = path.resolve(here, './practice-letter-portrait.png');
const fontPath = (name) => path.resolve(here, `../public/fonts/${name}.ttf`);

const FIXED_DATE = new Date('2026-10-01T09:00:00Z');
const PRODUCER = 'PDkef practice letter generator';
const PREVIEW = { width: 400, quality: 0.6 };

const [PAGE_WIDTH, PAGE_HEIGHT] = PAGE_SIZE;
const LEFT = 52;
const RIGHT = PAGE_WIDTH - 52;

/** Drawing in points from the page's top edge, with colours by role. */
function createPen(page, fonts, palette) {
  const color = (role) => rgb(...palette[role]);
  const text = (value, x, y, { size = 10.5, role = 'ink', bold = false, end = false } = {}) => {
    const font = bold ? fonts.bold : fonts.regular;
    const left = end ? x - font.widthOfTextAtSize(value, size) : x;
    page.drawText(value, { x: left, y: PAGE_HEIGHT - y, size, font, color: color(role) });
  };
  const rule = (x0, x1, y, { role = 'rule', thickness = 0.6 } = {}) => page.drawLine({
    start: { x: x0, y: PAGE_HEIGHT - y }, end: { x: x1, y: PAGE_HEIGHT - y }, thickness, color: color(role),
  });
  const box = (x, y, width, height, role) => page.drawRectangle({
    x, y: PAGE_HEIGHT - y - height, width, height, color: color(role),
  });
  const shape = (svgPath, x, y, role, scale = 1) => page.drawSvgPath(svgPath, {
    x, y: PAGE_HEIGHT - y, scale, color: color(role),
  });
  return { text, rule, box, shape };
}

/** A paper lantern, 26 x 34 points. */
const LANTERN = {
  body: 'M7 6C0 9 0 25 7 28H19C26 25 26 9 19 6Z',
  frame: 'M8 3.500H18V6H8ZM8 28H18V30.500H8ZM12.500 0H13.500V3.500H12.500ZM12.500 30.500H13.500V35H12.500Z',
};

function drawLetterhead(pen) {
  pen.shape(LANTERN.body, LEFT, 44, 'accent');
  pen.shape(LANTERN.frame, LEFT, 44, 'ink');
  [11.5, 17, 22.5].forEach((y) => pen.rule(LEFT + 3, LEFT + 23, 44 + y, { role: 'soft', thickness: 1 }));
  pen.text(LETTERHEAD.name, LEFT + 36, 61, { size: 15, bold: true });
  pen.text(LETTERHEAD.line, LEFT + 36, 75, { size: 9, role: 'muted' });
}

function drawOpening(pen) {
  pen.text(TITLE, LEFT, 128, { size: 22, bold: true });
  pen.text(DATE, LEFT, 146, { size: 9.5, role: 'muted' });
  pen.text(OPENING[0], LEFT, 188, { size: 11 });
  pen.text(OPENING[1], LEFT, 210, { size: 11 });
  pen.text(OPENING[2], LEFT, 226, { size: 11 });
}

function drawSectionHeading(pen, heading, y) {
  pen.text(heading, LEFT, y, { size: 12, bold: true, role: 'accent' });
  pen.rule(LEFT, RIGHT, y + 8, { role: 'accent', thickness: 1 });
}

function drawDetails(pen) {
  drawSectionHeading(pen, DETAILS.heading, 262);
  const columns = [LEFT, LEFT + 262];
  DETAILS.rows.forEach((row, index) => {
    const y = 288 + index * 37;
    row.forEach(([label, value], column) => {
      pen.text(label, columns[column], y, { size: 8.5, role: 'muted' });
      pen.text(value, columns[column], y + 14, { size: 11.5 });
    });
  });
}

function drawPay(pen) {
  drawSectionHeading(pen, PAY.heading, 412);
  const ends = [null, LEFT + 230, LEFT + 360, RIGHT];
  const line = (cells, y, style) => cells.forEach((cell, column) => {
    pen.text(cell, column ? ends[column] : LEFT, y, { ...style, end: column > 0 });
  });
  line(PAY.columns, 436, { size: 8.5, role: 'muted' });
  PAY.rows.forEach(([month, salary, tax], index) => {
    const y = 455 + index * 21;
    line([month, money(salary), money(tax), money(salary - tax)], y, { size: 11 });
    pen.rule(LEFT, RIGHT, y + 7);
  });
  pen.text(PAY.account, LEFT, 526, { size: 11 });
}

function drawNote(pen) {
  pen.box(LEFT, 550, RIGHT - LEFT, 70, 'paper');
  pen.box(LEFT, 550, 3, 70, 'paperEdge');
  pen.text(NOTE.heading, LEFT + 18, 571, { size: 10, bold: true });
  NOTE.lines.forEach((value, index) => pen.text(value, LEFT + 18, 589 + index * 16, { size: 10.5 }));
}

/** The signature as outlines from the app's own handwriting font, so it is ink and not text. */
function signaturePath(value) {
  const font = fontkit.create(fs.readFileSync(fontPath('Sacramento-Regular')));
  const run = font.layout(value);
  let x = 0;
  const parts = run.glyphs.map((glyph, index) => {
    // fontkit draws upwards; an SVG path runs down the page.
    const outline = glyph.path.scale(1, -1).translate(x + run.positions[index].xOffset, 0).toSVG();
    x += run.positions[index].xAdvance;
    return outline;
  });
  return { path: parts.join(''), unitsPerEm: font.unitsPerEm };
}

function drawClosing(pen) {
  pen.text(CLOSING.greeting, LEFT, 654, { size: 11 });
  const signature = signaturePath(CLOSING.signature);
  pen.shape(signature.path, LEFT + 2, 698, 'ink', 38 / signature.unitsPerEm);
  pen.text(CLOSING.name, LEFT, 728, { size: 11, bold: true });
  pen.text(CLOSING.role, LEFT, 743, { size: 9.5, role: 'muted' });
}

function drawFooter(pen) {
  pen.rule(LEFT, RIGHT, 800);
  pen.text(FOOTER.disclaimer, LEFT, 815, { size: 8.5, role: 'muted' });
  pen.text(FOOTER.source, RIGHT, 815, { size: 8.5, role: 'muted', end: true });
}

/** Builds the practice letter. No side effects. */
export async function buildPracticeLetter() {
  const pdf = await PDFDocument.create();
  pdf.setTitle(DOCUMENT_META.title);
  pdf.setAuthor(DOCUMENT_META.author);
  pdf.setSubject(DOCUMENT_META.subject);
  pdf.setProducer(PRODUCER);
  pdf.setCreator(PRODUCER);
  pdf.setCreationDate(FIXED_DATE);
  pdf.setModificationDate(FIXED_DATE);

  // Embedded, so the letter looks the same on every device, as people's own files do.
  pdf.registerFontkit(fontkit);
  const embed = (name) => pdf.embedFont(fs.readFileSync(fontPath(name)), { subset: true });
  const fonts = { regular: await embed('Arimo-Regular'), bold: await embed('Arimo-Bold') };
  const portrait = await pdf.embedPng(fs.readFileSync(PORTRAIT_PATH));
  const page = pdf.addPage(PAGE_SIZE);
  const pen = createPen(page, fonts, resolvePalette(fs.readFileSync(GLOBAL_CSS_PATH, 'utf8'), PALETTE_TOKENS));

  drawLetterhead(pen);
  page.drawImage(portrait, { x: RIGHT - 92, y: PAGE_HEIGHT - 44 - 115, width: 92, height: 115 });
  drawOpening(pen);
  drawDetails(pen);
  drawPay(pen);
  drawNote(pen);
  drawClosing(pen);
  drawFooter(pen);

  // The default would add an empty /AcroForm to a document that has no form.
  return pdf.save({ updateFieldAppearances: false });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const pdfBytes = await buildPracticeLetter();
  fs.writeFileSync(OUTPUT_PDF, pdfBytes);
  const preview = await renderPreview(pdfBytes, PREVIEW);
  fs.writeFileSync(OUTPUT_PREVIEW, preview);
  console.log(`Wrote ${OUTPUT_PDF} (${pdfBytes.length} bytes)`);
  console.log(`Wrote ${OUTPUT_PREVIEW} (${preview.length} bytes)`);
}
