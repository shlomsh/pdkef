import { useRedactMessages } from '../../state/redactMessagesContext.tsx';
import styles from './Details.module.css';

/**
 * RED-59: one muted line under the last page saying what the file says about itself.
 * RED-64: while the details are still being read it holds the line's height, so what sits
 * below (the finish row) does not move when the summary arrives.
 */
export function DetailsFooter({ summary, onReview, reading = false, unavailable = false }: { summary: string[]; onReview: () => void; reading?: boolean; /** pdf-lib cannot read this file: one line instead of a summary. */ unavailable?: boolean }) {
  const t = useRedactMessages();
  if (unavailable) return <p data-details-unavailable class={styles.footer}>{t.picturesOnlyUnavailable}</p>;
  if (summary.length === 0) return reading ? <p data-details-reading aria-hidden="true" class={`${styles.footer} ${styles.reading}`} /> : null;
  return (
    <p data-details-footer class={styles.footer}>
      <span class={styles.summary}>
        {summary.map((piece, i) => (
          <>
            {i > 0 && ' · '}
            <bdi>{piece}</bdi>
          </>
        ))}
      </span>
      <button type="button" class={styles.review} onClick={onReview}>{t.details.review}</button>
    </p>
  );
}
