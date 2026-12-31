// Vercel Function: the place a note would carry, for the review window (src/shell/ReviewWindow.tsx), so a person sees it
// before they send any words: "Nakuru, Kenya" and the country's code for its flag, from the country and region Vercel reports for
// this request, the same two that api/report.ts keeps with a comment. Reads only headers: nothing is stored or logged, there is no body, and it knows
// nothing of a file. The third request-time component, apart from api/report.ts on purpose: if the table of
// region names ever failed to load, only the place would be missing, never a rating.
import { ratingGeo } from '../src/site-lib/ratingStore.js';
import { regionName } from '../src/site-lib/regionName.js';

export function GET(request: Request): Response {
  const { country, region } = ratingGeo(request.headers);
  const headers = { 'Cache-Control': 'private, no-store' };
  if (!country) return Response.json({}, { headers });
  // English in every language, as the notes on the site are (PinnedNotes.tsx).
  const place = [region && regionName(country, region), new Intl.DisplayNames(['en'], { type: 'region' }).of(country)].filter(Boolean).join(', ');
  return Response.json({ country, place }, { headers });
}
