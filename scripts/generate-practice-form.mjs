import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  rgb, rectangle, fillAndStroke, setFillingRgbColor, setStrokingRgbColor, setLineWidth,
} from '@cantoo/pdf-lib';
import {
  PAGE_SIZE, DOCUMENT_META, TITLE, SUBTITLE, SECTIONS, PICTURE, DECLARATION_TEXT, NOTE, FOOTER,
  FIELDS, fieldLayout,
} from './practice-form-content.mjs';
import { createPracticeDocument, renderPreview } from './practice-document-kit.mjs';

/**
 * Renders the app's own practice form (SNG-10 v2) from `practice-form-content.mjs`'s layout, and
 * derives its scored-corpus ground truth from that same layout - one source, two outputs, so they
 * can never drift apart. `buildPracticeForm()` has no side effects; this module only writes files
 * when run directly (`npm run generate:practice-form`).
 *
 * v2 is flat: no `/AcroForm`, no widgets. Every box and checkbox is drawn with the raw
 * `re` path-construction operator (`rectangle()` + `fillAndStroke()`), never `@cantoo/pdf-lib`'s
 * own `page.drawRectangle()` - that method builds every rectangle as an SVG path (`m`/`l`/`h`) and
 * never emits `re` at all (see `src/tools/sign/lib/fields/corpus/README.md`, "pdf-lib never emits the
 * re operator"). `findCheckboxes` (`src/tools/sign/lib/fields/formGrid.js`) reads only `ink.rects`,
 * which only a real `re` populates, so a path-drawn checkbox would be invisible to it.
 *
 * `practice-form-shopfront.png` is `practice-form-shopfront.svg` at 480 x 330 pixels.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const OUTPUT_PDF = path.resolve(here, '../public/images/redaction-guide/sample.pdf');
const OUTPUT_PREVIEW = path.resolve(here, '../public/images/redaction-guide/sample-preview.webp');
const OUTPUT_TRUTH = path.resolve(
  here, '../src/tools/sign/lib/fields/corpus/scoring/ground-truth/practice-form-page1.json',
);
const PICTURE_PATH = path.resolve(here, './practice-form-shopfront.png');
const PREVIEW = { width: 400, quality: 0.6 };

const round4 = (value) => +value.toFixed(4);

/** A top-down rect (`y` measured from the page's own top edge) to pdf-lib's bottom-left convention. */
function bottomUp(rect) {
  return { ...rect, y: PAGE_SIZE[1] - rect.y - rect.height };
}

/** A field's box, filled and stroked with the raw `re` operator (see the module doc comment). */
function drawInkRect(page, palette, rect) {
  const { x, y, width, height } = bottomUp(rect);
  page.pushOperators(
    setLineWidth(0.8),
    setStrokingRgbColor(...palette.accent),
    setFillingRgbColor(...palette.soft),
    rectangle(x, y, width, height),
    fillAndStroke(),
  );
}

/**
 * Comb cells are the one shape drawn with `page.drawRectangle()` (a path, not `re`) rather than
 * `drawInkRect`. `formGrid.js`'s comb reader calls `horizontalRules(ink)` with no
 * `includeRectSides` option, so a rect's own top/bottom never fold in as rules there (only
 * `formCells.js` opts into that) - a raw `re` cell would read as having no ruled top or bottom at
 * all, and `findRunsFromWalls`'s `requireCompactBoxes` pass drops any run that is not `boxed`. A
 * path-drawn rectangle has no such gap: each of its four sides is a real line segment, so it lands
 * directly in `ink.verticals`/`ink.horizontals` and reads as boxed either way. Measured, not assumed:
 * switching this one shape to `re` while proving out the rest of this form took comb recall from
 * 100% to 0%.
 */
function drawComb(page, palette, rect, cells) {
  const { x, y, width, height } = bottomUp(rect);
  for (let cell = 0; cell < cells; cell += 1) {
    page.drawRectangle({
      x: x + (cell * width) / cells,
      y,
      width: width / cells,
      height,
      color: rgb(...palette.soft),
      borderColor: rgb(...palette.accent),
      borderWidth: 0.8,
    });
  }
}

