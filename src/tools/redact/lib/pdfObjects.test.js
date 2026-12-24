import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFName, PDFNumber, StandardFonts } from '@cantoo/pdf-lib';
import { collectCheckboxGlyphs, extractPageObjects } from '#editor/adapters/pdf/pdfObjects.js';
import { withPreviews } from './objectPreviews.test-helper.js';

/** One page whose content stream is `stream`, with `fonts` as its /Font resources. */
async function pageWith(stream, fonts) {
  const document = await PDFDocument.create();
  const page = document.addPage([600, 800]);
  const fontDict = document.context.obj({});
  for (const [name, dict] of Object.entries(fonts(document))) fontDict.set(PDFName.of(name), dict);
  page.node.set(PDFName.of('Resources'), document.context.obj({ Font: fontDict }));
  page.node.set(PDFName.of('Contents'), document.context.register(document.context.flateStream(stream)));
  const reloaded = await PDFDocument.load(await document.save());
  return reloaded.getPage(0);
}

const rounded = (box) => Object.fromEntries(Object.entries(box).map(([key, value]) => [key, Number(value.toFixed(4))]));

describe('collectCheckboxGlyphs', () => {
  it('bounds a Zapf Dingbats ❏ or ❑ by the square a person sees, not the font-wide line box', async () => {
    const page = await pageWith('BT /Z 10 Tf 1 0 0 1 100 200 Tm (o) Tj 1 0 0 1 300 200 Tm (q) Tj ET', (document) => ({
      Z: document.context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: StandardFonts.ZapfDingbats }),
    }));
    // The inner contours of a74 (x 64-590, y 134-662) and a75 (x 66-598,
    // y 123-660) per 1000 em, at 10pt.
    expect(collectCheckboxGlyphs(page).map(rounded)).toEqual([
      { x: 100.64, y: 201.34, width: 5.26, height: 5.28 },
      { x: 300.66, y: 201.23, width: 5.32, height: 5.37 },
    ]);
  });

  it('keeps the square under the text matrix, horizontal scaling and rise', async () => {
    const page = await pageWith('BT /Z 10 Tf 50 Tz 2 Ts 2 0 0 2 100 200 Tm (q) Tj ET', (document) => ({
      Z: document.context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: StandardFonts.ZapfDingbats }),
    }));
    // x: (66..598)/1000 * 10pt * 0.5 Tz, then * 2; y: (123..660)/1000 * 10pt + 2 rise, then * 2.
    expect(collectCheckboxGlyphs(page).map(rounded)).toEqual([
      { x: 100.66, y: 206.46, width: 5.32, height: 10.74 },
    ]);
  });

  // Sign finds a form's checkboxes by it, so the Descent counts as the file wrote it, minus or not.
  it.each([
    [-200, { x: 100, y: 198, width: 7, height: 10 }],
    [200, { x: 100, y: 202, width: 7, height: 6 }],
  ])('keeps the advance-by-ascent box for a ☐ in any other font, Descent %i', async (Descent, box) => {
    const page = await pageWith('BT /U 10 Tf 1 0 0 1 100 200 Tm (A) Tj ET', (document) => {
      const toUnicode = document.context.register(document.context.flateStream(
        'begincmap 1 beginbfchar <41> <2610> endbfchar endcmap',
      ));
      const descriptor = document.context.obj({ Type: 'FontDescriptor', Ascent: 800, Descent });
      return {
        U: document.context.obj({
          Type: 'Font',
          Subtype: 'TrueType',
          BaseFont: 'SomeSymbols',
          FirstChar: 65,
          Widths: [PDFNumber.of(700)],
          FontDescriptor: document.context.register(descriptor),
          ToUnicode: toUnicode,
        }),
      };
    });
    expect(collectCheckboxGlyphs(page).map(rounded)).toEqual([box]);
  });
});

