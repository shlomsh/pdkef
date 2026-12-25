import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { isAbortError } from './abort.js';
import { downloadableBlob } from './downloadableBlob.ts';
import { downloadOnThisTap } from './onePerTap.ts';
import { reportError } from '../telemetry/errorReport.ts';
import { CodeError } from '../telemetry/diagnosedError.ts';

// A class of our own: the browser's NotAllowedError is a name reporting leaves out, and here it lost the share.
class ShareRefused extends CodeError {
  constructor(cause, files) {
    super('ShareRefused', 'the browser refused or failed to share the file', {
      asset: 'share',
      failed_with: cause?.name ?? 'unknown',
      files: files.length,
      bytes: files.reduce((sum, file) => sum + file.size, 0),
    }, { cause });
  }
}

function canShareFiles(files) {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return false;

  try {
    return typeof navigator.canShare !== 'function' || navigator.canShare({ files });
  } catch {
    // expected: feature detect, canShare unsupported means cannot share
    return false;
  }
}

/**
 * Reusable local-PDF sharing object.
 *
 * A PDF is generated asynchronously, while navigator.share() needs a fresh
 * tap. `prepare()` keeps the generated File and `sharePrepared()` opens the
 * native sheet from the user's next tap.
 */
export function usePdfShare() {
  const [canSharePdf, setCanSharePdf] = useState(false);
  const [preparedFiles, setPreparedFiles] = useState([]);

  useEffect(() => {
    if (typeof File === 'undefined') return;
    const probe = new File([''], 'document.pdf', { type: 'application/pdf' });
    setCanSharePdf(canShareFiles([probe]));
  }, []);

  const prepareFiles = useCallback((items) => {
    if (typeof File === 'undefined') return false;
    const files = items.map(({ blob, filename, type = blob.type || 'application/octet-stream' }) =>
      new File([blob], filename, { type }),
    );
    if (files.length === 0 || !canShareFiles(files)) return false;
    setPreparedFiles(files);
    return true;
  }, []);

  const prepare = useCallback((blob, filename, type = blob.type || 'application/pdf') =>
    prepareFiles([{ blob, filename, type }]), [prepareFiles]);

  const clearPrepared = useCallback(() => setPreparedFiles([]), []);

  const download = useCallback((blob, filename) => {
    const url = URL.createObjectURL(downloadableBlob(blob));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    downloadOnThisTap(() => link.click());
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, []);

  const downloadPrepared = useCallback(() => {
    if (preparedFiles.length !== 1) return false;
    download(preparedFiles[0], preparedFiles[0].name);
    return true;
  }, [download, preparedFiles]);

  const sharingRef = useRef(false);

  const sharePrepared = useCallback(async () => {
    if (preparedFiles.length === 0) return { status: 'unavailable' };
    // A fast double-click/double-tap on the Share button re-enters this
    // before the first navigator.share() call settles - there's no visible
    // feedback while the native share sheet is opening, so it's an easy
    // double-tap. Without this guard, macOS's "Copy" service ends up
    // writing the file to the pasteboard twice, and pasting produces two
    // identical files.
    if (sharingRef.current) return { status: 'unavailable' };
    sharingRef.current = true;

    try {
      // Files only. iOS Safari turns `title`/`text`/`url` into an extra item, so
      // Save to Files writes a stray "text" file beside the PDF (DEBT-60); the
      // sheet's preview row comes from the file itself.
      await navigator.share({ files: preparedFiles });
      return { status: 'shared' };
    } catch (error) {
      // expected: the person closed the share sheet
      if (isAbortError(error)) return { status: 'canceled', error };
      reportError('pdf_tool_run', new ShareRefused(error, preparedFiles), 'share_files');
      return { status: 'error', error };
    } finally {
      sharingRef.current = false;
    }
  }, [preparedFiles]);

  return {
    canSharePdf,
    shareReady: preparedFiles.length > 0,
    prepare,
    prepareFiles,
    clearPrepared,
    download,
    downloadPrepared,
    sharePrepared
  };
}
