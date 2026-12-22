import { isIOSSafari, type NavigatorPlatformInfo } from '../app/platform.ts';

/** The blob a download link should point at. Safari on an iPhone or iPad opens an `application/pdf` link over the
 * tool; typed as plain bytes, it asks to download and the page stays (PDK-200). Pictures and ZIPs already do.
 * Only Safari was measured. A page opened inside another app (WhatsApp, Instagram) may have no downloads at all,
 * and there showing the PDF is the only way the person gets it. */
export function downloadableBlob(
  blob: Blob,
  nav: NavigatorPlatformInfo | undefined = typeof navigator === 'undefined' ? undefined : navigator,
): Blob {
  if (blob.type.split(';')[0] !== 'application/pdf' || !isIOSSafari(nav)) return blob;
  return blob.slice(0, blob.size, 'application/octet-stream');
}