describe('collectCheckboxGlyphs in a symbol font (FORM-20)', () => {
  /** A one-glyph-per-code TrueType font under `baseFont`, 700 wide, the way a Word export writes it. */
  const symbolFont = (baseFont, firstChar = 0x6c) => (document) => {
    const descriptor = document.context.obj({ Type: 'FontDescriptor', Ascent: 800, Descent: -200 });
    return {
      S: document.context.obj({
        Type: 'Font',
        Subtype: 'TrueType',
        BaseFont: baseFont,
        FirstChar: firstChar,
        Widths: [PDFNumber.of(700), PDFNumber.of(700), PDFNumber.of(700), PDFNumber.of(700)],
        FontDescriptor: document.context.register(descriptor),
      }),
    };
  };

  it('bounds a Wingdings box by the square a person sees, not the font-wide line box', async () => {
    const page = await pageWith('BT /S 10 Tf 1 0 0 1 100 200 Tm (o) Tj 1 0 0 1 300 200 Tm (q) Tj ET', symbolFont('Wingdings'));
    // The inner (hole) contours of Wingdings 0x6F (x 181-711, y 96-626) and 0x71 (x 133-663,
    // y 145-675) per 1000 em, at 10pt; the drop shadow around them is not the box.
    expect(collectCheckboxGlyphs(page).map(rounded)).toEqual([
      { x: 101.81, y: 200.96, width: 5.3, height: 5.3 },
      { x: 301.33, y: 201.45, width: 5.3, height: 5.3 },
    ]);
  });

  it('keeps the advance-by-ascent box for a Wingdings code whose square is not measured', async () => {
    // 0xA8 is in the box family, but its glyph is one contour with no hole to read a square from.
    const page = await pageWith('BT /S 10 Tf 1 0 0 1 100 200 Tm (\xA8) Tj ET', symbolFont('Wingdings', 0xa8));
    expect(collectCheckboxGlyphs(page).map(rounded)).toEqual([{ x: 100, y: 198, width: 7, height: 10 }]);
  });

  it('keeps a Wingdings square under the text matrix, horizontal scaling and rise', async () => {
    const page = await pageWith('BT /S 10 Tf 50 Tz 2 Ts 2 0 0 2 100 200 Tm (q) Tj ET', symbolFont('Wingdings'));
    // x: (133..663)/1000 * 10pt * 0.5 Tz, then * 2; y: (145..675)/1000 * 10pt + 2 rise, then * 2 (the 200 is a translation, not scaled).
    expect(collectCheckboxGlyphs(page).map(rounded)).toEqual([{ x: 101.33, y: 206.9, width: 5.3, height: 10.6 }]);
  });

  it('bounds a Wingdings box shown through a two-byte font by its square too', async () => {
    const page = await pageWith('BT /S 10 Tf 1 0 0 1 100 200 Tm [<0089>] TJ ET', (document) => {
      const toUnicode = document.context.register(document.context.flateStream(
        'begincmap 1 beginbfchar <0089> <F071> endbfchar endcmap',
      ));
      const descriptor = document.context.obj({ Type: 'FontDescriptor', Ascent: 800, Descent: -200 });
      const descendant = document.context.obj({
        Type: 'Font', Subtype: 'CIDFontType2', DW: 700, FontDescriptor: document.context.register(descriptor),
      });
      return {
        S: document.context.obj({
          Type: 'Font',
          Subtype: 'Type0',
          BaseFont: 'ABCDEE+Wingdings',
          Encoding: 'Identity-H',
          DescendantFonts: [document.context.register(descendant)],
          ToUnicode: toUnicode,
        }),
      };
    });
    expect(collectCheckboxGlyphs(page).map(rounded)).toEqual([{ x: 101.33, y: 201.45, width: 5.3, height: 5.3 }]);
  });

  it('bounds a Wingdings box shown through a two-byte font by its square when ToUnicode names the box as U+2751 (FORM-37)', async () => {
    const page = await pageWith('BT /S 10 Tf 1 0 0 1 100 200 Tm [<0089>] TJ ET', (document) => {
      const toUnicode = document.context.register(document.context.flateStream(
        'begincmap 1 beginbfchar <0089> <2751> endbfchar endcmap',
      ));
      const descriptor = document.context.obj({ Type: 'FontDescriptor', Ascent: 800, Descent: -200 });
      const descendant = document.context.obj({
        Type: 'Font', Subtype: 'CIDFontType2', DW: 700, FontDescriptor: document.context.register(descriptor),
      });
      return {
        S: document.context.obj({
          Type: 'Font',
          Subtype: 'Type0',
          BaseFont: 'BCDEEE+Wingdings-Regular',
          Encoding: 'Identity-H',
          DescendantFonts: [document.context.register(descendant)],
          ToUnicode: toUnicode,
        }),
      };
    });
    expect(collectCheckboxGlyphs(page).map(rounded)).toEqual([{ x: 101.33, y: 201.45, width: 5.3, height: 5.3 }]);
  });

  it('reads a Wingdings bullet as nothing', async () => {
    const page = await pageWith('BT /S 10 Tf 1 0 0 1 100 200 Tm (l) Tj ET', symbolFont('Wingdings'));
    expect(collectCheckboxGlyphs(page)).toEqual([]);
  });

  it('reads the same code in an ordinary font as nothing: the character alone says nothing', async () => {
    const page = await pageWith('BT /S 10 Tf 1 0 0 1 100 200 Tm (o) Tj ET', symbolFont('Times New Roman'));
    expect(collectCheckboxGlyphs(page)).toEqual([]);
  });

  it('names the family through a subset tag, an escaped space and a style', async () => {
    const page = await pageWith('BT /S 10 Tf 1 0 0 1 100 200 Tm (o) Tj ET', symbolFont('ABCDEE+Wingdings,Bold'));
    expect(collectCheckboxGlyphs(page)).toHaveLength(1);
  });

  it('reads Wingdings 2\'s box through a two-byte font whose ToUnicode puts it at U+F02A', async () => {
    const page = await pageWith('BT /S 10 Tf 1 0 0 1 100 200 Tm [<000D>] TJ ET', (document) => {
      const toUnicode = document.context.register(document.context.flateStream(
        'begincmap 1 beginbfchar <000D> <F02A> endbfchar endcmap',
      ));
      const descriptor = document.context.obj({ Type: 'FontDescriptor', Ascent: 800, Descent: -200 });
      const descendant = document.context.obj({
        Type: 'Font', Subtype: 'CIDFontType2', DW: 700, FontDescriptor: document.context.register(descriptor),
      });
      return {
        S: document.context.obj({
          Type: 'Font',
          Subtype: 'Type0',
          BaseFont: 'ABCDEE+Wingdings 2',
          Encoding: 'Identity-H',
          DescendantFonts: [document.context.register(descendant)],
          ToUnicode: toUnicode,
        }),
      };
    });
    // The ring's outer edge (x 84-615, y 0-530 per 1000 em): the stroke is part of the box.
    expect(collectCheckboxGlyphs(page).map(rounded)).toEqual([{ x: 100.84, y: 200, width: 5.31, height: 5.3 }]);
  });

  it('does not read Wingdings 2\'s code as a box in plain Wingdings', async () => {
    // 0x2A ('*') means a box only in Wingdings 2; the family is part of the evidence.
    const page = await pageWith('BT /S 10 Tf 1 0 0 1 100 200 Tm (*) Tj ET', symbolFont('Wingdings'));
    expect(collectCheckboxGlyphs(page)).toEqual([]);
  });
});

