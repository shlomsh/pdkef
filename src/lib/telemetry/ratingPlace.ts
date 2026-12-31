/** Where a note would say it came from, as `api/place.ts` answers: "Nakuru, Kenya", and the country's code for its flag. */
export interface RatingPlace {
  readonly country: string;
  readonly place: string;
}

/** Asks our own server which place this request comes from; null when it cannot say. Sends nothing. Never throws. */
export async function readRatingPlace(signal?: AbortSignal): Promise<RatingPlace | null> {
  try {
    const res = await fetch('/api/place', { signal });
    if (!res.ok) return null;
    const { country, place } = (await res.json()) as { country?: unknown; place?: unknown };
    if (typeof country !== 'string' || !/^[A-Z]{2}$/.test(country) || typeof place !== 'string' || place === '') return null;
    return { country, place };
  } catch {
    // expected: offline, closed meanwhile, or a preview with no functions: the note then shows no place
    return null;
  }
}
