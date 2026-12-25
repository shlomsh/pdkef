import { isIOSHomeScreenApp, isIOSSafari, type NavigatorPlatformInfo } from '../app/platform.ts';

/** The blob a download link should point at. On an iPhone or iPad, Safari and PDkef opened from its Home Screen icon
 * open an `application/pdf` link over the tool; typed as plain bytes, it is offered as a download and the page stays
 * (PDK-200). Pictures and ZIPs already are. Other browsers there were not measured. A page opened inside another app
 * (WhatsApp, Instagram) may have no downloads at all, and there showing the PDF is the only way the person gets it. */
export function downloadableBlob(
  blob: Blob,
  nav: NavigatorPlatformInfo | undefined = typeof navigator === 'undefined' ? undefined : navigator,
): Blob {
  if (blob.type.split(';')[0] !== 'application/pdf' || !(isIOSSafari(nav) || isIOSHomeScreenApp(nav))) return blob;
  return blob.slice(0, blob.size, 'application/octet-stream');
}
