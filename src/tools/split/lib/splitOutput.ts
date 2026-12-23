import type { PlanEntry } from '#lib/pages/pagePlan.ts';
import { includedPageNumbers, rotationsOf } from '#lib/pages/pagePlan.ts';
import type { Built } from '#lib/output/usePreparedOutput.ts';
import { zipParts } from '#lib/output/zipParts.ts';
import { outputBaseName, outputFileName, splitPdf } from './split.js';

export type SplitMode = 'combined' | 'separate';

/** What Download saves in One PDF per page: the zip, or the PDF itself when one page is kept. */
export function separateFileName(sourceName: string, plan: PlanEntry[]): string {
  const pages = includedPageNumbers(plan);
  return pages.length === 1 ? outputFileName(sourceName, 'separate', pages[0]) : `${outputBaseName(sourceName)}.zip`;
}

/** What the prepared output holds for a plan: one PDF (combined, or a lone page), or a zip of one per page (separate). */
export async function buildSplit(
  file: File,
  plan: PlanEntry[],
  mode: SplitMode,
  onProgress?: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<Built> {
  const pageNumbers = includedPageNumbers(plan);
  const outputs = await splitPdf(file, { pageNumbers, mode, rotations: rotationsOf(plan), onProgress, signal });
  if (outputs.length === 1) return { blob: outputs[0].blob, pageCount: pageNumbers.length };
  return { blob: await zipParts(outputs, signal), parts: outputs, pageCount: pageNumbers.length };
}
