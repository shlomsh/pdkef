import type { ComponentChildren } from 'preact';
import { Check } from 'lucide-preact';
import styles from './SignToolbar.module.css';
import workspaceStyles from './Workspace.module.css';
import pdfToolStyles from '#shell/PdfTool.module.css';

// The two export surfaces every editor tool has - the sticky toolbar's own
// Download/Share pair, and the always-present pair below the document - drawn
// from one contract so Sign and Redact cannot drift on button order, icons,
// ready-state handling, or the responsive assumption that makes the toolbar
// pair safe to compress on a phone: the completion pair below the document
// never hides either control, so it is always the reliable way to finish,
// even where the sticky toolbar drops Download for space (see the
// `.desktop-download` rule in SignToolbar.module.css, reused unmodified here).
//
// PDF generation stays out of this component on purpose (CLAUDE.md's styling
// boundary and ARCH §3.2): Sign calls its signing exporter, Redact calls
// applyPageEdits, and neither's generation logic belongs in a shared visual
// component. This component only ever receives already-decided callbacks.
export type EditorExportVariant = 'toolbar' | 'completion';

export interface EditorExportActionsProps {
  variant: EditorExportVariant;
  /** Whether the browser can accept a native Share sheet for a PDF file at all. */
  canShare: boolean;
  /** Whether a file is already prepared and Share can fire immediately. */
  shareReady: boolean;
  /** True while exporting, or while nothing exists yet to export - guards both
   * controls against re-entry and against a no-op export. */
  disabled: boolean;
  onDownload: () => void;
  /** Generates the file and readies it for Share; called when Share is tapped
   * before a prepared file exists. */
  onPrepareShare: () => void;
  /** Opens the native share sheet on an already-prepared file. */
  onShare: () => void;
  /** Tool-specific tooltip/title text - what each control means right now,
   * including any blocked-export explanation. Omit to render no title. */
  downloadTitle?: string;
  shareTitle?: string;
  /** id of a readiness notice both controls point screen readers at while
   * export is blocked. Sign wires this to ExportReadinessNotice; Redact has
   * no such notice and leaves it undefined. */
  describedBy?: string;
  /** Label and bidi overrides, read from SignMessages
   * (src/editor/registry/messages.ts) by SignToolbar.tsx and PdfWorkspace.tsx. Default to this
   * file's own long-standing English literals, so Redact (which passes none of
   * these) is unaffected. The toolbar variant applies dir/lang to the two
   * buttons directly, since it renders them as a bare Fragment on purpose (see
   * the comment on the `isToolbar` return below); the completion variant
   * applies them to its row, so the primary action sits at the start. */
  shareLabel?: string;
  downloadLabel?: string;
  /** Toolbar variant: show `confirmedLabel` with a check in place of the
   * Download label once a file was saved. The button stays the plain toolbar
   * button and keeps its width (both labels share one grid cell). Leave
   * undefined to keep the single static label. */
  confirmed?: boolean;
  confirmedLabel?: string;
  /** Toolbar variant: keep Download visible on a phone beside Share instead of
   * dropping it below 920px. Redact opts in; Sign's toolbar is too full. */
  keepDownloadOnPhone?: boolean;
  /** Toolbar variant: an arrow menu joined to Download (Save to Google Drive). Rendered straight after it, unwrapped. */
  downloadMenu?: ComponentChildren;
  /** Toolbar variant: a short pill on Download, shown unless it is confirmed or disabled. */
  badge?: string;
  /** What the badge means, for the title and screen readers. */
  badgeDescription?: string;
  dir?: 'ltr' | 'rtl';
  lang?: string;
}

function ShareReadyIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="18" cy="5" r="3" />
      <circle cx="6" cy="12" r="3" />
      <circle cx="18" cy="19" r="3" />
      <line x1="8.6" y1="10.5" x2="15.4" y2="6.5" />
      <line x1="8.6" y1="13.5" x2="15.4" y2="17.5" />
    </svg>
  );
}

function DownloadIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2 2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </svg>
  );
}

