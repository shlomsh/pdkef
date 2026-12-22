/**
 * Every word and position on the practice letter: the made-up document the home page opens in
 * Redact (PDK-189). `generate-practice-letter.mjs` draws it; nothing else holds its text.
 *
 * It is a letter someone would really have to send on, with more on it than the reader needs:
 * a photo to blur, a name and an ID number that come back several times (Find), a table of
 * numbers to black out, and a private note to delete.
 *
 * Every value is plainly invented, and `practice-letter-content.test.mjs` holds it to that: an ID
 * number whose first group is never issued, a phone number from the range kept for fiction,
 * an example.com address, an account number that fails its check digit.
 *
 * Positions are points from the page's top edge. Colours are `global.css` token names, resolved
 * when the file is generated (`practice-document-kit.mjs`).
 */

/** A4 portrait, in points. */
export const PAGE_SIZE = [595, 842];

export const PERSON = {
  name: 'Poppy Marlowe',
  idNumber: '000-12-3456',
  born: '14 July 1992',
  address: '7 Teacup Lane, Sampleton',
  phone: '(202) 555-0142',
  email: 'sourdough.fan@example.com',
  account: '1234567890',
};

/** What the file says about itself. The author is on no page, so only the file's details show it. */
export const DOCUMENT_META = {
  title: 'Proof of employment',
  author: 'Dana Quill',
  subject: 'A made-up letter for practising in PDkef',
};

export const PALETTE_TOKENS = {
  ink: '--color-text',
  muted: '--color-muted',
  accent: '--color-primary',
  soft: '--color-primary-soft',
  rule: '--color-border',
  paper: '--color-paper',
  paperEdge: '--color-clay',
};

export const LETTERHEAD = {
  name: 'Paper Lantern Bakery',
  line: 'Bread, buns and good company',
};

export const TITLE = 'Proof of employment';
export const DATE = '1 October 2026';

export const OPENING = [
  'To whom it may concern,',
  `This letter confirms that ${PERSON.name} (ID ${PERSON.idNumber}) has worked at`,
  `${LETTERHEAD.name} since 4 March 2021, full time, as a senior baker.`,
];

export const DETAILS = {
  heading: 'Personal details',
  /** Pairs share a row. No row holds two numbers side by side: Find reads across the row, and would take them as one. */
  rows: [
    [['Full name', PERSON.name], ['ID number', PERSON.idNumber]],
    [['Home address', PERSON.address], ['Phone', PERSON.phone]],
    [['Date of birth', PERSON.born], ['Email', PERSON.email]],
  ],
};

export const PAY = {
  heading: 'Pay',
  columns: ['Month', 'Salary', 'Tax', 'Paid'],
  rows: [
    ['July', 4280, 812.4],
    ['August', 4455, 853.1],
    ['September', 4280, 812.4],
  ],
  account: `Paid into account ${PERSON.account}, Sampleton Savings Bank`,
};

export const NOTE = {
  heading: 'For our own file, please do not share',
  lines: [
    `${PERSON.name} was on sick leave from 3 to 17 June, doctor's letter received.`,
    'A pay advance in May was paid back in full by the end of July.',
  ],
};

export const CLOSING = {
  greeting: 'Kind regards,',
  signature: 'Basil Thornberry',
  name: 'Basil Thornberry',
  role: `Owner, ${LETTERHEAD.name}`,
};

export const FOOTER = {
  disclaimer: 'Fictional document. No real personal data.',
  source: 'PDkef practice letter',
};

/** `1234.5` as `$1,234.50`. The dollar sign also keeps two amounts in a row from reading as one phone number. */
export function money(amount) {
  return `$${amount.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
}
