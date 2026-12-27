import type { AgeBand, MarkBand, OpensBand, StayBand } from '#lib/telemetry/usageEventSchema.ts';

/** A closed band for how many marks are on a file (PDK-280). Pure. */
export function markBand(count: number): MarkBand {
  if (count < 1) return '0';
  if (count === 1) return '1';
  if (count <= 5) return '2_5';
  return count <= 20 ? '6_20' : 'over_20';
}

/** A closed band for how long a file was in front of the person (PDK-280). Pure. */
export function stayBand(ms: number): StayBand {
  if (ms <= 10_000) return 'le10s';
  if (ms <= 30_000) return 'le30s';
  if (ms <= 120_000) return 'le2m';
  return ms <= 600_000 ? 'le10m' : 'gt10m';
}

/** A closed band for how many page loads opened a document (PDK-281). Pure. */
export function opensBand(opens: number): OpensBand {
  if (opens <= 1) return '1';
  if (opens === 2) return '2';
  return opens <= 5 ? '3_5' : 'over_5';
}

const HOUR_MS = 3_600_000;

/** A closed band for how long ago a document was first opened (PDK-281). Pure. */
export function ageBand(ms: number): AgeBand {
  if (ms <= HOUR_MS / 2) return 'le30m';
  if (ms <= 24 * HOUR_MS) return 'le1d';
  return ms <= 7 * 24 * HOUR_MS ? 'le7d' : 'gt7d';
}
