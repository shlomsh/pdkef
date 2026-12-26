import { useRef } from 'preact/hooks';
import { useReplay } from '#shell/verb/useReplay.ts';
import styles from './LetterPicture.module.css';

/**
 * The empty sheet's picture on the page that offers the practice letter: a simple drawing of it, whose photo blurs
 * and whose private lines go black, one after the other. Nothing on it is pressed; the buttons are under it.
 */
export default function LetterPicture({ picture, alt }: { picture: string; alt: string }) {
  const stage = useRef<HTMLDivElement>(null);
  useReplay(stage);
  return (
    <div class={styles.stage} ref={stage} data-letter-picture>
      <div class={styles.paper}>
        <img src={picture} alt={alt} width="220" height="286" />
        <i class={`${styles.mark} ${styles.photo}`}><img src={picture} alt="" width="220" height="286" /></i>
        <i class={`${styles.mark} ${styles.first}`} />
        <i class={`${styles.mark} ${styles.second}`} />
        <i class={`${styles.mark} ${styles.third}`} />
      </div>
    </div>
  );
}
