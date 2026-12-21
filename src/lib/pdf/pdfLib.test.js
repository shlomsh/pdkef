import { describe, expect, it } from 'vitest';
import { getPdfLib } from './pdfLib.js';
import '@cantoo/pdf-lib';

// Production 2026-12-15: a Redact parse failure arrived named `zo`. pdf-lib's error classes never set `name`, so
// reports fell back to the constructor's name, which the production build shortens.
describe('getPdfLib', () => {
  it('gives every pdf-lib error class its own name, so a report says which one it was', async () => {
    const lib = await getPdfLib();
    const parse = await lib.PDFDocument.load(new TextEncoder().encode('%PDF-\n1 0 obj\n<<>>\nendobj\n%%EOF')).catch((error) => error);
    expect(parse.name).toBe('NumberParsingError');
    expect(lib.EncryptedPDFError.prototype.name).toBe('EncryptedPDFError');
    expect(lib.MissingCatalogError.prototype.name).toBe('MissingCatalogError');
  });
});
