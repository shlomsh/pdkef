import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { PDFDocument, PDFName } from '@cantoo/pdf-lib';
import { buildPracticeLetter } from './generate-practice-letter.mjs';
import { DOCUMENT_META } from './practice-letter-content.mjs';

const LETTER_PDF = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public/images/redaction-guide/practice-letter.pdf');
const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');

describe('generate-practice-letter', () => {
  let built;
  beforeAll(async () => { built = await buildPracticeLetter(); });

  it('matches the committed letter, so an edit without `npm run generate:practice-letter` fails here', () => {
    expect(sha256(built)).toBe(sha256(fs.readFileSync(LETTER_PDF)));
  });

  it('is one page with an author in its details and no form', async () => {
    const doc = await PDFDocument.load(built, { updateMetadata: false });
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getAuthor()).toBe(DOCUMENT_META.author);
    expect(doc.catalog.get(PDFName.of('AcroForm'))).toBeUndefined();
  });
});
