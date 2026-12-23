import { useEffect } from 'preact/hooks';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import { repeatLines } from '../lib/checkHold.ts';
import type { CheckResult } from '../lib/checkResult.ts';
import type { RedactDetails } from './useRedactDetails.ts';

/**
 * PDK-204: a copy that went out with a repeat in plain sight says so where the person is looking, whichever button sent
 * it: the strip opens under the sticky toolbar, and the words follow what was just announced. PDK-185: so does the count
 * of what else the check lists. Once per saved copy, so a closed strip stays closed.
 */
export default function useTellRepeats({ saved, cleaned, repeats, result, announcement, setAnnouncement, openStrip }: {
  saved: boolean;
  /** The line saying which file details Redact took out of the copy, if it did. */
  cleaned: string | null;
  repeats: RedactDetails['repeats'];
  result: CheckResult | null;
  announcement: string;
  setAnnouncement: (message: string) => void;
  openStrip: () => void;
}) {
  const t = useRedactMessages();
  useEffect(() => {
    if (!saved) return;
    if (repeats) openStrip();
    const lines = [...(cleaned ? [cleaned] : []), ...(repeats ? repeatLines(repeats.found, t) : []), ...(result?.kind === 'look' ? [result.text] : [])];
    if (lines.length > 0) setAnnouncement([announcement, ...lines].filter(Boolean).join(' '));
  }, [saved]);
}
