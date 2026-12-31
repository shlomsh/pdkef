import { useId } from 'preact/hooks';
import logo from '../assets/logo/logo.svg?raw';
import styles from './OpeningLogo.module.css';

// Decorative here, so no role or name; comments and line breaks would end up in the message's text.
const art = logo
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/>\s+</g, '><')
  .replace(/ (role|aria-label)="[^"]*"/g, '')
  .trim();

/** The logo's markup. Two can be on the page at once (a strip and a dialog over it), so each gets its own clip ids. */
export const logoArt = (uid: string): string => art.replace(/(id="|url\(#)(coin|bird)/g, `$1$2-${uid}`);

/** The logo whose crest opens once, when a file has been saved. */
export default function OpeningLogo({ size = 44 }: { size?: number }) {
  const html = logoArt(useId());
  return (
    <span
      class={styles.root}
      style={{ '--logo-size': `${size}px` }}
      aria-hidden="true"
      data-opening-logo
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
