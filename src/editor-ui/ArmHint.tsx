import { cloneElement } from 'preact';
import { useState, useEffect } from 'preact/hooks';
import { createPortal } from 'preact/compat';
import {
  useFloating,
  useInteractions,
  useHover,
  useFocus,
  useDismiss,
  useRole,
  offset,
  flip,
  shift,
  size,
  autoUpdate
} from '@floating-ui/react';
import styles from './SignToolbar.module.css';
import { formatMessage } from '#lib/text/formatMessage.ts';

/**
 * How long a pointer must rest on a tool button before its tooltip appears.
 * Roughly a native `title`'s own delay, deliberately: this replaces one, and a
 * mouse crossing the toolbar to reach a different button brushes several of
 * these on the way, so anything much shorter fires bubbles at someone who was
 * only passing through. Closing is not delayed - once the pointer has actually
 * left, a lingering bubble is just in the way.
 *
 * Keyboard focus skips it: it is never accidental the way a passing cursor is.
 */
export const HOVER_OPEN_DELAY_MS = 1000;

const DEFAULT_HINT_TEMPLATE = 'Double-click to keep {label} on';
const DEFAULT_TOUCH_HINT_TEMPLATE = 'Double-tap to keep {label} on';

const GAP = 8;
const HINT_MAX_WIDTH = 220;

/** Touch: how far under the button the toolbar card ends. */
const toCardBottom = (button: Element) => (
  Math.max(0, (button.closest('[data-tool-shell]')?.getBoundingClientRect().bottom ?? 0) - button.getBoundingClientRect().bottom)
);

/** Touch: a row that hangs under the card for the armed tool (Redact's Box / Brush) keeps its side; the bubble goes beside it. */
const besideHungRow = (button: Element) => {
  const row = button.closest('[data-tool-shell]')?.querySelector('[data-shell-hung]')?.getBoundingClientRect();
  const side = { top: GAP, bottom: GAP, left: GAP, right: GAP };
  if (!row) return side;
  const after = window.innerWidth - row.right;
  return after >= row.left ? { ...side, left: row.right + GAP } : { ...side, right: window.innerWidth - row.left + GAP };
};

/**
 * The one hover tooltip an armable tool button gets - the button's name first,
 * then what it does, then the double-click shortcut to keep it on - replacing
 * the button's native `title` entirely rather than living alongside it. The
 * name leads because below 920px every button is an icon-only square: the
 * tooltip is the only place its name appears, and someone hovering an
 * unfamiliar icon wants "Mark" before they want how to place one. The two used to be separate: the
 * browser's own `title` bubble carried the action line, this carried the
 * shortcut, and because neither knows about the other, hovering could show
 * both at once, stacked, one delayed relative to the other.
 *
 * Portaled via Floating UI, the same pattern `Popover.tsx` already uses to get
 * the Shapes/Sign dropdowns out from under this exact toolbar - and for the
 * same reason: `.toolbar` has `container-type: inline-size` for its responsive
 * label-dropping, and per the CSS Containment spec that implies clipping of
 * anything inside it that overflows. That clip happens at the container, not
 * at any one button, so no amount of `overflow: visible` on the button fixes
 * it - the content has to leave the container's subtree entirely, which is
 * what portaling does. This was tried first as an absolutely-positioned
 * `<span>` inside the button and clipped exactly that way; don't repeat it.
 *
 * The hover delay (500ms) and the "stays open while focused" behavior come
 * from Floating UI's own `useHover`/`useFocus` rather than a CSS
 * transition-delay.
 *
 * Hover and focus are gated on `(hover: hover) and (pointer: fine)`, computed
 * once: there is no hover on touch. The one path that does reach a touch
 * device is the auto-show below, and there the bubble is only the double-tap
 * line (`touchHintTemplate`, SIGN-31): the tool's name and sentence are
 * already in the status row, and a phone's bubble should be as small as it
 * can be.
 *
 * `useRole(context, { role: 'tooltip' })` wires `aria-describedby` on the
 * trigger to the bubble's id, present only while the bubble is open, which is
 * the correct ARIA tooltip pattern - and the reason this file does not
 * hand-roll an id scheme.
 *
 * Renders the trigger untouched once the tool is locked: a locked tool has
 * nothing left to teach - the gesture that got it there is done - and its
 * action line is already in the always-visible status line above.
 *
 * `autoShowTool` (from `useAutoArmHint`) opens the bubble on touch for the tool
 * that was just armed, once per device. There it hangs under the whole toolbar
 * card (PDK-188): above the button it covered the "Keep on" switch it teaches,
 * and the file's name.
 *
 * Every armable button gets this, Shapes and Sign included, with no special
 * case for the two that own a dropdown. With a mouse their menus open downward while this
 * opens upward, so the two never contend for the same space and both can be on
 * screen at once. An earlier arrangement had the tooltip opening downward too,
 * which did collide - and the escape hatch for that (suppressing the tooltip
 * whenever the menu was open) quietly cost those two buttons their tooltip
 * entirely, because the menu opens on the very hover the tooltip waits on. If
 * a future change moves either surface, check that they still open opposite
 * ways before reaching for suppression again.
 *
 * @param {string} props.tool - this button's tool id
 * @param {string} props.label - the button's own visible name, e.g. "Whiteout"
 * @param {string} props.action - what the tool does, e.g. "Draw a whiteout box to erase content."
 * @param {boolean} props.locked - true when there is nothing left to teach for this tool
 * @param {string|null} props.autoShowTool - the tool id to force-show for, or null
 * @param {string} [props.hintTemplate] - the shortcut sentence, with a `{label}`
 *   placeholder - defaults to the English "Double-click to keep {label} on"
 *   (LOC-09 stage 1: SignToolbar.tsx passes its own catalogue's `armHint`;
 *   Redact does not, and keeps this exact default).
 * @param {string} [props.touchHintTemplate] - the same for touch, defaulting to
 *   "Double-tap to keep {label} on"; Sign passes its catalogue's `armHintTouch`.
 * @param {import('preact').VNode} props.children - the single button (or wrapper) this hint belongs to
 */
