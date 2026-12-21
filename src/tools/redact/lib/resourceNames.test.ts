// PDK-178: which resource names a content stream draws, by category, and the
// resources it lists but never draws.
import { describe, it, expect } from 'vitest';
import { PDFDocument, PDFName, type PDFDict, type PDFStream } from '@cantoo/pdf-lib';
import { contentNames, undrawnNames, usedNames } from './resourceNames.ts';

const bytes = (text: string) => new TextEncoder().encode(text);
const names = (text: string) => Object.fromEntries([...contentNames(bytes(text))].map(([category, set]) => [category, [...set].sort()]));

describe('contentNames', () => {
  it('reads each operator\'s names into the category it looks them up in', () => {
    expect(names('q /Im1 Do Q BT /F1 12 Tf (x) Tj ET /GS0 gs /Sh0 sh /CS0 cs /CS1 CS /P0 scn 0.5 /P1 SCN /Tag /MC0 BDC EMC /Tag /MC1 DP')).toEqual({
      XObject: ['Im1'],
      Font: ['F1'],
      ExtGState: ['GS0'],
      Shading: ['Sh0'],
      ColorSpace: ['CS0', 'CS1'],
      Pattern: ['P0', 'P1'],
      Properties: ['MC1', 'MC0'].sort(),
    });
  });

  it('reads a colour space named inside an inline image, and skips the image data', () => {
    expect(names('BI /W 1 /H 1 /CS /Indexed0 /BPC 8 ID \x00\x2fIm9 Do EI /Im2 Do')).toEqual({ ColorSpace: ['Indexed0'], XObject: ['Im2'] });
    expect(names('BI /Width 1 /Height 1 /ColorSpace /Cs1 /BitsPerComponent 8 ID \x00 EI')).toEqual({ ColorSpace: ['Cs1'] });
    expect(names('BI /W 1 /H 1 /CS [/I /Cs2 1 <00ff>] /BPC 8 ID \x00 EI')).toEqual({ ColorSpace: ['Cs2', 'I'] });
  });

  it('ignores a name that is only an operand of an operator that draws nothing', () => {
    expect(names('/Im1 BMC EMC [/Im2] 0 d (/Im3) Tj')).toEqual({});
  });
});

async function doc() {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const ctx = pdf.context;
  const image = (data: string) => ctx.register(ctx.stream(data, { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }));
  return { ctx, image };
}

describe('usedNames and undrawnNames', () => {
  it('follows a form with no resources of its own, which draws from the same resources', async () => {
    const { ctx, image } = await doc();
    const inner = ctx.register(ctx.stream('/Im2 Do', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 1, 1] }));
    const resources = ctx.obj({ XObject: { Fm0: inner, Im1: image('a'), Im2: image('b'), Im3: image('c') } }) as PDFDict;
    const used = usedNames(ctx, [ctx.stream('/Fm0 Do') as PDFStream], resources);
    expect(used && [...(used.get('XObject') ?? [])].sort()).toEqual(['Fm0', 'Im2']);
    expect(undrawnNames(ctx, resources, used!)).toEqual(['XObject/Im1', 'XObject/Im3']);
  });

  it('does not follow a form that brings its own resources', async () => {
    const { ctx, image } = await doc();
    const form = ctx.register(ctx.stream('/Im2 Do', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 1, 1], Resources: { XObject: { Im2: image('b') } } }));
    const resources = ctx.obj({ XObject: { Fm0: form, Im2: image('b') } }) as PDFDict;
    expect(undrawnNames(ctx, resources, usedNames(ctx, [ctx.stream('/Fm0 Do') as PDFStream], resources)!)).toEqual(['XObject/Im2']);
  });

  it('follows a tiling pattern with no resources of its own', async () => {
    const { ctx, image } = await doc();
    const pattern = ctx.register(ctx.stream('/Im1 Do', { PatternType: 1, PaintType: 1, TilingType: 1, BBox: [0, 0, 1, 1], XStep: 1, YStep: 1 }));
    const resources = ctx.obj({ Pattern: { P1: pattern }, XObject: { Im1: image('a') } }) as PDFDict;
    expect(undrawnNames(ctx, resources, usedNames(ctx, [ctx.stream('/Pattern cs /P1 scn 0 0 1 1 re f') as PDFStream], resources)!)).toEqual([]);
  });

  it('follows a Type3 font\'s glyphs when the font has no resources of its own', async () => {
    const { ctx, image } = await doc();
    const glyph = ctx.register(ctx.stream('0 0 d0 /Im1 Do'));
    const font = ctx.register(ctx.obj({ Type: 'Font', Subtype: 'Type3', CharProcs: { a: glyph } }));
    const resources = ctx.obj({ Font: { T3: font }, XObject: { Im1: image('a') } }) as PDFDict;
    expect(undrawnNames(ctx, resources, usedNames(ctx, [ctx.stream('BT /T3 1 Tf (a) Tj ET') as PDFStream], resources)!)).toEqual([]);
  });

  it('never counts a default colour space or a procedure set as undrawn', async () => {
    const { ctx } = await doc();
    const resources = ctx.obj({ ProcSet: [PDFName.of('PDF')], ColorSpace: { DefaultRGB: 'DeviceRGB', CS9: 'DeviceRGB' } }) as PDFDict;
    expect(undrawnNames(ctx, resources, usedNames(ctx, [ctx.stream('') as PDFStream], resources)!)).toEqual(['ColorSpace/CS9']);
  });

  it('gives null when a stream cannot be read', async () => {
    const { ctx } = await doc();
    const unreadable = ctx.stream('junk', { Filter: 'JBIG2Decode' }) as PDFStream;
    expect(usedNames(ctx, [unreadable], ctx.obj({}) as PDFDict)).toBeNull();
  });
});
