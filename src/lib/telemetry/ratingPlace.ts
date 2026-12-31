/** Where a note would say it came from: the region's English name and the country code, as `api/place.ts` answers. */
export interface RatingPlace {
  readonly country: string;
  readonly region?: string;
}

const isText = (v: unknown): v is string => typeof v === 'string' && v !== '' && v.length <= 60;

/** Asks our own server which place this request comes from; null when it cannot say. Sends nothing. Never throws. */
export async function readRatingPlace(signal?: AbortSignal): Promise<RatingPlace | null> {
  try {
    const res = await fetch('/api/place', { signal });
    if (!res.ok) return null;
    const { country, region } = (await res.json()) as { country?: unknown; region?: unknown };
    if (!isText(country) || !/^[A-Z]{2}$/.test(country)) return null;
    return { country, ...(isText(region) ? { region } : {}) };
  } catch {
    // expected: offline, closed meanwhile, or a preview with no functions: the note then shows no place
    return null;
  }
}
