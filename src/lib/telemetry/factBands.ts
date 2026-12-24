/**
 * Bands for the numbers an error report may carry about a file: a report says how big a file was and how many
 * pages it had only in coarse bands, never the exact byte length or page count (owner decision 2026-12-16).
 */
import type { OpenSize } from './errorReportSchema.ts';
import type { MemoryBand, PageBand } from './usageEventSchema';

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
export function pageBand(count: number): PageBand {
  if (count < 1) return '0';
  if (count === 1) return '1';
  if (count <= 10) return '2_10';
  if (count <= 50) return '11_50';
  if (count <= 200) return '51_200';
  return 'over_200';
}

/** A closed band for the device memory in GB, as the browser rounds it. Pure. */
export function memoryBand(gb: number): MemoryBand {
  if (gb <= 2) return 'up_to_2gb';
  if (gb <= 4) return 'up_to_4gb';
  if (gb <= 8) return 'up_to_8gb';
  return gb <= 16 ? 'up_to_16gb' : 'over_16gb';
}

type StageBand = 'le250ms' | 'le1s' | 'le2.5s' | 'le4s' | 'le10s' | 'gt10s';
type CoreBand = 'up_to_2' | 'up_to_4' | 'up_to_8' | 'over_8';

/** A closed band for one step of a save, in milliseconds; upper bounds included. Pure. */
export function stageBand(ms: number): StageBand {
  if (ms <= 250) return 'le250ms';
  if (ms <= 1000) return 'le1s';
  if (ms <= 2500) return 'le2.5s';
  if (ms <= 4000) return 'le4s';
  return ms <= 10_000 ? 'le10s' : 'gt10s';
}

/** A closed band for the processor cores the browser reports. Pure. */
export function coresBand(cores: number): CoreBand {
  if (cores <= 2) return 'up_to_2';
  if (cores <= 4) return 'up_to_4';
  return cores <= 8 ? 'up_to_8' : 'over_8';
}

/** A fact's value as a report may carry it: sizes, page counts, page places (page 347 says a file has that many) and file counts (PDK-168, in the page bands) banded by their key, anything else unchanged. Pure. */
export function bandFact(key: string, value: number): number | string {
  if (key === 'bytes' || key.endsWith('_bytes')) return sizeBand(value);
  if (/(?:^|_)pages?(?:_index)?$/.test(key) || key === 'files' || key.endsWith('_files')) return pageBand(value);
  return value;
}
