import { useCallback, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { createPortal } from 'preact/compat';
import logo from '../../../assets/logo/logo.svg';
import { reportVideoPlayed } from '#lib/telemetry/productAnalytics.ts';
import type { AnalyticsTool, VideoPlace } from '#lib/telemetry/usageEventSchema.ts';
import { useModalDialog } from '#shell/useModalDialog.ts';
import styles from './VideoOffer.module.css';

/** What a tool's entry in src/data/toolVideos.js gives the offer. */
export interface OfferedVideo {
  label: string;
  embed: string;
  length: string;
  offer: { long: string; short: string; tip: string; close: string };
}

/**
 * Offers a tool's video to someone new: the `start` pill on the empty sheet, or the `tip` link after
 * the first-use tip. Nothing reaches the player's host until a press makes the frame.
 */
export default function VideoOffer({ video, place, tool }: { video: OfferedVideo; place: VideoPlace; tool: AnalyticsTool }) {
  const [open, setOpen] = useState(false);
  const wasOpen = useRef(false);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const close = useCallback(() => setOpen(false), []);
  const { offer, length } = video;

  // The dialog is gone by now; not every browser gives focus back (Safari never focused the button).
  useLayoutEffect(() => {
    if (!open && wasOpen.current) buttonRef.current?.focus();
    wasOpen.current = open;
  }, [open]);

  const press = () => {
    reportVideoPlayed(tool, place);
    setOpen(true);
  };

  return (
    <>
      <button ref={buttonRef} type="button" class={place === 'start' ? styles.start : styles.tip} onClick={press} aria-haspopup="dialog" data-video-offer={place}>
        {place === 'start' ? (
          <>
            <img class={styles.logo} src={logo.src} width="34" height="34" alt="" />
            <span>
              <span class={styles.short}>{offer.short}</span>
              <span class={styles.long}>{offer.long}</span>
            </span>
            <span class={styles.length}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
              {length}
            </span>
          </>
        ) : `${offer.tip}, ${length}`}
      </button>
      {/* In the body: the tip's row can be hidden or display:none, and a modal dialog must not go with it. */}
      {open && createPortal(<VideoDialog video={video} onClose={close} />, document.body)}
    </>
  );
}

function VideoDialog({ video, onClose }: { video: OfferedVideo; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement | null>(null);
  useModalDialog(ref, true, onClose, { reportNativeClose: true });

  return (
    <dialog
      ref={ref}
      class={styles.dialog}
      aria-label={video.label}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <button type="button" class={styles.close} onClick={onClose} aria-label={video.offer.close}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
          <path d="M4 4l8 8M12 4l-8 8" />
        </svg>
      </button>
      <div class={styles.screen}>
        <iframe
          class={styles.frame}
          referrerPolicy="strict-origin-when-cross-origin"
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          title={video.label}
          src={video.embed}
        />
      </div>
    </dialog>
  );
}
