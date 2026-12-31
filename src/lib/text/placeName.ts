/** The country's name in English, or its code where this browser cannot name it. */
function countryName(code: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) ?? code;
  } catch {
    // expected: a code or locale this browser cannot name reads as the code
    return code;
  }
}

/**
 * "Nakuru, Kenya": the place on a rating note. English in every language: the region is a place name in Latin script and an
 * approved note's hand-written place is English, so a localized country made the notes read in two formats.
 */
export function placeName({ region, country }: { region?: string; country?: string }): string {
  return [region, country ? countryName(country) : ''].filter(Boolean).join(', ');
}
