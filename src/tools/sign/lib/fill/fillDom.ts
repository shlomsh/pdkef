/**
 * Fill mode's only DOM adapter (SNG-15): finding and focusing fill inputs. Reading
 * order is DOM order by construction (each page's fill layer renders in `fillOrder`),
 * so "next" is simply the next fill input in the document.
 */
import { FILL_INPUT_ATTR, FILL_KEY_ATTR, TICK_BOX_ATTR } from './fillTypes.ts';
import type { PercentBox } from '../combPlacement.ts';

const SELECTOR = `[${FILL_INPUT_ATTR}]`;
/** Everything Tab stops at while filling: the fill inputs and the tick boxes between them. */
const STOPS = `${SELECTOR}, [${TICK_BOX_ATTR}]`;

/**
 * A focus-move target carrying this attribute keeps the fill session open, same as moving into
 * a fill input itself (useFillFocus.ts). Used by chrome that focuses itself outside the normal
 * bar-button case, e.g. a phone font bottom sheet or a `<dialog>`.
 */
export const FILL_KEEP_SESSION_ATTR = 'data-fill-keep-session';

/** What belongs to the element being edited, or acts on it: its box and bar, menus, dialogs, comments, the main toolbar and its tip line. */
const EDITING_CHROME = `[data-editor-element], [data-editor-popover], [data-comment-rail], [data-comment-sheet], [role="toolbar"], [data-tool-status], dialog, [${FILL_KEEP_SESSION_ATTR}]`;

/** Focus reaching `node` leaves the field being typed in, so its options bar closes: Download, or the page below. */
export function endsFillSession(node: Element | null): boolean {
  return node !== null && node.closest(EDITING_CHROME) === null;
}

/**
 * Fill mode: a press on an element's own bar must not blur its fill input, since focus is the
 * edit session (useFillFocus). Text-entry controls inside the bar (font search, colour input)
 * still take focus.
 */
export function keepFillFocus(event: MouseEvent): void {
  if (!(event.target as Element | null)?.closest('input, select, textarea')) event.preventDefault();
}

/** Every fill input in document order. */
export function fillInputs(root: ParentNode = document): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(SELECTOR));
}

/** The fill key of the fill input containing `node`, or null. */
export function fillKeyOf(node: Element | null): string | null {
  return node?.closest(SELECTOR)?.getAttribute(FILL_KEY_ATTR) ?? null;
}

/** The `boxKey` of the tick box stop that is `node`, or null. */
export function tickBoxKeyOf(node: Element | null): string | null {
  return node?.closest(`[${TICK_BOX_ATTR}]`)?.getAttribute(TICK_BOX_ATTR) ?? null;
}

/**
 * `node` has the keyboard and must keep it: a fill input, a tick box, or a button of an element's options
 * bar, which only a key can focus (keepFillFocus), so A+ can be pressed twice. So does anything past the
 * editor (Download), where a fast Tab from the last field can already be.
 */
export function keepsKeyboard(node: Element | null): boolean {
  if (!node || node === document.body) return false;
  return node.matches(`${STOPS}, [data-editor-actions] button`) || endsFillSession(node);
}

/** Every Tab stop in document order, and where the one holding `key` is among them. */
function stopsAround(key: string, root: ParentNode): { stops: HTMLElement[]; index: number } {
  const stops = Array.from(root.querySelectorAll<HTMLElement>(STOPS));
  return { stops, index: stops.findIndex((el) => (el.getAttribute(FILL_KEY_ATTR) ?? el.getAttribute(TICK_BOX_ATTR)) === key) };
}

/** Focus the fill input with this key. Returns false when it is not in the document. */
export function focusFillInput(key: string, root: ParentNode = document): boolean {
  const target = fillInputs(root).find((el) => el.getAttribute(FILL_KEY_ATTR) === key);
  if (!target) return false;
  target.focus({ preventScroll: true });
  return true;
}

/** Empty the fill input with this key, as if the person had: it hears its own `input` event. */
export function clearFillInput(key: string, root: ParentNode = document): void {
  const target = fillInputs(root).find((el) => el.getAttribute(FILL_KEY_ATTR) === key);
  if (!(target instanceof HTMLInputElement)) return;
  target.value = '';
  target.dispatchEvent(new Event('input', { bubbles: true }));
}

/**
 * Move to the fill input after the stop holding `fromKey`, past any tick box; on the last one, end typing.
 * Called from a key event, so iOS keeps its keyboard up across the move. The next field may be
 * off screen, so the platform is left to scroll it into view.
 */
export function focusNextFillInput(fromKey: string, root: ParentNode = document): void {
  const { stops, index } = stopsAround(fromKey, root);
  const next = index >= 0 ? stops.slice(index + 1).find((el) => el.getAttribute(FILL_KEY_ATTR) !== null) : undefined;
  if (next) next.focus();
  else (stops[index] ?? (document.activeElement as HTMLElement | null))?.blur();
}

/**
 * Move to the stop before the one holding `fromKey`, a tick box included. A filled text needs this for
 * Shift+Tab: its options bar comes before its input in the DOM, so the browser would walk every button.
 */
export function focusPreviousStop(fromKey: string, root: ParentNode = document): boolean {
  const { stops, index } = stopsAround(fromKey, root);
  if (index <= 0) return false;
  stops[index - 1].focus();
  return true;
}

/**
 * Scroll a stop the keyboard just reached clear of the sticky toolbar, by its own `scroll-margin`
 * (fill.module.css). The browser scrolls to a text field's caret and ignores that margin, so going back
 * up the form it left the field behind the toolbar. Touch keeps the platform's own scroll (SNG-17).
 */
export function revealStop(stop: Element): void {
  if (window.matchMedia?.('(pointer: fine)').matches) stop.scrollIntoView({ block: 'nearest' });
}

/** Into the options bar of the element `node` is in. */
export function focusElementBar(node: Element): void {
  node.closest('[data-editor-element]')?.querySelector<HTMLElement>('[data-editor-actions] button')?.focus();
}

/** A detected tick box's reach key, stable across renders like a slot's. */
export function boxKey(region: PercentBox & { pageIndex: number }): string {
  return `box:${region.pageIndex}:${region.left.toFixed(2)}:${region.top.toFixed(2)}`;
}