describe('extractPageObjects', () => {
  it('previews a text run whose glyphs decode to Hebrew in visual (drawing) order in reading order', async () => {
    // The content stream shows codes 41 42 43 44, which this ToUnicode CMap
    // maps to ף ג א ה in that order: the drawing order a PDF actually uses
    // for RTL text, not the reading order "האגף".
    const page = await pageWith('BT /H 10 Tf 1 0 0 1 100 200 Tm (ABCD) Tj ET', (document) => {
      const toUnicode = document.context.register(document.context.flateStream(
        'begincmap 4 beginbfchar <41> <05E3> <42> <05D2> <43> <05D0> <44> <05D4> endbfchar endcmap',
      ));
      return {
        H: document.context.obj({
          Type: 'Font',
          Subtype: 'TrueType',
          BaseFont: 'SomeHebrewFont',
          FirstChar: 65,
          Widths: [PDFNumber.of(500), PDFNumber.of(500), PDFNumber.of(500), PDFNumber.of(500)],
          ToUnicode: toUnicode,
        }),
      };
    });
    const { objects } = extractPageObjects(page, 0);
    expect(objects.filter((o) => o.kind === 'text').map((o) => o.preview)).toEqual([undefined]);
    const previewed = await withPreviews(await page.doc.save(), objects);
    expect(previewed.filter((o) => o.kind === 'text').map((o) => o.preview)).toEqual(['האגף']);
  });
});

