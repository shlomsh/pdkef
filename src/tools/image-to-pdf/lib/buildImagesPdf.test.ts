import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildImagesPdf, imagesFacts, reportBuildError, stillListed } from './buildImagesPdf.ts';
import { imagesToPdf, UnreadableImageError } from '#lib/images/imagesToPdf.js';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { documentFailed } from '#lib/telemetry/failed.ts';
import { diagnosisOf } from '#lib/telemetry/diagnosedError.ts';

// The counting test runs the real imagesToPdf: cut.png is bytes neither pdf-lib nor a browser decoder (absent here) can
// read, so it is really skipped. The second test is the one forced call (marked where it is).
vi.mock('#lib/images/imagesToPdf.js', { spy: true });
vi.mock('#lib/telemetry/errorReport.ts', { spy: true });

// A real, valid 1x1 transparent PNG (67 bytes).
const PNG_1X1_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const png = () => Uint8Array.from(atob(PNG_1X1_BASE64), (c) => c.charCodeAt(0));
const files = ['a.png', 'cut.png', 'c.png'].map((name) => new File([name === 'cut.png' ? png().slice(0, 40) : png()], name, { type: 'image/png' }));

describe('buildImagesPdf (DEBT-75)', () => {
  beforeEach(() => { vi.mocked(imagesToPdf).mockReset(); vi.mocked(reportError).mockClear(); });

  it('counts the pages kept and names the pictures left out', async () => {
    const onUnreadable = vi.fn();
    const built = await buildImagesPdf(files, () => {}, new AbortController().signal, onUnreadable);
    expect(built.pageCount).toBe(2);
    expect(onUnreadable).toHaveBeenCalledWith([files[1]]);
  });

  it('leaves out a JPG nothing can read, as it does a PNG (PDK-253)', async () => {
    const onUnreadable = vi.fn();
    const bad = new File([new Uint8Array([1, 2, 3])], 'kitchen.jpg', { type: 'image/jpeg' });
    const built = await buildImagesPdf([files[0], bad, files[2]], () => {}, new AbortController().signal, onUnreadable);
    expect(built.pageCount).toBe(2);
    expect(onUnreadable).toHaveBeenCalledWith([bad]);
  });

  it('names nothing for a build that was replaced meanwhile', async () => {
    const controller = new AbortController();
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: buildImagesPdf's own guard needs an abort after the last picture, but the real imagesToPdf throws at its end, so only an abort inside pdf.save() reaches it, which a test cannot time.
    vi.mocked(imagesToPdf).mockImplementation(async (_files, _progress, _signal, options) => {
      options?.onSkip?.(files[1]);
      controller.abort();
      return new Blob(['pdf']);
    });
    const onUnreadable = vi.fn();
    await buildImagesPdf(files, () => {}, controller.signal, onUnreadable);
    expect(onUnreadable).not.toHaveBeenCalled();
  });
});

describe('reportBuildError', () => {
  beforeEach(() => { vi.mocked(reportError).mockClear(); });

  it('reports a failure of ours', () => {
    const err = new Error('boom');
    reportBuildError(err);
    expect(reportError).toHaveBeenCalledWith('pdf_tool_run', expect.objectContaining({ name: 'ImagesToPdfBuildFailed', cause: err }), 'build_pdf_from_images');
  });

  it('reports the wrapped failure it is given, and the raw one when it is given none', () => {
    const err = new Error('boom');
    const wrapped = documentFailed('ImagesToPdfBuild', err, { bytes: 1, pages: 'unknown' });
    reportBuildError(err, wrapped);
    expect(reportError).toHaveBeenLastCalledWith('pdf_tool_run', wrapped, 'build_pdf_from_images');
    reportBuildError(new UnreadableImageError('cut.png'), wrapped);
    expect(reportError).toHaveBeenCalledTimes(1);
  });

  it('reports nothing for a picture neither decoder can read', () => {
    reportBuildError(new UnreadableImageError('cut.png'));
    expect(reportError).not.toHaveBeenCalled();
  });
});

describe('which picture failed the build', () => {
  it('names one picture of a type it cannot add by its place, size and kind, and the build fails', async () => {
    vi.mocked(imagesToPdf).mockReset();
    const bad = new File([new Uint8Array([1, 2, 3])], 'bad.gif', { type: 'image/gif' });
    const error = await buildImagesPdf([files[0], bad, files[2]], () => {}, new AbortController().signal, vi.fn()).catch((err) => err);
    expect(error.name).toMatch(/^ImagesToPdfAddPicture/);
    expect(diagnosisOf(error)?.facts).toMatchObject({ picture_index: 1, pictures: 3, kind: 'unknown', bytes: 'under_1mb' });
  });
});

describe('imagesFacts', () => {
  it('sums the pictures and counts them', () => {
    expect(imagesFacts([{ file: { size: 3 } }, { file: { size: 4 } }])).toEqual({ bytes: 7, files: 2 });
  });
});

describe('stillListed', () => {
  const picture = (name: string) => new File(['x'], name, { type: 'image/png' });

  it('drops a left-out picture that is no longer in the list, even when one of the same name is', () => {
    const [cut, removed, good] = [picture('cut.png'), picture('image.png'), picture('image.png')];
    expect(stillListed([cut, removed], [{ file: cut }, { file: good }])).toEqual(['cut.png']);
  });
});
