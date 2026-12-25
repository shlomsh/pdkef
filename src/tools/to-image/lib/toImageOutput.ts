import { includedPageNumbers, rotationsOf, type PlanEntry } from '#lib/pages/pagePlan.ts';
import { pageNumbersToRangeString } from '#lib/pages/pageSelector.js';
import type { Built } from '#lib/output/usePreparedOutput.ts';
import { zipParts } from '#lib/output/zipParts.ts';
import { type ToImageMessages } from '../messages';
import { formatMessage } from '#lib/text/formatMessage.ts';
import { convertPdfToImages, stackedRenderScale } from './toImage.js';

export type ImageFormat = 'image/png' | 'image/jpeg';
export type ImageLayout = 'separate' | 'concatenated';

/** Above this many included pages the images are not made in the background: rendering them all is
 * heavy, so it waits for the person heading for Download (hover, focus, tap). */
export const AUTO_BUILD_PAGE_LIMIT = 30;

export const autoBuilds = (includedCount: number) => includedCount <= AUTO_BUILD_PAGE_LIMIT;

/** How many images the included pages come out as. */
export const imagesMade = (includedCount: number, layout: ImageLayout) => (
  layout === 'concatenated' ? Math.min(includedCount, 1) : includedCount
);

/** pdf.js draws a page at 72 pixels an inch at scale 1. */
const DPI_AT_SCALE_1 = 72;

/** What the tall image comes out at, and whether one image per page would keep the quality asked. */
export interface LoweredTallImage { dpi: number; separateKeeps: boolean }

/**
 * The DPI one tall image of the included pages comes out at when they are too tall for the quality asked, or
 * null when it keeps that quality. `sizes` are the pages' own, in page order; a sideways turn swaps them.
 */
export function loweredTallImageDpi(plan: PlanEntry[], sizes: { width: number; height: number }[], scale: number): LoweredTallImage | null {
  const stack = plan.filter((entry) => !entry.skipped && sizes[entry.pageIndex]).map((entry) => {
    const { width, height } = sizes[entry.pageIndex];
    return entry.rotation % 180 === 0 ? { width, height } : { width: height, height: width };
  });
  if (stack.length < 2) return null;
  const dpi = Math.round(stackedRenderScale(stack, scale) * DPI_AT_SCALE_1);
  if (dpi >= Math.round(scale * DPI_AT_SCALE_1)) return null;
  return { dpi, separateKeeps: stack.every((page) => stackedRenderScale([page], scale) === scale) };
}

/** The format as people write it. */
export const formatName = (format: ImageFormat) => (format === 'image/jpeg' ? 'JPG' : 'PNG');

/** The Download element's label and its Saved twin for this many images. */
export function imageLabels(
  count: number,
  format: string,
  t: Pick<ToImageMessages, 'downloadOne' | 'downloadMany' | 'imagesMany' | 'savedLabel' | 'savedMany'>,
) {
  return count <= 1
    ? { downloadLabel: formatMessage(t.downloadOne, { format }), savedLabel: t.savedLabel }
    : {
      downloadLabel: formatMessage(t.downloadMany, { count, format }),
      savedLabel: formatMessage(t.savedMany, { files: formatMessage(t.imagesMany, { count, format }) }),
    };
}

/** What the prepared output holds for a plan: one image (a lone page, or the tall one), or a zip of one per page. */
export async function buildImages(
  file: File,
  plan: PlanEntry[],
  options: { format: ImageFormat; scale: number; layout: ImageLayout },
  onProgress?: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<Built> {
  const pageNumbers = includedPageNumbers(plan);
  const images: { blob: Blob; filename: string; pageNumber: number }[] = await convertPdfToImages(file, {
    ...options,
    pages: pageNumbersToRangeString(pageNumbers),
    rotations: rotationsOf(plan),
    onProgress,
    signal,
  });
  if (images.length === 1) return { blob: images[0].blob, pageCount: pageNumbers.length };
  return { blob: await zipParts(images, signal), parts: images, pageCount: pageNumbers.length };
}