describe('extractPageObjects: the box Delete outlines', () => {
  /** A TrueType font whose A is 500 wide, with `Descent` as given. */
  const plainFont = (Descent) => (document) => ({
    F: document.context.obj({
      Type: 'Font', Subtype: 'TrueType', BaseFont: 'Some', FirstChar: 65, Widths: [PDFNumber.of(500)],
      FontDescriptor: document.context.register(document.context.obj({ Type: 'FontDescriptor', Ascent: 800, Descent })),
    }),
  });

  it('measures a line by its own letter spacing, not by one an earlier q ... Q set (Word squeezes a page number this way)', async () => {
    const page = await pageWith(
      'q BT /F 10 Tf -2 Tc 1 0 0 1 10 20 Tm (AA) Tj ET Q q BT /F 10 Tf 1 0 0 1 100 200 Tm (AAAA) Tj ET Q',
      plainFont(-200),
    );
    const { objects } = extractPageObjects(page, 0);
    expect(objects.map(({ bbox }) => rounded(bbox))).toEqual([
      { x: 10, y: 18, width: 8, height: 10 },
      { x: 100, y: 198, width: 20, height: 10 },
    ]);
    // What stands in for the deleted words moves the cursor by exactly their width.
    expect(objects[1].replacement).toBe('[-2000] TJ');
  });

  it('brings back every text setting Q restores, and leaves them alone when a Q has no q', async () => {
    const page = await pageWith(
      'BT /F 10 Tf ET q BT 20 Tf 3 Tc 50 Tz 4 Ts ET Q BT 1 0 0 1 100 200 Tm (AA) Tj ET Q BT 1 0 0 1 100 300 Tm (AA) Tj ET',
      plainFont(-200),
    );
    expect(extractPageObjects(page, 0).objects.map(({ bbox }) => rounded(bbox))).toEqual([
      { x: 100, y: 198, width: 10, height: 10 },
      { x: 100, y: 298, width: 10, height: 10 },
    ]);
  });

  it('reaches below the baseline when a file writes its Descent without the minus (Chrome and Google Docs do)', async () => {
    const page = await pageWith('BT /F 10 Tf 1 0 0 1 100 200 Tm (AA) Tj ET', plainFont(200));
    expect(rounded(extractPageObjects(page, 0).objects[0].bbox)).toEqual({ x: 100, y: 198, width: 10, height: 10 });
  });
});

describe('PDkef marks (RED-55)', () => {
  it('reports one mark for a PDkef sequence, absorbing the text inside its own BDC', async () => {
    const page = await pageWith(
      '/PDkef BMC q 1 0 0 1 100 200 cm 2 w 0 0 m 10 10 l S /Span <</ActualText (x)>> BDC BT /F 10 Tf 0 20 Td (x) Tj ET EMC Q EMC',
      (document) => ({ F: document.context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: StandardFonts.Helvetica }) }),
    );
    const { objects, bytes } = extractPageObjects(page, 0);
    expect(objects.map((o) => o.kind)).toEqual(['mark']);
    const [mark] = objects;
    expect(new TextDecoder().decode(bytes.slice(mark.start, mark.end)).startsWith('/PDkef BMC')).toBe(true);
    expect(new TextDecoder().decode(bytes.slice(mark.start, mark.end)).endsWith('EMC')).toBe(true);
    // The path (0,0)-(10,10) at (100,200), widened by half the 2pt line; the text lies above it.
    expect(mark.bbox.x).toBeCloseTo(99, 5);
    expect(mark.bbox.y).toBeCloseTo(199, 5);
    expect(mark.bbox.y + mark.bbox.height).toBeGreaterThan(220);
  });

  it('offers no unit for paths outside a PDkef mark', async () => {
    const page = await pageWith('q 1 w 10 10 m 50 50 l S 0 0 100 20 re f /Other BMC 5 5 m 9 9 l S EMC Q', () => ({}));
    expect(extractPageObjects(page, 0).objects).toEqual([]);
  });
});
