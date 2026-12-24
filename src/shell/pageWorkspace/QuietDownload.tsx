import { Download as DownloadIcon } from 'lucide-preact';
import type { DownloadElementState } from '../DownloadElement.tsx';
import styles from './PageWorkspace.module.css';

interface QuietDownloadProps {
  /** The Download element's state; the quiet one mirrors it. */
  state: DownloadElementState;
  /** The output is a ready blob with a link (`downloadLinkReady`). */
  linkReady: boolean;
  href: string | null;
  fileName: string;
  label: string;
  onDownloadTap: () => void;
  onPreparingTap: () => void;
  /** Hover or focus: build now. */
  onWarm: () => void;
  /** Id of the note saying why this cannot run. */
  describedBy?: string;
}

/**
 * The phone bar's quiet Download, at the bar's inline end: a link once the
 * output is ready, otherwise a button doing what the Download element does in
 * that state (nothing in 'error' and 'nothing', where it is disabled).
 * Absent while the tool is waiting for more files.
 *
 * One <a> in every state, like DownloadElement: swapping a <button> for a link
 * removed the focused element, and keyboard focus left the bar (PDK-240).
 */
export default function QuietDownload({
  state, linkReady, href, fileName, label, onDownloadTap, onPreparingTap, onWarm, describedBy,
}: QuietDownloadProps) {
  if (state === 'one-file') return null;
  const inert = state === 'error' || state === 'nothing';
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    (event.currentTarget as HTMLElement).click();
  };
  const asLink = { href: href ?? undefined, download: fileName, onClick: onDownloadTap };
  const asButton = {
    role: 'button' as const,
    'aria-describedby': describedBy,
    'aria-disabled': inert || state === 'preparing' || undefined,
    onClick: inert ? undefined : onPreparingTap,
    onKeyDown,
    onPointerEnter: onWarm,
    onFocus: onWarm,
  };
  return (
    // tabIndex in both states, so the element never stops being focusable between them.
    <a class={styles['chip-download']} data-quiet-download tabIndex={0} {...(linkReady ? asLink : asButton)}>
      <DownloadIcon size={16} aria-hidden="true" />
      {label}
    </a>
  );
}
