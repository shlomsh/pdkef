import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as fontkit from 'fontkit';
import { PDFDocument, decodePDFRawStream } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import { buildPracticeBooklet } from './generate-practice-booklet.mjs';
import { fontPath } from './practice-document-kit.mjs';
import { MARGIN, PAGES, PAGE_SIZE, VIEWS } from './practice-booklet-content.mjs';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public/images/practice');
const read = (name) => fs.readFileSync(path.join(dir, name));

describe('generate-practice-booklet', () => {
  // The pictures' own bytes may differ between machines (sharp), so what is drawn on each page is compared, not the file.
  it('draws what the committed booklet has, so an edit without `npm run generate:practice-booklet` fails here', async () => {
    const drawn = async (bytes) => {
      const pdf = await PDFDocument.load(bytes);
      return pdf.getPages().map((page) => page.node.Contents().asArray()
        .map((ref) => Buffer.from(decodePDFRawStream(pdf.context.lookup(ref)).decode()).toString('latin1')).join('\n'));
    };
    const picture = read('morning.jpg');
    const built = await drawn(await buildPracticeBooklet(Object.fromEntries(Object.keys(VIEWS).map((name) => [name, picture]))));
    expect(built).toHaveLength(PAGES.length);
    expect(built).toEqual(await drawn(read('booklet.pdf')));
  });

  it('keeps every line inside the page', () => {
    const font = fontkit.create(fs.readFileSync(fontPath('Arimo-Regular')));
    const width = (line) => (font.layout(line).advanceWidth / font.unitsPerEm) * 15;
    expect(PAGES.flatMap((page) => page.lines).filter((line) => width(line) > PAGE_SIZE[0] - 2 * MARGIN)).toEqual([]);
  });

  // Compress is tried on these two: each has to be over the sizes a form asks for.
  it.each(['booklet.pdf', 'evening-large.jpg'])('%s is worth compressing', (name) => {
    expect(read(name).length).toBeGreaterThan(500 * 1024);
  });
});
