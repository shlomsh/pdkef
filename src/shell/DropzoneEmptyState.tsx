import { useEffect, useState } from 'preact/hooks';
import { dropHasDirectory, filesFromDataTransfer } from './dropFiles.js';
import type { ComponentChild, Ref } from 'preact';
import styles from './Dropzone.module.css';
import PracticeButton, { type PracticeOffer } from './practice/PracticeButton.tsx';
import VerbBand from './verb/VerbBand.tsx';
import { englishShellMessages, type ShellMessages } from './shellMessages';
import { isAndroidDevice, isIOSDevice } from '#lib/app/platform.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { droppedFolderFailed } from './droppedFolderFailed.ts';

interface DropzoneEmptyStateProps {
  /** Names a failed folder read. */
  tool?: string;
  multiple?: boolean;
  accept?: string;
  message?: string;
  inputRef?: Ref<HTMLInputElement>;
  onFiles: (files: File[] | FileList, source?: 'pick' | 'drop') => void;
  messages?: ShellMessages;
  /** MOBI-09: opt-in only (the Sign tool page sets this; every other
   * BasePdfTool caller leaves it unset). Whether the notice actually shows
   * still depends on the mount-effect iOS check below - this only says
   * "this tool is allowed to show it at all". */
  showIosFilesHint?: boolean;
  /** MERGE-18, MERGE-27: on unless a tool turns it off; BasePdfTool passes it. Phones only (iOS or Android),
   * same mount-effect rule. */
  showCloudDriveHint?: boolean;
  /** The tool's verb, drawn in place of the file-plus icon. */
  art?: ComponentChild;
  /** Replaces `message` as the sheet's heading. */
  heading?: string;
  /** Replaces the default privacy line under the heading. Over a `band`, the line shown while a file is over the page. */
  body?: string;
  /** An extra action directly under the pick button (Scan's "Take a photo"). */
  action?: ComponentChild;
  /** On coarse pointers the action leads, large, and the pick button follows it, quiet (Scan's Start scanning). */
  actionLeads?: boolean;
  /** The pick button's words, when a tool's files are not "files" (Scan's "Choose photos"). */
  pickLabel?: string;
  /** A picture across the sheet's whole top, in place of `art`; under it only the heading and the ways in
   * (Redact's practice letter). */
  band?: ComponentChild;
  /** The files to try the tool on: a second way in. The sheet is then a `band`, of `art` unless one is given. */
  practice?: PracticeOffer;
  onPractice?: (files: File[]) => void;
}

/** Empty-state file picker shared by the PDF tool pages. */
export default function DropzoneEmptyState({
  tool,
  multiple = true,
  accept = 'application/pdf',
  message,
  inputRef,
  onFiles,
  messages = englishShellMessages,
  showIosFilesHint = false,
  showCloudDriveHint = false,
  art,
  heading,
  body: bodyLine,
  action, actionLeads = false, pickLabel, band: picture, practice, onPractice = onFiles,
}: DropzoneEmptyStateProps) {
  const band = picture ?? (practice && <VerbBand>{art}</VerbBand>);
  const body = practice ? practice.dropNote : bodyLine;
  const [isDragOver, setIsDragOver] = useState(false);
  const defaultHeading = practice?.drop ?? message ?? (multiple ? messages.dropHereMany : messages.dropHereOne);
  // A tool's drag-and-paste wording only suits widths that have a pointer and a
  // keyboard; phones keep the plain message. Both are server-rendered and CSS
  // shows one, so nothing is read twice and no JS decides.
  const twoWidths = (phone: string, desktop: string | undefined) =>
    desktop === undefined || desktop === phone ? (
      phone
    ) : (
      <>
        <span class={styles['empty-phone']} data-width="phone">{phone}</span>
        <span class={styles['empty-desktop']} data-width="desktop">{desktop}</span>
      </>
    );

  const pickWords = pickLabel ?? (multiple ? messages.chooseFilesMany : messages.chooseFileOne);

  const onInputChange = (event: Event) => {
    // Read the list out before resetting the input - `value = ''` empties a
    // live FileList in place in a real browser, so the order here matters
    // (see CLAUDE.md's FileList note).
    const target = event.currentTarget as HTMLInputElement;
    const files = Array.from(target.files || []);
    target.value = '';
    onFiles(files);
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setIsDragOver(false);
    if (!event.dataTransfer) return;
    // MERGE-10: a dropped folder yields its files (walked, sorted by name);
    // a plain drop keeps the synchronous path.
    if (dropHasDirectory(event.dataTransfer)) {
      filesFromDataTransfer(event.dataTransfer).then((files) => onFiles(files, 'drop')).catch((err) => reportError('pdf_tool_run', droppedFolderFailed(tool, err), 'read_dropped_folder'));
      return;
    }
    onFiles(event.dataTransfer.files, 'drop');
  };

  // The input is visually hidden, not `hidden`: display:none takes it out
  // of the tab order, so a keyboard could never reach the picker and the
  // `:has(input:focus-visible)` ring below could never match (QUAL-22).
  // Enter and Space on a focused file input open the picker natively.
  const pickerEl = (
    <label class={styles['file-picker-button']}>
      {pickWords}
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        onChange={onInputChange}
        class={styles['file-input']}
        data-file-input
      />
    </label>
  );

  const headingEl = (
    <p class={styles['dropzone-text']} data-sheet-heading>
      {band && <DropIcon />}
      <strong class={styles['drag-heading']}>{twoWidths(defaultHeading, practice ? undefined : heading)}</strong>
      {/* Shown instead of the heading while a file is dragged over the page
          (BasePdfTool's `data-dragging`), by CSS alone. */}
      <strong class={styles['drag-caption']} data-drag-caption>
        {multiple ? messages.dragCaptionMany : messages.dragCaptionOne}
      </strong>
    </p>
  );

  const practiceEl = practice && <PracticeButton offer={practice} onOpen={onPractice} />;

  // A tool's extra way in (Scan's "Take a photo") is an equal choice: one row, side by side.
  const waysIn = action || practice ? <div class={styles['pick-row']} data-pick-row data-action-leads={actionLeads || undefined}>{actionLeads ? [action, pickerEl, practiceEl] : [pickerEl, action, practiceEl]}</div> : pickerEl;

  return (
    <div
      class={`${styles.dropzone}${isDragOver ? ` ${styles['is-dragover']}` : ''}`}
      // Marks this as the real "add a file" invitation, as opposed to
      // BasePdfTool's own checking-draft placeholder (which also uses
      // .dropzone for the box styling but must never be hidden by it) - see
      // the `html[data-draft-hint]` rule in Dropzone.module.css.
      data-empty-state
      data-dropzone
      data-band={band ? '' : undefined}
      data-dragover={isDragOver || undefined}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={onDrop}
    >
      {band ? (
        <>
          {band}
          <div class={styles['band-foot']}>
            {headingEl}
            {waysIn}
            {body && <p class={styles['drop-note']}>{body}</p>}
          </div>
        </>
      ) : (
        <>
          {art ? <div class={styles['verb-band']} data-verb-band>{art}</div> : <FilePlusIcon />}

          {headingEl}

          {waysIn}

          <PrivacyLine>{twoWidths(messages.privacyLine, body)}</PrivacyLine>

          <PhoneHints messages={messages} pickWords={pickWords} aboutPdfs={!pickLabel && accept.includes('pdf')} ios={showIosFilesHint} cloudDrive={showCloudDriveHint} />
        </>
      )}

      {/* The sheet's last child: its presence means the whole sheet has been parsed. */}
      <i class={styles['sheet-end']} data-sheet-end hidden />
    </div>
  );
}

function DropIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M12 3v11M7 9.5l5 5 5-5" />
      <path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" />
    </svg>
  );
}

function FilePlusIcon() {
  return (
    <svg
      class={styles['dropzone-icon']}
      data-testid="dropzone-icon"
      width="48"
      height="48"
      viewBox="0 0 48 48"
      fill="none"
      aria-hidden="true"
    >
      <rect x="9" y="4" width="24" height="32" rx="3" class={styles['dz-page']} />
      <path d="M27 4v8h8" class={styles['dz-fold']} />
      <rect x="16" y="26" width="22" height="16" rx="3" class={`${styles['dz-page']} ${styles['dz-page-front']}`} />
      <path d="M23 30v8M27 34h-8" class={styles['dz-plus']} />
    </svg>
  );
}

interface PhoneHintsProps {
  messages: ShellMessages;
  pickWords: string;
  aboutPdfs: boolean;
  ios: boolean;
  cloudDrive: boolean;
}

/** The sheet's lines for a phone, decided once the page runs. */
function PhoneHints({ messages, pickWords, aboutPdfs, ios, cloudDrive }: PhoneHintsProps) {
  // `false` on the server and on this component's first client render, same
  // agreement `recents` makes in FileDropzone.tsx and for the same reason:
  // the server has no `navigator` to check, so deciding this from the render
  // body (or a useState initializer that reads it) would make the client's
  // first render disagree with the server's markup, and Preact repairs that
  // mismatch by keeping the server's node and appending its own rather than
  // replacing it. Only the mount effect below may read `navigator`.
  const [isIOS, setIsIOS] = useState(false);
  const [isPhone, setIsPhone] = useState(false);

  useEffect(() => {
    if (!ios) return;
    setIsIOS(isIOSDevice(typeof navigator === 'undefined' ? undefined : navigator));
  }, [ios]);

  useEffect(() => {
    if (!cloudDrive) return;
    const nav = typeof navigator === 'undefined' ? undefined : navigator;
    setIsPhone(isIOSDevice(nav) || isAndroidDevice(nav));
  }, [cloudDrive]);

  return (
    <>
      {isIOS && <p class={styles['ios-files-hint']}>{messages.iosFilesHint}</p>}
      {isPhone && <CloudDriveHint messages={messages} pickWords={pickWords} aboutPdfs={aboutPdfs} />}
    </>
  );
}

/** MERGE-18, MERGE-27: one muted line on phones, naming the button on show. The how-to link is about PDFs, so it
 * appears only where the button is for them (a tool that renames it, like Scan's Choose photos, is not, even when
 * it also takes a PDF), and only where an edition of that page exists. */
function CloudDriveHint({ messages, pickWords, aboutPdfs }: { messages: ShellMessages; pickWords: string; aboutPdfs: boolean }) {
  return (
    <p class={styles['ios-files-hint']} data-cloud-drive-hint>
      {messages.cloudDriveHint.replace('{pick}', pickWords)}
      {aboutPdfs && messages.cloudDriveHowTo && (
        <>
          {' '}
          <a href="/how-to-open-a-pdf-from-google-drive/" class={styles['ios-files-link']}>{messages.cloudDriveHowTo}</a>
        </>
      )}
    </p>
  );
}

function PrivacyLine({ children }: { children: ComponentChild }) {
  return (
    <p class={styles['privacy-line']} data-privacy-line>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M12 3l7 3v6c0 4.5-3 8-7 9-4-1-7-4.5-7-9V6l7-3z"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linejoin="round"
        />
        <path
          d="M9 12.5l2 2 4-4.5"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
      {children}
    </p>
  );
}
