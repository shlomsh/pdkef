/**
 * Source of truth for the app's own practice form (SNG-10 v2): every string, the page size, and the
 * LAYOUT - every writable field's kind and rect, in one place. It is the form a new baker fills in
 * at the same invented bakery that wrote the practice letter (PDK-189); the letterhead and colours
 * they share are in `practice-document-kit.mjs`. The fields have not moved since SNG-10: restyle around them.
 *
 * `scripts/generate-practice-form.mjs` imports this module twice over: once to draw the page
 * (`@cantoo/pdf-lib` calls, positioning arithmetic) and once to derive the scored corpus's ground
 * truth (`src/tools/sign/lib/fields/corpus/scoring/ground-truth/practice-form-page1.json`), so a field
 * moved here moves in both places at once and can never quietly drift out of sync with what the
 * page actually draws. The last card on the home page opens it in Sign; the first screen opens
 * the letter in Redact.
 *
 * v2 is a flat vector form: no `/AcroForm`, no widgets, every box and comb cell is drawn ink the
 * detector has to read off the page's own content stream, the same as a real form someone receives
 * (`src/tools/sign/lib/fields/pageInk.js`, `formGrid.js`, `formCells.js`). It replaces v1, a field-trip
 * permission slip built as an interactive AcroForm and now frozen at
 * `src/tools/sign/lib/fields/__fixtures__/practice-form-v1.pdf` for the tests that still need its exact
 * geometry.
 */

/** Page size in points, [width, height]. A4 portrait. */
export const PAGE_SIZE = [595, 842];

export const DOCUMENT_META = {
  title: 'New baker form',
  author: 'Paper Lantern Bakery',
  subject: 'A made-up form for practising in PDkef',
};

/** What the form is, beside the bakery's letterhead. */
export const TITLE = 'New baker form';
export const SUBTITLE = 'Fill it in, then sign at the bottom';

/** Section headings, top-down y of the heading's own baseline. */
export const SECTIONS = [
  { id: 'personal', heading: 'Personal details', y: 110 },
  { id: 'employment', heading: 'Work', y: 362 },
  { id: 'declaration', heading: 'Declaration', y: 540 },
];

/** The shopfront picture: beside the short fields at the top, clear of every one of them. */
export const PICTURE = { x: 397, y: 128, width: 150, height: 103.125 };

/** The declaration, wrapped by hand. It never says "signature", "sign" or "date": those words
 * belong to the two fields below it, not to the paragraph introducing them. */
export const DECLARATION_TEXT = [
  'I declare that the details on this form are true and complete, and that I',
  'will tell the bakery in writing if any of them change.',
];

export const NOTE = {
  heading: 'What happens next',
  lines: [
    'We keep this form at the bakery and hand you an apron, a key and your first loaf.',
    'The ovens go on at five. Coffee is ready by half past four.',
  ],
};

export const FOOTER = {
  disclaimer: 'Fictional form. No real personal data.',
  source: 'PDkef practice form',
};

/** Every text/date box and comb cell shares this height (PDF points). */
const FIELD_HEIGHT = 22;
/** Comb cells are square-ish, contiguous, this wide each. */
const COMB_CELL_WIDTH = 20;

/**
 * Every writable field, in on-page order. A regular field carries `rect` (top-down: `y` is the
 * distance from the page's own top edge to the field's own top edge). A line field (`signature`,
 * `signature_date`) carries `line` instead - see `lineWritableRect` below for how its rect is
 * derived from it.
 */
export const FIELDS = [
  { id: 'full_name', kind: 'text', label: 'Full name', rect: { x: 48, y: 136, width: 272, height: FIELD_HEIGHT } },
  {
    id: 'id_number', kind: 'comb', label: 'ID number',
    rect: { x: 48, y: 180, width: COMB_CELL_WIDTH * 9, height: FIELD_HEIGHT }, cells: 9,
  },
  { id: 'date_of_birth', kind: 'date', label: 'Date of birth', rect: { x: 48, y: 224, width: 136, height: FIELD_HEIGHT } },
  { id: 'phone', kind: 'text', label: 'Phone', rect: { x: 200, y: 224, width: 180, height: FIELD_HEIGHT } },
  { id: 'street_address', kind: 'text', label: 'Street address', rect: { x: 48, y: 268, width: 452, height: FIELD_HEIGHT } },
  { id: 'city', kind: 'text', label: 'City', rect: { x: 48, y: 312, width: 204, height: FIELD_HEIGHT } },
  {
    id: 'postal_code', kind: 'comb', label: 'Postal code',
    rect: { x: 268, y: 312, width: COMB_CELL_WIDTH * 7, height: FIELD_HEIGHT }, cells: 7,
  },
  { id: 'employer', kind: 'text', label: 'Last employer', rect: { x: 48, y: 388, width: 272, height: FIELD_HEIGHT } },
  { id: 'start_date', kind: 'date', label: 'Start date', rect: { x: 48, y: 432, width: 136, height: FIELD_HEIGHT } },
  { id: 'has_other_job', kind: 'checkbox', label: 'I have another job', rect: { x: 48, y: 470, width: 12, height: 12 } },
  { id: 'receives_pension', kind: 'checkbox', label: 'I receive a pension', rect: { x: 48, y: 494, width: 12, height: 12 } },
  { id: 'signature', kind: 'signature', label: 'Signature', line: { x0: 48, x1: 300, y: 640 } },
  { id: 'signature_date', kind: 'date', label: 'Date', line: { x0: 336, x1: 472, y: 640 } },
];

/** A line field's own writable rect, in the same top-down `{x, y, width, height}` shape a boxed
 * field's `rect` uses: the strip a person writes in sits ABOVE the line, one field-height tall,
 * spanning the line's own length. There is no drawn box for a line field - the rule itself, plus
 * this convention, is the whole field. */
export function lineWritableRect(line) {
  return { x: line.x0, y: line.y - FIELD_HEIGHT, width: line.x1 - line.x0, height: FIELD_HEIGHT };
}

/**
 * Every writable field, normalized to `{ id, kind, label, rect }` - the one shape both the
 * generator (drawing) and the truth builder (scoring ground truth) read. A boxed field's `rect` is
 * its own; a line field's is derived through `lineWritableRect`.
 */
export function fieldLayout() {
  return FIELDS.map(({ id, kind, label, rect, line }) => ({
    id, kind, label, rect: rect ?? lineWritableRect(line),
  }));
}
