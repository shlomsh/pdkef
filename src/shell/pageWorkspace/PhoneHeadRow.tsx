import type { ComponentChildren } from 'preact';
import { useMediaQuery } from '#lib/hooks/useMediaQuery.ts';
import styles from './PageWorkspace.module.css';

/** Below 1024px, where a one-screen tool's name leaves the stage for PhoneHeadRow. */
export const useStacked = () => useMediaQuery('(max-width: 1023px)');

/**
 * Merge's first phone row (docs/merge-phone-header.md) for the tools without a
 * PageWorkspace: the output name, then the quiet Download at its end, pinned
 * under the app bar. Hidden from 1024px.
 */
export default function PhoneHeadRow({ heading, children }: { heading: ComponentChildren; children?: ComponentChildren }) {
  return (
    <div class={styles['head-row']} data-sticky-top>
      <div class={styles['heading-row']}>{heading}</div>
      <div class={styles['phone-download']}>{children}</div>
    </div>
  );
}
