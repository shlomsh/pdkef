import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as fontkit from 'fontkit';
import { describe, expect, it } from 'vitest';
import { ABSTRACT_SIZE, BODY_SIZE, buildPracticePaper } from './generate-practice-paper.mjs';
import { fontPath } from './practice-document-kit.mjs';
import { ABSTRACT, COLUMN_WIDTH, MARGIN, PAGE_SIZE, SECTIONS } from './practice-paper-content.mjs';

const committed = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public/images/paper-reader-guide/practice-paper.pdf');
const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');

describe('generate-practice-paper', () => {
  it('matches the committed paper, so an edit without `npm run generate:practice-paper` fails here', async () => {
    expect(sha256(await buildPracticePaper())).toBe(sha256(fs.readFileSync(committed)));
  });

  it('keeps every line inside its column', () => {
    const font = fontkit.create(fs.readFileSync(fontPath('Arimo-Regular')));
    const tooWide = (lines, size, width) => lines.filter((line) => (font.layout(line).advanceWidth / font.unitsPerEm) * size > width);
    expect(tooWide(ABSTRACT.lines, ABSTRACT_SIZE, PAGE_SIZE[0] - 2 * MARGIN)).toEqual([]);
    expect(tooWide(SECTIONS.flatMap((section) => section.paragraphs.flat()), BODY_SIZE, COLUMN_WIDTH)).toEqual([]);
  });
});
