import type { MarkBand, StayBand } from '#lib/telemetry/usageEventSchema.ts';

/** A closed band for how many marks are on a file (PDK-280). Pure. */
export function markBand(count: number): MarkBand {
  if (count < 1) return '0';
  if (count === 1) return '1';
  if (count <= 5) return '2_5';
  return count <= 20 ? '6_20' : 'over_20';
}

export const STAY_BANDS: readonly StayBand[] = ['le10s', 'le30s', 'le2m', 'le10m', 'gt10m'];

/** A closed band for how long a file was in front of the person (PDK-280). Pure. */
export function stayBand(ms: number): StayBand {
  if (ms <= 10_000) return 'le10s';
  if (ms <= 30_000) return 'le30s';
  if (ms <= 120_000) return 'le2m';
  return ms <= 600_000 ? 'le10m' : 'gt10m';
}
