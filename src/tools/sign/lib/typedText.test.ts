import { describe, expect, it } from 'vitest';
import type { TextElement } from '#editor/model/editorModel.ts';
import { typedTextPatch } from './typedText.ts';

const box = (overrides: Partial<TextElement> = {}): TextElement => ({
  id: 'el-1', type: 'text', pageIndex: 0, left: 0, top: 0, text: '', fontFamily: 'Caveat', fontFamilyExplicit: false, ...overrides,
});

describe('typedTextPatch', () => {
  it('is only the text while the font can draw it', () => {
    expect(typedTextPatch(box(), 'Ann')).toEqual({ text: 'Ann' });
  });

  it('brings a font that can draw the text when the current one cannot', () => {
    expect(typedTextPatch(box(), 'שלום')).toEqual({ text: 'שלום', fontFamily: 'Gveret Levin' });
  });

  it('never replaces a font picked from the menu', () => {
    expect(typedTextPatch(box({ fontFamilyExplicit: true }), 'שלום')).toEqual({ text: 'שלום' });
    expect(typedTextPatch(box({ fontFamilyExplicit: undefined }), 'שלום')).toEqual({ text: 'שלום' });
  });
});
