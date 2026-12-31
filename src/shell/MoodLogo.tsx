import { useId } from 'preact/hooks';
import type { Stars } from '#lib/telemetry/ratingSchema.ts';
import { logoArt } from './OpeningLogo.tsx';
import styles from './MoodLogo.module.css';

const SPARK = 'M0-9 2.6-2.9 9-2.4 4.2 1.9 5.6 8.2 0 4.9-5.6 8.2-4.2 1.9-9-2.4-2.6-2.9Z';
const spark = (at: string, scale: number) => `<g transform="translate(${at}) scale(${scale})"><path data-spark d="${SPARK}"/></g>`;
// Drawn over the logo's own eye: a lid that lowers, a smiling eye, and three stars around the coin. The colours are the logo's.
const FACE = '<path data-lid fill="#e8935a" d="M2-12H15V-5.6L2-3.8Z"/><path data-joy fill="none" stroke="#14201f" stroke-width="3" stroke-linecap="round" d="M3.6-3Q8.5-10 13.4-3"/>';
const SPARKS = spark('62 -62', 1.3) + spark('82 -30', 0.85) + spark('66 56', 1);

/** The hoopoe from the logo answering a rating: its crest folds and its head drops at one star, and at five it smiles. */
export default function MoodLogo({ stars }: { stars: Stars | null }) {
  // Everything but the coin tilts together.
  const art = logoArt(useId())
    .replace(/<circle r="66" [^>]*>/, '$&<g data-head>')
    .replace('</svg>', `${FACE}</g>${SPARKS}</svg>`);
  return <span class={styles.root} data-stars={stars ?? undefined} aria-hidden="true" dangerouslySetInnerHTML={{ __html: art }} />;
}
