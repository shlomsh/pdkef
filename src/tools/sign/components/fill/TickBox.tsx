import type { FieldRegion } from '../../lib/combPlacement.ts';
import styles from './fill.module.css';

/**
 * A printed tick box as a keyboard stop (PDK-122): Tab reaches it in reading order and Space ticks or
 * clears it. It draws nothing but its focus line and takes no pointer, so a click or a tap on the box is
 * still the page's own (fillTap.ts). Space, and a screen reader's own press, become a click on this
 * element, which the page overlay turns into the same toggle a tap makes.
 *
 * Not a real `<input type="checkbox">`: the tick is an element in the document, so there is no state of
 * its own to keep in step, and Safari's Tab passes over native checkboxes and buttons by default.
 */
export default function TickBox({ boxKey, region, ticked, label, onEnter }: {
  boxKey: string;
  region: FieldRegion;
  ticked: boolean;
  label: string;
  /** Enter: on to the next field to type in, as from any other stop. */
  onEnter: () => void;
}) {
  const handleKeyDown = (event: KeyboardEvent & { currentTarget: HTMLElement }) => {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault(); // Space would scroll the page
    if (event.repeat) return;
    if (event.key === ' ') event.currentTarget.click();
    else onEnter();
  };
  return (
    <span
      role="checkbox"
      tabIndex={0}
      aria-checked={ticked}
      aria-label={label}
      data-tick-box={boxKey}
      className={styles['tick-box']}
      onKeyDown={handleKeyDown}
      style={{ left: `${region.left}%`, top: `${region.top}%`, width: `${region.width}%`, height: `${region.height}%` }}
    />
  );
}
