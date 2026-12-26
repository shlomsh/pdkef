import type { ComponentChildren } from 'preact';
import { useRef } from 'preact/hooks';
import styles from './paper.module.css';
import { useReplay } from './useReplay';

interface VerbStageProps {
  children?: ComponentChildren;
  class?: string;
}

/**
 * The shared stage for a tool's hero verb. Decorative only: hidden from assistive tech.
 * All geometry inside is in base pixels times --u (see paper.module.css), so the verb
 * scales with the box at any width.
 */
export default function VerbStage({ children, class: className }: VerbStageProps) {
  const cls = className ? `${styles.box} ${className}` : styles.box;
  const ref = useRef<HTMLDivElement>(null);
  useReplay(ref);

  return (
    <div class={cls} aria-hidden="true" ref={ref}>
      {children}
      <span class={styles.floor} />
    </div>
  );
}
