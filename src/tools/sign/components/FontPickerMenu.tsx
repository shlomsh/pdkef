import { useEffect, useRef, useState } from 'preact/hooks';
import { offset, flip, shift, size } from '@floating-ui/react';
import Popover from '#shell/Popover.tsx';
import styles from '#editor-ui/EditorControls.module.css';
import { englishSignMessages } from '../messages';
import { formatMessage } from '#lib/text/formatMessage.ts';
import type { SignMessages } from '#editor/registry/messages.ts';
import { VISUAL_VIEWPORT_CLAMP_MARGIN_PX } from '#editor/model/signGeometry.js';
import visualViewportClamp, { getStickyToolShellRect, visibleViewportOrigin } from '#editor-ui/hooks/visualViewportClamp.ts';
import useCoarsePointer from '#editor-ui/hooks/useCoarsePointer.ts';
import usePhoneScreen from '../hooks/usePhoneScreen.ts';
import { FONT_OPTIONS, computeFontOptions, FontOptionsList } from './FontOptionsList.tsx';
import FontSheet, { FILL_KEEP_SESSION_ATTR } from './FontSheet.tsx';

export const FONT_PREVIEW_DELAY_MS = 120;

// SNG-17: hoisted so the middleware array is not rebuilt every render (every
// factory here is pure, so one instance is fine to reuse across opens/closes).
// The list opens beside the element (`right-start`, against the closest
// `[data-editor-element]` via `anchorClosest`) so it never covers the text
// being styled; `flip` swaps to the other side near a page edge; `shift` only
// slides along that side (vertical for left/right placements, `crossAxis`) and
// is never allowed to slide onto the element itself (`mainAxis: false`), so
// the list can only fall back to below/above when neither side fits at all.
// `counterScaled: false` because the font list carries no CSS counter-scale
// transform, unlike Sign/Redact's own floating toolbar.
const FONT_MENU_MIDDLEWARE = [
  offset(8),
  flip({ fallbackPlacements: ['left-start', 'bottom-start', 'top-start'], crossAxis: false }),
  shift({ crossAxis: true, mainAxis: false, padding: 5 }),
];

const TOUCH_FONT_MENU_MIDDLEWARE = [
  ...FONT_MENU_MIDDLEWARE,
  // An iPad's keyboard leaves less room than the list is tall: the fonts scroll inside what is left of the
  // visible page under the tool card (PDK-122). `size` re-measures the list after `apply`.
  size({
    apply: ({ elements }) => {
      elements.floating.style.setProperty('--font-menu-room', `${visibleRoom()}px`);
    },
  }),
  visualViewportClamp({ counterScaled: false, getExcludedRect: getStickyToolShellRect }),
];

/** The search field and three fonts: the list never gets shorter than this, however little room there is. */
const LEAST_ROOM_PX = 200;

/** How tall a popover can be between the tool card and the bottom of the visible page. */
function visibleRoom(): number {
  const vv = window.visualViewport;
  if (!vv) return window.innerHeight;
  const top = visibleViewportOrigin(vv).top;
  const cardBottom = getStickyToolShellRect()?.bottom ?? top;
  return Math.max(LEAST_ROOM_PX, Math.round(top + vv.height - Math.max(top, cardBottom)) - 2 * VISUAL_VIEWPORT_CLAMP_MARGIN_PX);
}

export default function FontPickerMenu({
  value,
  text = '',
  drawnText = text,
  fontWeight = 'normal',
  fontStyle = 'normal',
  onChange,
  onPreview,
  onPreviewEnd,
  messages,
}: {
  value?: string;
  text?: string;
  drawnText?: string;
  fontWeight?: string;
  fontStyle?: string;
  onChange: (font: string) => void;
  onPreview?: (font: string) => void;
  onPreviewEnd?: () => void;
  /** LOC-16 stage 2-5: optional and English-default, same shape as
   * SignToolbar.tsx's `messages` prop. */
  messages?: Partial<SignMessages>;
}) {
  const t: SignMessages = { ...englishSignMessages, ...messages };
  const coarse = useCoarsePointer();
  const phone = usePhoneScreen();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const previewTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const searchRef = useRef<HTMLInputElement | null>(null);

  const current = FONT_OPTIONS.find((font) => font.value === value) || FONT_OPTIONS[0];
  const options = computeFontOptions(open, text, fontWeight, fontStyle, drawnText);

  const clearPreviewTimer = () => {
    clearTimeout(previewTimer.current);
    previewTimer.current = undefined;
  };

  const handleOpenChange = (nextOpen: boolean) => {
    clearPreviewTimer();
    setOpen(nextOpen);
    if (!nextOpen) {
      setQuery('');
      onPreviewEnd?.();
    }
  };

  const schedulePreview = (family: string) => {
    clearPreviewTimer();
    previewTimer.current = setTimeout(() => onPreview?.(family), FONT_PREVIEW_DELAY_MS);
  };

  useEffect(() => {
    // On touch a person taps the search field: focusing it would bring the
    // keyboard up over the list.
    if (open && !coarse) searchRef.current?.focus();
  }, [open, coarse]);

  useEffect(() => () => clearPreviewTimer(), []);

  const triggerButton = (
    <button
      type="button"
      className={`${styles['element-button']} ${styles['font-trigger']}`}
      title={formatMessage(t.fontTriggerTitleTemplate, { name: current.label })}
      aria-haspopup="dialog"
      aria-expanded={open}
    >
      Aa
    </button>
  );

  if (phone) {
    return (
      <FontSheet
        trigger={triggerButton}
        value={value}
        text={text}
        drawnText={drawnText}
        fontWeight={fontWeight}
        fontStyle={fontStyle}
        onChange={onChange}
        onPreview={onPreview}
        onPreviewEnd={onPreviewEnd}
        t={t}
      />
    );
  }

  return (
    <Popover
      open={open}
      onOpenChange={handleOpenChange}
      // SNG-17: anchored to the element being styled, not the toolbar, so it
      // opens beside the element and never hides the text underneath it -
      // opening under the toolbar could land the list over the element near
      // a page edge, where `shift()` had nowhere else to push it. `flip`
      // above swaps to the other side there instead.
      anchorClosest="[data-editor-element]"
      placement="right-start"
      middleware={coarse ? TOUCH_FONT_MENU_MIDDLEWARE : FONT_MENU_MIDDLEWARE}
      trigger={triggerButton}
      content={
        <div
          className={`${styles.popover} ${styles['font-menu']}`}
          data-font-picker-menu
          // Portaled to <body> and on a mouse autofocuses its search field; in
          // fill mode that focus must not read as a blur-to-body that ends
          // the edit session (see FILL_KEEP_SESSION_ATTR's doc in
          // FontSheet.tsx, shared with the phone sheet for the same reason).
          {...{ [FILL_KEEP_SESSION_ATTR]: true }}
          onMouseLeave={() => {
            clearPreviewTimer();
            onPreviewEnd?.();
          }}
        >
          <FontOptionsList
            t={t}
            options={options}
            query={query}
            onQueryChange={(nextQuery) => {
              clearPreviewTimer();
              onPreviewEnd?.();
              setQuery(nextQuery);
            }}
            currentValue={current.value}
            drawnText={drawnText}
            onActivate={(family) => {
              clearPreviewTimer();
              onChange(family);
              handleOpenChange(false);
            }}
            onHoverPreview={schedulePreview}
            onHoverEnd={clearPreviewTimer}
            searchRef={searchRef}
          />
        </div>
      }
    />
  );
}
