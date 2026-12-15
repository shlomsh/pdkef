import { DiagnosedError } from '../telemetry/diagnosedError.ts';

// The one way a canvas becomes a Blob, shared by Compress and Scan so they
// cannot drift on it.
export function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new DiagnosedError('CanvasExportFailed', 'Canvas export failed', { width: canvas.width, height: canvas.height, type: (type ?? 'default').replace('/', '_'), quality: quality ?? -1 }))),
      type,
      quality,
    );
  });
}
