import { DocumentError } from '../telemetry/diagnosedError.ts';

/** The browser could not turn a canvas into a picture file. */
export class CanvasExportFailed extends DocumentError {
  constructor({ width, height, type = 'default', quality = -1 }: { width: number; height: number; type?: string; quality?: number }) {
    super('CanvasExportFailed', 'Canvas export failed', { bytes: 'unknown', pages: 'unknown', width, height, type: type.replace('/', '_'), quality });
  }
}

/** A PNG decoded in the browser but has no pixels to redraw. */
export class PngRedrawHasNoPixels extends DocumentError {
  constructor({ bytes, width, height }: { bytes: number; width: number; height: number }) {
    super('PngRedrawHasNoPixels', 'The image has no pixels.', { bytes, pages: 'unknown', width, height });
  }
}
