import { useEffect, useState } from 'preact/hooks';
import { unsupportedBrowser, type UnsupportedBrowser } from '#lib/app/browserSupport.ts';

/**
 * Null on the server and on the first client render (no navigator to read),
 * so hydration matches. It is only shown once a file is added: an old
 * browser can still read the page, it is the PDF library that cannot run.
 */
export function useOldBrowser(): UnsupportedBrowser | null {
  const [oldBrowser, setOldBrowser] = useState<UnsupportedBrowser | null>(null);
  useEffect(() => {
    setOldBrowser(unsupportedBrowser(typeof navigator === 'undefined' ? undefined : navigator));
  }, []);
  return oldBrowser;
}
