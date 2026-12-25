import { isIOSHomeScreenApp, type NavigatorPlatformInfo } from '../app/platform.ts';
import { CodeError } from '../telemetry/diagnosedError.ts';
import { reportError } from '../telemetry/errorReport.ts';
import { isAbortError } from './abort.js';
import { downloadableBlob } from './downloadableBlob.ts';

/* PDkef opened from its iPhone Home Screen icon has no downloads: iOS opens every file a download link points at full
   screen over the tool, whatever its type, and saves nothing (PDK-200, measured on iOS 27.2). The share sheet is the one
   way to a file that never leaves the page, with Save to Files in it. So there, and only there, a download goes through
   the sheet. Every download link's URL is made here, and one listener takes the tap on it before the tool hears it: the
   tool gets the click once the file was taken, and nothing at all when the person closed the sheet, so it never says
   "saved" for a file that was not. */

/** A class of our own: the browser's NotAllowedError is a name reporting leaves out, and here it lost the share. */
export class ShareRefused extends CodeError {
  constructor(cause: unknown, files: readonly File[]) {
    super('ShareRefused', 'the browser refused or failed to share the file', {
      asset: 'share',
      failed_with: (cause as Error | undefined)?.name ?? 'unknown',
      files: files.length,
      bytes: files.reduce((sum, file) => sum + file.size, 0),
    }, { cause });
  }
}

/** The file behind each live download link; filled only in the Home Screen app. */
const linked = new Map<string, Blob>();

const inHomeScreenApp = () => typeof navigator !== 'undefined' && isIOSHomeScreenApp(navigator as NavigatorPlatformInfo);

/** The object URL a download link points at. Let go of it with `revokeDownloadUrl`. */
export function createDownloadUrl(blob: Blob): string {
  const url = URL.createObjectURL(downloadableBlob(blob));
  if (inHomeScreenApp()) {
    linked.set(url, blob);
    document.addEventListener('click', onLinkTap, { capture: true }); // the same listener again is not added twice
  }
  return url;
}

export function revokeDownloadUrl(url: string): void {
  linked.delete(url);
  URL.revokeObjectURL(url);
}

const sheetFile = (blob: Blob, name: string) => new File([blob], name, { type: blob.type || 'application/octet-stream' });

/** Whether a download of this file goes through the share sheet. */
export function savesThroughSheet(blob: Blob, name: string): boolean {
  if (!inHomeScreenApp() || typeof navigator.share !== 'function') return false;
  try {
    return navigator.canShare({ files: [sheetFile(blob, name)] });
  } catch {
    // expected: an iOS without canShare cannot say it takes files, so the link stays as it is
    return false;
  }
}

/** A file that took longer to make than iOS remembers the tap: the sheet needs a fresh one (SaveReadyDialog.tsx). */
export interface WaitingSave { fileName: string; save: () => void; cancel: () => void }
let askForTap: ((waiting: WaitingSave | null) => void) | null = null;
let cancelWaiting: (() => void) | null = null;

/** The one place that can ask for that tap. Returns its own removal, which lets go of a save still waiting. */
export function onSaveWaiting(show: (waiting: WaitingSave | null) => void): () => void {
  askForTap = show;
  return () => {
    if (askForTap !== show) return;
    cancelWaiting?.();
    askForTap = null;
  };
}

/** The way it was before: iOS shows the file over the page, with its own Save to Files. Better than no file. */
function openOverPage(blob: Blob, name: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(downloadableBlob(blob));
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(link.href);
}

/** What a download answers: true at once for a link (a browser never says more), or whether the sheet took the file. */
export type Saving = boolean | Promise<boolean>;

/** Runs `then` with the answer, in the same breath for a link, so nothing changes outside the Home Screen app. */
export function whenSaved(saving: Saving, then: (saved: boolean) => void): void {
  if (typeof saving === 'boolean') then(saving);
  else void saving.then(then); // reason: saveThroughSheet reports its own failure
}

/** A second tap this soon is a double tap; a later one means iOS never answered the first sheet, so it may try again. */
const DOUBLE_TAP_MS = 1000;
let openedAt = -Infinity;

/** iOS still counts an earlier sheet as open, even with the tool on screen again, so it refuses this one (PDK-264). */
const sheetIsBusy = (error: unknown) => (error as Error | undefined)?.name === 'InvalidStateError';

/** Asks for a tap and opens the sheet from it. `again` says whether a refusal of that tap is worth one more. */
function shareOnNextTap(fileName: string, share: () => Promise<void>, again: (error: unknown) => boolean): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    if (!askForTap) { resolve(false); return; }
    const answer = (result: boolean | Promise<boolean>) => { askForTap?.(null); cancelWaiting = null; resolve(result); };
    cancelWaiting = () => answer(false);
    askForTap({
      fileName,
      // Called straight from the tap, so iOS lets the sheet open.
      save: () => answer(share().then(() => true, (error) => {
        // expected: an earlier sheet is in the way, once; anything else goes on to the caller, which reports it
        if (!again(error)) throw error;
        return shareOnNextTap(fileName, share, again);
      })),
      cancel: () => answer(false),
    });
  });
}

/** Opens the share sheet on the file; true once the person sent or saved it, false when
 * they closed the sheet or iOS showed the file over the page instead, where nothing says whether it was saved. */
export async function saveThroughSheet(blob: Blob, name: string): Promise<boolean> {
  if (performance.now() - openedAt < DOUBLE_TAP_MS) return false;
  openedAt = performance.now();
  const files = [sheetFile(blob, name)];
  const share = () => navigator.share({ files });
  const report = (error: unknown) => reportError('pdf_tool_run', new ShareRefused(error, files), 'save_through_sheet');
  /* One more tap for a sheet in the way. Only one: if iOS never lets the earlier sheet go, no tap will open another,
     and the file over the page is then the only file there is. */
  let askedWhileBusy = false;
  const askAboutBusy = (error: unknown) => {
    if (!sheetIsBusy(error) || askedWhileBusy) return false;
    askedWhileBusy = true;
    report(error);
    return true;
  };
  try {
    try {
      await share();
      return true;
    } catch (error) {
      // expected: the person closed the sheet
      if (isAbortError(error)) return false;
      // expected: the tap that asked for the file is too old by now, or an earlier sheet is in the way; any other error is reported below
      const tooOld = (error as Error | undefined)?.name === 'NotAllowedError';
      if (!askForTap || !(tooOld || askAboutBusy(error))) throw error;
    }
    return await shareOnNextTap(name, share, askAboutBusy);
  } catch (error) {
    // expected: the person closed the sheet
    if (isAbortError(error)) return false;
    report(error);
    openOverPage(blob, name);
    return false;
  } finally {
    openedAt = -Infinity;
  }
}

/** The link whose file was just taken: its click now goes to the tool, not to iOS. */
let taken: HTMLAnchorElement | null = null;

function onLinkTap(event: MouseEvent): void {
  const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[download]') : null;
  const blob = link && linked.get(link.href);
  if (!link || !blob) return;
  if (link === taken) { event.preventDefault(); return; }
  if (!savesThroughSheet(blob, link.download)) return;
  event.preventDefault();
  event.stopPropagation();
  void saveThroughSheet(blob, link.download).then((saved) => { // reason: saveThroughSheet reports its own failure
    if (!saved || !link.isConnected) return;
    taken = link;
    try { link.click(); } finally { taken = null; }
  });
}