/** One field and its words: a label above a box, beside a checkbox, or below a line to write on. */
function drawField({ page, palette, pen }, field) {
  const label = { size: 9, role: 'muted' };
  if (field.line) {
    const { x0, x1, y } = field.line;
    pen.rule(x0, x1, y, { role: 'accent', thickness: 0.8 });
    pen.text(field.label, x0, y + 13, label);
    return;
  }
  const { rect } = field;
  if (field.kind === 'comb') drawComb(page, palette, rect, field.cells);
  else drawInkRect(page, palette, rect);
  if (field.kind === 'checkbox') pen.text(field.label, rect.x + rect.width + 8, rect.y + rect.height - 2);
  else pen.text(field.label, rect.x, rect.y - 4, label);
}

/** Every field's own truth target, straight from the layout: the bounds are the field's own
 * defined rect (page fractions, top-down - the same convention `rect.y` already uses), exact by
 * construction rather than eyeballed. */
function buildTruth(pdfBytes, pageWidth, pageHeight) {
  const combCells = Object.fromEntries(FIELDS.filter((f) => f.kind === 'comb').map((f) => [f.id, f.cells]));
  const targets = fieldLayout().map(({
    id, kind, label, rect,
  }) => ({
    id,
    kind,
    bounds: {
      x: round4(rect.x / pageWidth),
      y: round4(rect.y / pageHeight),
      width: round4(rect.width / pageWidth),
      height: round4(rect.height / pageHeight),
    },
    label,
    notes: "from the form's own layout (scripts/practice-form-content.mjs): the field's own defined "
      + 'rect, exact by construction',
    ...(id in combCells ? { cells: combCells[id] } : {}),
  }));
  return {
    form: 'pdkef-practice-form',
    sha256: crypto.createHash('sha256').update(pdfBytes).digest('hex'),
    sourceUrl: 'in-repo: public/images/redaction-guide/sample.pdf',
    pageIndex: 0,
    pageSize: { width: pageWidth, height: pageHeight },
    render: null,
    notes: 'v2, a flat vector form: no AcroForm, no widgets. Every target comes straight from the '
      + "form's own layout (scripts/practice-form-content.mjs) rather than an eyeballed annotation - "
      + "the bounds are the field's own defined rect, exact by construction, and a line field's "
      + '(signature, the date beside it) is the writing area above its drawn line, per '
      + "lineWritableRect's own convention. Generated by scripts/generate-practice-form.mjs; "
      + 'regenerate rather than hand-edit.',
    targets,
  };
}

/** Builds the practice form and its ground truth. No side effects - see the module doc comment. */
export async function buildPracticeForm() {
  const document = await createPracticeDocument({
    meta: DOCUMENT_META,
    producer: 'PDkef practice form generator',
    date: new Date('2026-09-25T00:00:00Z'),
    pageSize: PAGE_SIZE,
    margin: 48,
  });
  const { pdf, pen } = document;
  const picture = await pdf.embedPng(fs.readFileSync(PICTURE_PATH));

  pen.letterhead(36);
  pen.text(TITLE, pen.right, 53, { size: 18, bold: true, end: true });
  pen.text(SUBTITLE, pen.right, 67, { size: 9, role: 'muted', end: true });
  SECTIONS.forEach(({ heading, y }) => pen.sectionHeading(heading, y));
  pen.image(picture, PICTURE.x, PICTURE.y, PICTURE.width, PICTURE.height);
  FIELDS.forEach((field) => drawField(document, field));
  DECLARATION_TEXT.forEach((line, index) => pen.text(line, pen.left, 566 + index * 14, { size: 10 }));
  pen.note(NOTE, 694);
  pen.footer(FOOTER);

  const pdfBytes = await pdf.save({ updateFieldAppearances: false });
  return { pdfBytes, truth: buildTruth(pdfBytes, ...PAGE_SIZE) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { pdfBytes, truth } = await buildPracticeForm();
  fs.writeFileSync(OUTPUT_PDF, pdfBytes);
  fs.writeFileSync(OUTPUT_TRUTH, `${JSON.stringify(truth, null, 1)}\n`);
  const preview = await renderPreview(pdfBytes, PREVIEW);
  fs.writeFileSync(OUTPUT_PREVIEW, preview);
  console.log(`Wrote ${OUTPUT_PDF} (${pdfBytes.length} bytes)`);
  console.log(`Wrote ${OUTPUT_TRUTH}`);
  console.log(`Wrote ${OUTPUT_PREVIEW} (${preview.length} bytes)`);
}
