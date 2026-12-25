import type { ButtonHTMLAttributes } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { HOLD_DELAY_MS } from '../hooks/usePressAndHold.ts';
import styles from '../PdfRedactTool.module.css';

/** iOS starts a text selection from a long press on the label; `selectstart`
 * is not in Preact's JSX types, so it is bound by ref. Same function every
 * render, so addEventListener never stacks a duplicate. */
const stopSelect = (e: Event) => e.preventDefault();
const blockSelection = (el: HTMLButtonElement | null) => el?.addEventListener('selectstart', stopSelect);

/**
 * RED-31: the page as it was, under every box. A short press switches it on until the next one, a quick before and after
 * (PDK-188); a longer press shows it only while held. In the toolbar, and in the note under a box (PDK-227).
 */
export default function PeekButton({ active, onChange, className, children, ...rest }: Omit<ButtonHTMLAttributes, 'onChange'> & {
  active: boolean;
  onChange: (on: boolean) => void;
  className: string;
}) {
  // The note's button can go while it shows the page as it was (Escape), and then no release ever reaches it.
  const showing = useRef(false);
  const press = useRef<{ at: number; wasOn: boolean } | null>(null);
  const peek = (on: boolean) => { showing.current = on; onChange(on); };
  const release = (short: boolean) => {
    if (!press.current) return;
    const { wasOn } = press.current;
    press.current = null;
    if (wasOn || !short) peek(false);
  };
  useEffect(() => () => { if (showing.current) onChange(false); }, []);
  return (
    <button
      type="button"
      {...rest}
      className={`${className} ${styles['peek-button']}`}
      data-peek-button
      onPointerDown={(e) => { e.preventDefault(); press.current = { at: Date.now(), wasOn: active }; peek(true); }}
      onPointerUp={() => release(Date.now() - (press.current?.at ?? 0) < HOLD_DELAY_MS)}
      onPointerCancel={() => release(false)}
      onPointerLeave={() => release(false)}
      onKeyDown={(e) => { if (e.key === 'Enter' && !e.repeat) { e.preventDefault(); peek(!active); } }}
      onContextMenu={(e) => e.preventDefault()}
      onTouchStart={(e) => e.preventDefault()}
      ref={blockSelection}
      aria-pressed={active}
    >
      {children}
    </button>
  );
}
