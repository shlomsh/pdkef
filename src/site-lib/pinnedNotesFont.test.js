import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import * as fontkit from 'fontkit';

/** The Hebrew 'Caveat Note' face a stylesheet declares: the notes board's, and the rating dialog's note. */
const hebrewFace = (sheet) =>
  (readFileSync(new URL(sheet, import.meta.url), 'utf8').match(/@font-face\s*{[^}]*}/g) ?? []).find(
    (b) => /font-family:\s*'Caveat Note'/.test(b) && b.includes("url('/fonts/GveretLevinDemo-Regular.ttf')"),
  );
const open = (file) => fontkit.create(readFileSync(new URL(`../../public/fonts/${file}`, import.meta.url)));
const font = open('GveretLevinDemo-Regular.ttf');
const english = open('Caveat-Regular.ttf');

/** How tall a letter is drawn, as a share of the font size. */
function height(face, letter) {
  const { minY, maxY } = face.glyphForCodePoint(letter.codePointAt(0)).bbox;
  return (maxY - minY) / face.unitsPerEm;
}

/** The unicode-range of the Hebrew face as [from, to] code point pairs. */
function ranges(block) {
  const value = block.match(/unicode-range:\s*([^;]+);/)?.[1] ?? '';
  return value.split(',').map((part) => {
    const [from, to = from] = part.trim().replace(/^U\+/i, '').split('-');
    return [parseInt(from, 16), parseInt(to, 16)];
  });
}

describe.each(['./PinnedNotes.module.css', '../shell/RatingWords.module.css'])('handwritten note font in %s', (sheet) => {
  const hebrew = hebrewFace(sheet);

  it('serves Hebrew in the Caveat Note family from Gveret Levin', () => {
    expect(hebrew).toBeDefined();
    expect(hebrew).toMatch(/unicode-range:[^;]*U\+0590-05FF/);
  });

  // Gveret Levin draws its letters far larger and heavier than Caveat at the same font size.
  it('draws Hebrew letters taller than small English ones by no more than a third', () => {
    const scale = Number(hebrew.match(/size-adjust:\s*([\d.]+)%/)?.[1] ?? 100) / 100;
    const ratio = (height(font, 'ה') * scale) / height(english, 'x');
    expect(ratio).toBeGreaterThan(1.1);
    expect(ratio).toBeLessThan(1.34);
  });

  it('claims only ranges the Gveret Levin file draws, and every Hebrew letter', () => {
    for (const [from, to] of ranges(hebrew)) {
      const drawn = Array.from({ length: to - from + 1 }, (_, i) => from + i).filter((cp) => font.hasGlyphForCodePoint(cp));
      expect(drawn.length, `U+${from.toString(16)}-${to.toString(16)}`).toBeGreaterThan(0);
    }
    for (let cp = 0x05d0; cp <= 0x05ea; cp++) expect(font.hasGlyphForCodePoint(cp)).toBe(true);
  });
});
