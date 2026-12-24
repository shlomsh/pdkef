import { describe, expect, it } from 'vitest';
import { CanvasExportFailed, PngRedrawHasNoPixels } from './imageErrors.ts';

describe('image errors', () => {
  it('CanvasExportFailed is a document error with code-shaped facts and the old defaults', () => {
    const error = new CanvasExportFailed({ width: 10, height: 20, type: 'image/png', quality: 0.5 });
    expect(error.name).toBe('CanvasExportFailed');
    expect(error.pillar).toBe('document');
    expect(error.facts).toEqual({ bytes: 'unknown', pages: 'unknown', width: 10, height: 20, type: 'image_png', quality: 0.5 });
    expect(new CanvasExportFailed({ width: 1, height: 2 }).facts).toMatchObject({ type: 'default', quality: -1 });
  });

  it('PngRedrawHasNoPixels is a document error carrying its sizes', () => {
    const error = new PngRedrawHasNoPixels({ bytes: 9, width: 0, height: 0 });
    expect(error.name).toBe('PngRedrawHasNoPixels');
    expect(error.pillar).toBe('document');
    expect(error.facts).toEqual({ bytes: 'under_1mb', pages: 'unknown', width: 0, height: 0 });
  });
});
