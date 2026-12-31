import { STARS, type Stars } from '#lib/telemetry/ratingSchema.ts';

/** One star, 24-unit viewBox: every star of the rating question and its notes. */
export const STAR_PATH = 'M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-3-5.4 3 1.1-6L3.2 9.6l6.1-.8z';

/** Five full stars in a row, as a note on the site shows them. */
export function FiveStars({ label, className }: { label: string; className: string }) {
  return (
    <svg class={className} viewBox="0 0 120 24" role="img" aria-label={label}>
      {STARS.map((n: Stars) => <path key={n} d={STAR_PATH} transform={`translate(${(n - 1) * 24} 0)`} />)}
    </svg>
  );
}
