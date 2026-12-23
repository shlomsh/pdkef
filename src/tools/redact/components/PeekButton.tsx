import type { ButtonHTMLAttributes } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import styles from '../PdfRedactTool.module.css';

/** iOS starts a text selection from a long press on the label; `selectstart`
 * is not in Preact's JSX types, so it is bound by ref. Same function every
 * render, so addEventListener never stacks a duplicate. */
const stopSelect = (e: Event) => e.preventDefault();
const blockSelection = (el: HTMLButtonElement | null) => el?.addEventListener('selectstart', stopSelect);

/** RED-31: hold to see what is under every box; release covers it again. In the toolbar, and in the note under a box (PDK-227). */
export default function PeekButton({ active, onChange, className, children, ...rest }: Omit<ButtonHTMLAttributes, 'onChange'> & {
  active: boolean;
  onChange: (on: boolean) => void;
  className: string;
}) {
  // The note's button can go while it is held (Escape), and then no release ever reaches it.
  const held = useRef(false);
  const peek = (on: boolean) => { held.current = on; onChange(on); };
  useEffect(() => () => { if (held.current) onChange(false); }, []);
  return (
    <button
      type="button"
      {...rest}
      className={`${className} ${styles['peek-button']}`}
      onPointerDown={(e) => { e.preventDefault(); peek(true); }}
      onPointerUp={() => peek(false)}
      onPointerCancel={() => peek(false)}
      onPointerLeave={() => peek(false)}
      onContextMenu={(e) => e.preventDefault()}
      onTouchStart={(e) => e.preventDefault()}
      ref={blockSelection}
      aria-pressed={active}
    >
      {children}
    </button>
  );
}
