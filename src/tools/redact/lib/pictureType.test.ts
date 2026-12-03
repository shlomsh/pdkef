import { describe, expect, it } from 'vitest';
import { pictureTypeOf, savedExtension } from './pictureType.ts';

describe('pictureTypeOf', () => {
  it('is null for no file and for a PDF', () => {
    expect(pictureTypeOf(null)).toBeNull();
    expect(pictureTypeOf(new File(['x'], 'a.pdf', { type: 'application/pdf' }))).toBeNull();
  });

  it('names a PNG and a JPEG by type, and by extension when the type is missing', () => {
    expect(pictureTypeOf(new File(['x'], 'shot.png', { type: 'image/png' }))).toBe('image/png');
    expect(pictureTypeOf(new File(['x'], 'photo.jpg', { type: 'image/jpeg' }))).toBe('image/jpeg');
    expect(pictureTypeOf(new File(['x'], 'shot.PNG'))).toBe('image/png');
    expect(pictureTypeOf(new File(['x'], 'photo.jpeg'))).toBe('image/jpeg');
  });

  it('trusts the type over the name, as the page that was shown did', () => {
    expect(pictureTypeOf(new File(['x'], 'photo.png', { type: 'image/jpeg' }))).toBe('image/jpeg');
    expect(pictureTypeOf(new File(['x'], 'shot.jpg', { type: 'image/png' }))).toBe('image/png');
  });
});

describe('savedExtension', () => {
  it('keeps the kind that was opened', () => {
    expect(savedExtension(null)).toBe('.pdf');
    expect(savedExtension('image/png')).toBe('.png');
    expect(savedExtension('image/jpeg')).toBe('.jpg');
  });
});
