import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as fontkit from 'fontkit';
import {
  PAGE_SIZE, DOCUMENT_META, TITLE, DATE, OPENING, DETAILS, PAY, NOTE, LEAVE, CLOSING, FOOTER, money,
} from './practice-letter-content.mjs';
import { createPracticeDocument, embedDrawing, fontPath } from './practice-document-kit.mjs';

/**
 * Draws the practice letter (`practice-letter-content.mjs` says what it is) and its picture for the
 * home page. Run `npm run generate:practice-letter` after any change here, in the content, in the
 * shared kit or to the palette; `buildPracticeLetter()` alone writes nothing.
 *
 * The text is real text (Find reads it). The photo is a real image, which Blur and Delete meet in
 * people's own files. The signature is ink, not text, so it is its own thing to cover.
 *
 * `practice-letter-portrait.png` is `practice-letter-portrait.svg` at three pixels a point: nobody's face.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const OUTPUT_PDF = path.resolve(here, '../public/images/redaction-guide/practice-letter.pdf');
const OUTPUT_PREVIEW = path.resolve(here, '../public/images/redaction-guide/practice-letter-preview.svg');
/** The home page shows the letter down to its private note; the signature under it is most of the page's bytes. */
const PICTURE_HEIGHT = 640;

function drawOpening(pen) {
  pen.text(TITLE, pen.left, 128, { size: 22, bold: true });
  pen.text(DATE, pen.left, 146, { size: 9.5, role: 'muted' });
  [188, 210, 226].forEach((y, index) => pen.text(OPENING[index], pen.left, y, { size: 11 }));
}

function drawDetails(pen) {
  pen.sectionHeading(DETAILS.heading, 262);
  DETAILS.rows.forEach((row, index) => {
    const y = 288 + index * 37;
    row.forEach(([label, value], column) => {
      const x = pen.left + column * 262;
      pen.text(label, x, y, { size: 8.5, role: 'muted' });
      pen.text(value, x, y + 14, { size: 11.5 });
    });
  });
}

function drawPay(pen) {
  pen.sectionHeading(PAY.heading, 412);
  const columns = [pen.left, pen.left + 230, pen.left + 360, pen.right];
  const line = (cells, y, style) => cells.forEach((cell, column) => {
    pen.text(cell, columns[column], y, { ...style, end: column > 0 });
  });
  line(PAY.columns, 436, { size: 8.5, role: 'muted' });
  PAY.rows.forEach(([month, salary, tax], index) => {
    const y = 455 + index * 21;
    line([month, money(salary), money(tax), money(salary - tax)], y, { size: 11 });
    pen.rule(pen.left, pen.right, y + 7);
  });
  pen.text(PAY.account, pen.left, 526, { size: 11 });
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
  pen.text(CLOSING.greeting, pen.left, 654, { size: 11 });
  const signature = signaturePath(CLOSING.signature);
  pen.shape(signature.path, pen.left + 2, 698, 'ink', 38 / signature.unitsPerEm);
  pen.text(CLOSING.name, pen.left, 728, { size: 11, bold: true });
  pen.text(CLOSING.role, pen.left, 743, { size: 9.5, role: 'muted' });
}

/** The page behind the letter, set out like the first. */
function drawLeave(pen) {
  pen.letterhead(44);
  pen.text(LEAVE.title, pen.left, 128, { size: 22, bold: true });
  pen.text(LEAVE.subtitle, pen.left, 146, { size: 9.5, role: 'muted' });
  pen.sectionHeading(LEAVE.heading, 188);
  const line = ([dates, reason, days], y, style) => {
    pen.text(dates, pen.left, y, style);
    pen.text(reason, pen.left + 200, y, style);
    pen.text(days, pen.right, y, { ...style, end: true });
  };
  line(LEAVE.columns, 212, { size: 8.5, role: 'muted' });
  LEAVE.rows.forEach((row, index) => {
    const y = 231 + index * 21;
    line(row, y, { size: 11 });
    pen.rule(pen.left, pen.right, y + 7);
  });
  LEAVE.lines.forEach((value, index) => pen.text(value, pen.left, 306 + index * 16, { size: 11 }));
  pen.footer(FOOTER);
}

/** Builds the practice letter and its picture. No side effects. */
export async function buildPracticeLetter() {
  const { pdf, pen, addPage } = await createPracticeDocument({
    meta: DOCUMENT_META,
    producer: 'PDkef practice letter generator',
    date: new Date('2026-10-01T09:00:00Z'),
    pageSize: PAGE_SIZE,
    margin: 52,
  });
  const portrait = await embedDrawing(pdf, 'practice-letter-portrait');

  pen.letterhead(44);
  pen.image(portrait, pen.right - 92, 44, 92, 115);
  drawOpening(pen);
  drawDetails(pen);
  drawPay(pen);
  pen.note(NOTE, 550);
  drawClosing(pen);
  pen.footer(FOOTER);
  drawLeave(addPage());
  return { pdfBytes: await pdf.save({ updateFieldAppearances: false }), picture: pen.picture(PICTURE_HEIGHT) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { pdfBytes, picture } = await buildPracticeLetter();
  fs.writeFileSync(OUTPUT_PDF, pdfBytes);
  fs.writeFileSync(OUTPUT_PREVIEW, picture);
  console.log(`Wrote ${OUTPUT_PDF} (${pdfBytes.length} bytes)`);
  console.log(`Wrote ${OUTPUT_PREVIEW} (${picture.length} bytes)`);
}