export default function ArmHint({ tool, label, action, locked, autoShowTool, hintTemplate = DEFAULT_HINT_TEMPLATE, touchHintTemplate = DEFAULT_TOUCH_HINT_TEMPLATE, children }: {
  tool: string;
  label: string;
  action: string;
  locked: boolean;
  autoShowTool: string | null;
  hintTemplate?: string;
  touchHintTemplate?: string;
  children?: import('preact').ComponentChildren;
}) {
  const [canHover] = useState(
    () => typeof window !== 'undefined' && !!window.matchMedia?.('(hover: hover) and (pointer: fine)').matches
  );

  const [hoverOpen, setHoverOpen] = useState(false);
  const autoShown = !locked && autoShowTool === tool;
  const inert = locked || !canHover;
  const open = autoShown || (!inert && hoverOpen);

  const { refs, floatingStyles, context } = useFloating({
    open,
    onOpenChange: setHoverOpen,
    // On touch under the toolbar card (see above). With a mouse above the button, deliberately opposite to the Shapes/Sign menus, which
    // drop down. Two reasons, and the second is the load-bearing one:
    // downward put the bubble over the top edge of page one - the thing you are
    // about to click, and the only thing on screen that is the user's own work -
    // and it put the tooltip on the same side as those menus, so the two had to
    // take turns. Opposite directions means they can simply coexist.
    placement: canHover ? 'top' : 'bottom',
    whileElementsMounted: autoUpdate,
    middleware: canHover ? [offset(GAP), flip({ fallbackAxisSideDirection: 'end' }), shift({ padding: GAP })] : [
      offset(({ elements }) => GAP + toCardBottom(elements.reference as Element)),
      shift(({ elements }) => ({ padding: besideHungRow(elements.reference as Element) })),
      size(({ elements }) => ({
        padding: besideHungRow(elements.reference as Element),
        apply: ({ availableWidth }) => { elements.floating.style.maxWidth = `${Math.min(HINT_MAX_WIDTH, availableWidth)}px`; },
      })),
    ]
  });

  const hover = useHover(context, { delay: { open: HOVER_OPEN_DELAY_MS, close: 0 }, enabled: !inert });
  const focus = useFocus(context, { enabled: !inert });
  // bubbles.escapeKey: true - this is a tooltip, not a modal or a menu with its
  // own Escape-driven state to protect. Floating UI's default is to swallow the
  // keystroke that closed it (stopPropagation), which is right for something
  // like Popover.tsx's dropdowns but wrong here: it silently ate the Escape
  // press that PdfSignTool.tsx's/PdfRedactTool.tsx's own global handler uses to
  // clear the active tool and selection, whenever this hint was open.
  const dismiss = useDismiss(context, { bubbles: { escapeKey: true } });
  const role = useRole(context, { role: 'tooltip' });

  const { getReferenceProps, getFloatingProps } = useInteractions([hover, focus, dismiss, role]);

  // Fullscreen re-scopes where a portal has to land, same as Popover.tsx: the
  // Fullscreen API renders its element on a separate top layer, so a bubble
  // portaled to `document.body` would paint behind it and never be seen.
  const [portalTarget, setPortalTarget] = useState(
    typeof document !== 'undefined' ? (document.fullscreenElement || document.body) : null
  );
  useEffect(() => {
    const onFullscreenChange = () => setPortalTarget(document.fullscreenElement || document.body);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  if (inert && !autoShown) return children;

  return (
    <>
      {cloneElement(children as any, {
        ref: refs.setReference,
        ...getReferenceProps((children as any).props)
      })}
      {open && portalTarget &&
        createPortal(
          <div
            ref={refs.setFloating}
            className={styles.hint}
            data-arm-hint
            style={{ ...floatingStyles, zIndex: 9999 }}
            {...getFloatingProps()}
          >
            {canHover ? (
              <>
                <strong className={styles['hint-title']}>{label}</strong>
                {action}
                <br />
                {formatMessage(hintTemplate, { label })}
              </>
            ) : formatMessage(touchHintTemplate, { label })}
          </div>,
          portalTarget
        )}
    </>
  );
}
