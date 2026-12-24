import { formatMessage } from '#lib/text/formatMessage.ts';
import ErrorMessage from '#shell/ErrorMessage.tsx';
import { englishShellMessages } from '#shell/shellMessages.ts';
import pdfToolStyles from '#shell/PdfTool.module.css';
import { englishScanMessages as t } from '../messages.ts';

/** A picked file that is not among the pages: 'type' is a file that is not a photo or PDF, 'pdf' a PDF that could not be opened,
 * 'locked' a PDF that needs a password. */
export interface SkippedFile {
  name: string;
  reason: 'type' | 'pdf' | 'offline' | 'locked';
  /** The locked PDF itself, for the hand-off to Unlock. */
  locked?: { file: File; bytes: ArrayBuffer };
}

/** The one locked PDF that stands in place of the workspace; beside pages, or among several, it is a line in the notice instead. */
export function loneLocked(files: SkippedFile[], pageCount: number) {
  const locked = files.filter((f) => f.reason === 'locked');
  return pageCount === 0 && locked.length === 1 ? locked[0].locked ?? null : null;
}

/** The skipped list with these added, a name already there kept once. */
export function addSkipped(current: SkippedFile[], more: SkippedFile[]): SkippedFile[] {
  const fresh = more.filter((m) => !current.some((c) => c.name === m.name && c.reason === m.reason));
  return fresh.length === 0 ? current : [...current, ...fresh];
}

/** Which picked files were left out, and why, so the person knows why they are not among the pages. */
export default function ScanSkippedNotice({ names: files, lone = false }: { names: SkippedFile[]; /** The locked PDF is on screen as its own state, so it needs no line here. */ lone?: boolean }) {
  const types = files.filter((f) => f.reason === 'type');
  const pdfs = files.filter((f) => f.reason === 'pdf').map((f) => f.name);
  const locked = lone ? [] : files.filter((f) => f.reason === 'locked').map((f) => f.name);
  const offline = files.some((f) => f.reason === 'offline');
  if (types.length === 0 && pdfs.length === 0 && locked.length === 0 && !offline) return null;
  return (
    <>
      {types.length > 0 && (
        <p class={pdfToolStyles['hint-message']} role="status">
          {types.length === 1
            ? formatMessage(t.skippedOne, { name: types[0].name })
            : formatMessage(t.skippedMany, { count: types.length })}
        </p>
      )}
      {offline && <ErrorMessage title="">{englishShellMessages.offlineNotReady}</ErrorMessage>}
      {pdfs.length > 0 && (
        <p class={pdfToolStyles['hint-message']} role="status">
          {pdfs.length === 1
            ? formatMessage(t.skippedPdfOne, { name: pdfs[0] })
            : formatMessage(t.skippedPdfMany, { names: pdfs.join(', ') })}
        </p>
      )}
      {locked.length > 0 && (
        <p class={pdfToolStyles['hint-message']} role="status" data-locked-notice>
          {locked.length === 1
            ? formatMessage(t.skippedLockedOne, { name: locked[0] })
            : formatMessage(t.skippedLockedMany, { names: locked.join(', ') })}
          {' '}
          <a class={pdfToolStyles['quiet-link']} href="/unlock/">{t.unlockLink}</a>
        </p>
      )}
    </>
  );
}
