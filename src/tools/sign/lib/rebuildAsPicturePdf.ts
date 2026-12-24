import { PdfOpenTimedOut } from '#lib/pdf/pdfErrors.ts';
import { getPdfLib } from '#lib/pdf/pdfLib.js';
import { getPdfjs } from '#editor/adapters/pdf/pdfjsLoader.js';
import { PDFJS_WASM_URL } from '#lib/pdf/pdfjsWasm.js';
import { withDeadline } from '#lib/telemetry/watchdog.ts';
import { codeLoadFacts } from '#lib/telemetry/codeLoadFacts.ts';
import { pdfjsProgress } from '#lib/pdf/pdfjsProgress.ts';
import { notePlace } from '#editor/export/exportPlace.ts';
import { rasterizePageToJpeg, buildImageOnlyPage } from '#editor/adapters/pdf/rasterPage.js';

/**
 * Rebuilds a PDF pdf.js can open but pdf-lib cannot parse as an image-only PDF: every page is
 * rendered untouched and embedded edge to edge. Each page's size is the displayed (rotated,
 * cropped) size pdf.js reports, so page-relative percentages map one to one.
 */
export async function rebuildAsPicturePdf(
  bytes: Uint8Array,
  { onProgress, signal }: { onProgress?: (fraction: number) => void; signal?: AbortSignal } = {},
): Promise<Uint8Array> {
  const [pdfjs, { PDFDocument }] = await Promise.all([getPdfjs(), getPdfLib()]);
  const task = pdfjs.getDocument({ data: bytes.slice(0), wasmUrl: PDFJS_WASM_URL });
  try {
    const pdfjsDoc = await withDeadline(task.promise, new PdfOpenTimedOut({ purpose: 'picture_rebuild', limitMs: 60_000, bytes: bytes.byteLength }), 'pdf_render', 'deadline_picture_rebuild_open', {
      progress: pdfjsProgress(task),
      facts: () => codeLoadFacts('pdfjs_worker'),
    });
    const newDoc = await PDFDocument.create({ updateMetadata: false });
    const pageCount = pdfjsDoc.numPages;
    for (let i = 0; i < pageCount; i++) {
      signal?.throwIfAborted();
      try {
        const { jpeg, width, height } = await rasterizePageToJpeg(await pdfjsDoc.getPage(i + 1));
        await buildImageOnlyPage(newDoc, jpeg, width, height);
      } catch (error) {
        // expected: not swallowed, rethrown unchanged with the page it was on, for the export's report
        notePlace(error, { page: i + 1, pictures_done: i });
        throw error;
      }
      onProgress?.((i + 1) / pageCount);
    }
    signal?.throwIfAborted();
    return await newDoc.save();
  } finally {
    await task.destroy();
  }
}
