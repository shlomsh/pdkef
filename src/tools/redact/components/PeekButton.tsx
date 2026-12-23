import type { ButtonHTMLAttributes } from 'preact';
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
  return (
    <button
      type="button"
      {...rest}
      className={`${className} ${styles['peek-button']}`}
      onPointerDown={(e) => { e.preventDefault(); onChange(true); }}
      onPointerUp={() => onChange(false)}
      onPointerCancel={() => onChange(false)}
      onPointerLeave={() => onChange(false)}
      onContextMenu={(e) => e.preventDefault()}
      onTouchStart={(e) => e.preventDefault()}
      ref={blockSelection}
      aria-pressed={active}
    >
      {children}
    </button>
  );
}
