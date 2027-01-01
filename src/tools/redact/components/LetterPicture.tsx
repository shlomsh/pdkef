import { useRef } from 'preact/hooks';
import { WifiOff } from 'lucide-preact';
import { useReplay } from '#shell/verb/useReplay.ts';
import styles from './LetterPicture.module.css';

/**
 * The empty sheet's picture on the page that offers the practice letter: a simple drawing of it, whose photo blurs
 * and whose private lines go black, one after the other. Nothing on it is pressed; the buttons are under it.
 * With a `deviceLogo`, a computer (a phone on a phone) stands round it in the `device` first screen, and only there (deviceFirstScreen.css).
 */
export default function LetterPicture({ picture, alt, deviceLogo }: { picture: string; alt: string; deviceLogo?: { src: string; name: string } }) {
  const stage = useRef<HTMLDivElement>(null);
  useReplay(stage);
  const paper = (
    <div class={styles.paper} data-letter-paper>
      <img src={picture} alt={alt} width="220" height="286" />
      <i class={`${styles.mark} ${styles.photo}`}><img src={picture} alt="" width="220" height="286" /></i>
      <i class={`${styles.mark} ${styles.first}`} />
      <i class={`${styles.mark} ${styles.second}`} />
      <i class={`${styles.mark} ${styles.third}`} />
    </div>
  );
  return (
    <div class={styles.stage} ref={stage} data-letter-picture>
      {deviceLogo ? (
        <div class={styles.frame} data-device>
          <div class={styles.frame} data-device-screen>
            <div class={styles.unseen} data-device-bar aria-hidden="true">
              <img src={deviceLogo.src} alt="" width="40" height="40" />{deviceLogo.name}<WifiOff />
            </div>
            {paper}
          </div>
          <i class={styles.unseen} data-device-base />
        </div>
      ) : paper}
    </div>
  );
}
