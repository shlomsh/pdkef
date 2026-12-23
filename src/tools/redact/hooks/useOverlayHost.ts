import { useEffect, useState } from 'preact/hooks';
import { overlayHost } from '#editor-ui/whiteout/overlayHost.ts';

/** The element to portal into: see overlayHost. Re-read on each render and on fullscreenchange. */
export default function useOverlayHost(): HTMLElement {
  const [, bump] = useState(0);
  useEffect(() => {
    const onChange = () => bump((n) => n + 1);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  return overlayHost();
}
