/**
 * Bands for the numbers an error report may carry about a file: a report says how big a file was and how many
 * pages it had only in coarse bands, never the exact byte length or page count (owner decision 2026-12-16).
 */
import type { OpenSize } from './errorReportSchema.ts';

const MiB = 1024 * 1024;

/** A closed band for a size in bytes. Pure. */
export function sizeBand(byteLength: number): OpenSize {
  if (byteLength < MiB) return 'under_1mb';
  if (byteLength < 10 * MiB) return 'under_10mb';
  if (byteLength < 25 * MiB) return 'under_25mb';
  if (byteLength < 50 * MiB) return 'under_50mb';
  if (byteLength < 100 * MiB) return 'under_100mb';
  if (byteLength < 250 * MiB) return 'under_250mb';
  return byteLength < 1024 * MiB ? 'under_1gb' : 'over_1gb';
}

/** @testSeam A closed band for a page count. Pure. */
export function pageBand(count: number): '0' | '1' | '2_10' | '11_50' | '51_200' | 'over_200' {
  if (count < 1) return '0';
  if (count === 1) return '1';
  if (count <= 10) return '2_10';
  if (count <= 50) return '11_50';
  if (count <= 200) return '51_200';
  return 'over_200';
}

/** A fact's value as a report may carry it: sizes and page counts banded by their key, anything else unchanged. Pure. */
export function bandFact(key: string, value: number): number | string {
  if (key === 'bytes' || key.endsWith('_bytes')) return sizeBand(value);
  if (key === 'pages' || key.endsWith('_pages')) return pageBand(value);
  return value;
}
