import { CanvasExportFailed } from './imageErrors.ts';

// The one way a canvas becomes a Blob, shared by Compress and Scan so they
// cannot drift on it.
export function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new CanvasExportFailed({ width: canvas.width, height: canvas.height, type, quality }))),
      type,
      quality,
    );
  });
}
