import { useEffect, useRef, useState } from 'preact/hooks';
import type { FinishPhase } from '../lib/finishState.ts';

/**
 * RED-66: the toolbar Download finishes where the person is looking. It asks
 * for the strip under the sticky toolbar; the strip shows once the save lands,
 * is back with the new copy after Download again or Fix it, and goes with the
 * next edit, a failed save or the close button. The toolbar button says "Saved" for a moment after each of its own
 * clicks lands, never after a save started elsewhere.
 */
export default function useFinishStrip(finishPhase: FinishPhase, documentRevision: number) {
  const [stripOpen, setStripOpen] = useState(false);
  const [toolbarSaves, setToolbarSaves] = useState(0);
  const [downloadConfirmed, setDownloadConfirmed] = useState(false);
  const confirmedSaveRef = useRef(0);
  // Whether the save running, or about to, was started in the toolbar: its progress shows there.
  const [underToolbar, setUnderToolbar] = useState(false);
  // PDK-179: a held copy shows its hold in the strip; the wait before it (making, checking) shows the save's bar there.
  const showStrip = stripOpen && (finishPhase === 'saved' || finishPhase === 'held');
  // PDK-179: Fix it edits the document, which closes the strip; the strip follows the fix and comes
  // back with what it ends in, the fixed copy saved or held again.
  const followingFixRef = useRef(false);
  useEffect(() => {
    if (finishPhase !== 'exporting' && finishPhase !== 'checking') setUnderToolbar(false);
    if (finishPhase === 'empty' || finishPhase === 'cancelled') followingFixRef.current = false;
    if (followingFixRef.current && (finishPhase === 'saved' || finishPhase === 'held')) {
      followingFixRef.current = false;
      setStripOpen(true);
      return;
    }
    if (finishPhase === 'empty' || finishPhase === 'ready' || finishPhase === 'cancelled') setStripOpen(false);
  }, [finishPhase]);
  // The strip is about the copy of the document as it was, so it goes with an edit even if a save follows at once (Fix it).
  useEffect(() => setStripOpen(false), [documentRevision]);
  useEffect(() => {
    if (!stripOpen || finishPhase !== 'saved' || confirmedSaveRef.current === toolbarSaves) return;
    confirmedSaveRef.current = toolbarSaves;
    setDownloadConfirmed(true);
  }, [stripOpen, finishPhase, toolbarSaves]);
  useEffect(() => {
    if (!downloadConfirmed) return;
    const timer = setTimeout(() => setDownloadConfirmed(false), 2000);
    return () => clearTimeout(timer);
  }, [downloadConfirmed]);
  return {
    showStrip,
    downloadConfirmed,
    underToolbar: underToolbar || followingFixRef.current,
    /** Said by every press that may start a save: its progress shows where the person pressed. */
    startedIn: (place: 'toolbar' | 'page') => {
      followingFixRef.current = false;
      setUnderToolbar(place === 'toolbar');
    },
    closeStrip: () => setStripOpen(false),
    /** Fix it was pressed on a hold: if the strip shows it, the strip comes back with the result. */
    followFix: () => { followingFixRef.current = stripOpen; },
    /** The toolbar Download was pressed: ask for the strip and count the save. */
    startToolbarSave: () => {
      setStripOpen(true);
      setUnderToolbar(true);
      setToolbarSaves((n) => n + 1);
    },
  };
}
