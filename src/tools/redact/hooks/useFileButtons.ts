import { useEffect, useRef } from 'preact/hooks';
import type { PlainAction } from '../lib/plainActions.ts';

/**
 * Says once for each file that opens (`opened`) that it has Next file and Erase file above it. Until 2027-01-01 the two were
 * Replace and Clear, so this tells from when each person could press the new ones.
 */
export default function useFileButtons(opened: File | null, onDone: (did: PlainAction) => void): void {
  const seen = useRef<File | null>(null);
  useEffect(() => {
    if (!opened || seen.current === opened) return;
    seen.current = opened;
    onDone({ action: 'see_file_buttons', buttons: 'open_erase' });
  }, [opened]);
}
