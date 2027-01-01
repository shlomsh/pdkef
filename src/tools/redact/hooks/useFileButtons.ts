import { useEffect, useRef, useState } from 'preact/hooks';
import { fileButtons, type FileButtons } from '../lib/fileButtons.ts';
import type { PlainAction } from '../lib/plainActions.ts';

/**
 * This browser's two buttons about the whole file, said once for each file that opens (`opened`), so that everyone who could
 * press them is counted, unless they were asked for by address. Today's until they are known, a few milliseconds after the page is ready and long before a file is open.
 */
export default function useFileButtons(opened: File | null, onDone: (did: PlainAction) => void): FileButtons {
  const [given, setGiven] = useState<Awaited<ReturnType<typeof fileButtons>> | null>(null);
  const seen = useRef<File | null>(null);
  useEffect(() => { void fileButtons().then(setGiven); /* reason: it resolves without an id too */ }, []);
  useEffect(() => {
    if (!opened || !given?.counted || seen.current === opened) return;
    seen.current = opened;
    onDone({ action: 'see_file_buttons', buttons: given.version });
  }, [opened, given]);
  return given?.version ?? 'replace_clear';
}
