import { useCallback, useState } from 'preact/hooks';

/** The text of a live region. A repeat of the same sentence must still be read out, so `announce`
 *  alternates a trailing no-break space; `setAnnouncement` writes the text as it is. */
export function useAnnouncer() {
  const [announcement, setAnnouncement] = useState('');
  const announce = useCallback((text: string) => {
    setAnnouncement((previous) => (previous === text ? `${text}\u00A0` : text));
  }, []);
  return { announcement, setAnnouncement, announce };
}
