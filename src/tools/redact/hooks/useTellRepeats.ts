import { useEffect } from 'preact/hooks';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import { repeatLines } from '../lib/checkHold.ts';
import type { RedactDetails } from './useRedactDetails.ts';

/**
 * PDK-204: a copy that went out with a repeat in plain sight says so where the person is looking, whichever button sent
 * it: the strip opens under the sticky toolbar, and the words follow what was just announced. Once per saved copy, so
 * a closed strip stays closed.
 */
export default function useTellRepeats({ repeats, announcement, setAnnouncement, openStrip }: {
  repeats: RedactDetails['repeats'];
  announcement: string;
  setAnnouncement: (message: string) => void;
  openStrip: () => void;
}) {
  const t = useRedactMessages();
  const telling = repeats !== null;
  useEffect(() => {
    if (!repeats) return;
    openStrip();
    setAnnouncement([announcement, ...repeatLines(repeats.found, t)].filter(Boolean).join(' '));
  }, [telling]);
}
