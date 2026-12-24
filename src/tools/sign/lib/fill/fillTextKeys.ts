import { focusElementBar } from './fillDom.ts';
import type { TextFillProps } from './fillTypes.ts';

/**
 * The keys a filled text's own input takes over (docs/sign-fill-mode.md, "Keys"). Enter goes to the next
 * field. The other two are ours because the element's options bar sits before its input in the DOM: the
 * browser's Shift+Tab would walk the bar's buttons, so it goes to the stop before instead, and Alt+F10,
 * the usual key for an editor's toolbar, is the way into the bar.
 */
export function handleFillTextKey(fill: TextFillProps, event: KeyboardEvent & { currentTarget: Element }): void {
  if (event.isComposing) return;
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    fill.onEnter();
  } else if (event.key === 'Tab' && event.shiftKey) {
    if (fill.onBack()) event.preventDefault();
  } else if (event.key === 'F10' && event.altKey) {
    event.preventDefault();
    focusElementBar(event.currentTarget);
  }
}