export default function EditorExportActions({
  variant,
  canShare,
  shareReady,
  disabled,
  onDownload,
  onPrepareShare,
  onShare,
  downloadTitle,
  shareTitle,
  describedBy,
  shareLabel = 'Share',
  downloadLabel,
  confirmed,
  confirmedLabel = 'Saved',
  keepDownloadOnPhone = false,
  downloadMenu,
  badge,
  badgeDescription,
  dir = 'ltr',
  lang = 'en',
}: EditorExportActionsProps) {
  const isToolbar = variant === 'toolbar';
  // The pair below the document says tabIndex 0 out loud: by default Safari's plain Tab passes over a
  // button that doesn't, so Tab from a form's last field skipped Download (PDK-122).

  // The icon and the word swap inside the usual `svg + .label` pair, so every
  // toolbar rule that reads that shape still applies. Both words share one grid
  // cell, the inactive one hidden, so the label is always as wide as the wider
  // word and nothing reflows when it flips (MOBI-07).
  const downloadContent = confirmed === undefined ? (
    <>
      <DownloadIcon />
      <span className={styles.label}>{downloadLabel ?? 'Download'}</span>
    </>
  ) : (
    <>
      {confirmed ? <Check size={18} stroke-width={2.5} aria-hidden="true" /> : <DownloadIcon />}
      <span className={styles.label}>
        <span className={styles['label-swap']}>
          <span className={styles['label-swap-word']} aria-hidden={confirmed ? 'true' : undefined} data-inactive={confirmed ? '' : undefined}>{downloadLabel ?? 'Download'}</span>
          <span className={styles['label-swap-word']} aria-hidden={confirmed ? undefined : 'true'} data-inactive={confirmed ? undefined : ''}>{confirmedLabel}</span>
        </span>
      </span>
    </>
  );

  // Icon and label stay the same in every state (MOBI-07): readiness only
  // changes what a tap does, so the button's own min-content width never
  // changes and reflows nothing around it every time an export finishes.
  const shareButton = canShare && (
    <button
      type="button"
      tabIndex={isToolbar ? undefined : 0}
      className={isToolbar
        ? `${styles.button} ${styles.share}`
        : `${pdfToolStyles['tool-primary-action']} ${workspaceStyles['export-action']} ${workspaceStyles['export-share']}`}
      onClick={shareReady ? onShare : onPrepareShare}
      disabled={disabled}
      title={shareTitle}
      aria-describedby={describedBy}
      dir={isToolbar ? dir : undefined}
      lang={isToolbar ? lang : undefined}
    >
      <ShareReadyIcon />
      {isToolbar ? <span className={styles.label}>{shareLabel}</span> : shareLabel}
    </button>
  );

  const shownBadge = isToolbar && !confirmed && !disabled ? badge : undefined;
  const description = shownBadge ? badgeDescription : undefined;

  // The toolbar's Download carries `.desktop-download`, hidden below 920px
  // (only once Share exists to take its place) - the one intentional gap
  // between the two surfaces. It never carries that class in the completion
  // row, which is why that pair is the reliable way to finish on a phone.
  const downloadButton = (
    <button
      type="button"
      tabIndex={isToolbar ? undefined : 0}
      className={isToolbar
        ? `${styles.button} ${styles.download}${canShare && !keepDownloadOnPhone ? ` ${styles['desktop-download']}` : ''}${shownBadge ? ` ${styles['has-badge']}` : ''}`
        : `${pdfToolStyles['tool-primary-action']} ${workspaceStyles['export-action']}`}
      onClick={onDownload}
      disabled={disabled}
      title={description ? [downloadTitle?.replace(/\.$/, ''), description].filter(Boolean).join('. ') : downloadTitle}
      aria-description={description}
      aria-label={isToolbar && confirmed ? (downloadLabel ?? 'Download') : undefined}
      data-export-download={isToolbar ? 'toolbar' : 'page'}
      aria-describedby={describedBy}
      dir={isToolbar ? dir : undefined}
      lang={isToolbar ? lang : undefined}
    >
      {/* Before the label, which the narrow toolbar's CSS knows as the button's last child. */}
      {shownBadge && <span className={styles.badge} aria-hidden="true" data-export-badge>{shownBadge}</span>}
      {isToolbar ? downloadContent : <><DownloadIcon />{downloadLabel ?? 'Download'}</>}
    </button>
  );

  if (isToolbar) {
    // Rendered unwrapped, as a Fragment: both controls stay direct children of
    // `.toolbar`, exactly like every other button. A wrapping element here would count as one child instead
    // of two for the module's `:has(> :nth-child(N of :not(.desktop-download)))`
    // responsive math, and silently mis-measure every wrap threshold it drives.
    return <>{shareButton}{downloadButton}{downloadMenu}</>;
  }

  return (
    <div className={workspaceStyles['export-actions']} data-export-actions dir={dir} lang={lang}>
      {downloadButton}
      {shareButton}
    </div>
  );
}
