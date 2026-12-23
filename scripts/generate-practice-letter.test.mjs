import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { PDFDocument, PDFName } from '@cantoo/pdf-lib';
import { buildPracticeLetter } from './generate-practice-letter.mjs';
import { DOCUMENT_META } from './practice-letter-content.mjs';

const committed = (name) => fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public/images/redaction-guide', name));
const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');

describe('generate-practice-letter', () => {
  let built;
  beforeAll(async () => { built = await buildPracticeLetter(); });

  it('matches the committed letter, so an edit without `npm run generate:practice-letter` fails here', () => {
    expect(sha256(built.pdfBytes)).toBe(sha256(committed('practice-letter.pdf')));
    expect(built.picture).toBe(committed('practice-letter-preview.svg').toString());
  });

  it('is two pages with an author in its details and no form', async () => {
    const doc = await PDFDocument.load(built.pdfBytes, { updateMetadata: false });
    expect(doc.getPageCount()).toBe(2);
    expect(doc.getAuthor()).toBe(DOCUMENT_META.author);
    expect(doc.catalog.get(PDFName.of('AcroForm'))).toBeUndefined();
  });
});
