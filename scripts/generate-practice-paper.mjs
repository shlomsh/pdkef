import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PAGE_SIZE, MARGIN, COLUMN_WIDTH, DOCUMENT_META, TITLE, BYLINE, ABSTRACT, SECTIONS, FOOTER,
} from './practice-paper-content.mjs';
import { createPracticeDocument } from './practice-document-kit.mjs';

/**
 * Draws the practice paper (`practice-paper-content.mjs` says what it is). Run
 * `npm run generate:practice-paper` after any change here, in the content, in the shared kit or to the
 * palette; `buildPracticePaper()` alone writes nothing. The text is real text, so a click marks a word.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const OUTPUT_PDF = path.resolve(here, '../public/images/paper-reader-guide/practice-paper.pdf');
export const ABSTRACT_SIZE = 11;
export const BODY_SIZE = 10.5;

/** Builds the practice paper. No side effects. */
export async function buildPracticePaper() {
  const { pdf, pen } = await createPracticeDocument({
    meta: DOCUMENT_META,
    producer: 'PDkef practice paper generator',
    date: new Date('2026-12-26T09:00:00Z'),
    pageSize: PAGE_SIZE,
    margin: MARGIN,
  });

  pen.text(TITLE, pen.left, 92, { size: 24, bold: true });
  pen.text(BYLINE, pen.left, 114, { size: 10.5, role: 'muted' });
  pen.sectionHeading(ABSTRACT.heading, 164);
  ABSTRACT.lines.forEach((value, index) => pen.text(value, pen.left, 194 + index * 18, { size: ABSTRACT_SIZE }));

  SECTIONS.forEach(({ heading, paragraphs }, column) => {
    const x = column === 0 ? pen.left : pen.right - COLUMN_WIDTH;
    let y = 318;
    pen.text(heading, x, y, { size: 12, bold: true, role: 'accent' });
    y += 24;
    for (const lines of paragraphs) {
      for (const value of lines) {
        pen.text(value, x, y, { size: BODY_SIZE });
        y += 18;
      }
      y += 10;
    }
  });
  pen.footer(FOOTER);
  return pdf.save({ updateFieldAppearances: false });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const pdfBytes = await buildPracticePaper();
  fs.writeFileSync(OUTPUT_PDF, pdfBytes);
  console.log(`Wrote ${OUTPUT_PDF} (${pdfBytes.length} bytes)`);
}
