import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { sourceIdForBytes } from '#lib/drafts/draftSourceId.ts';
import { sendHandoff, unparkHandoff } from '#lib/handoff/sendHandoff.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { documentFailed, known } from '#lib/telemetry/failed.ts';
import { heavyFile, type HeavyVerdict } from '../lib/heavy/heavyFile.ts';

interface HeavyFileOfferInput {
  file: File | null;
  bytes: () => ArrayBuffer | null;
  /** 0 while unknown. */
  pages: number;
  limitBytes: number;
  killed: boolean;
  /** The person has marked something; the hand-off would carry the file without it. */
  edited: boolean;
  /** The card has just appeared, for the page's announcement. */
  onOffer?: (verdict: HeavyVerdict) => void;
}

const DISMISSED_KEY = 'pdkef:highlight:heavy-dismissed';
/** How many files are remembered as dismissed; the oldest fall off. */
const MAX_REMEMBERED = 200;

function dismissedIds(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(DISMISSED_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    // expected: unreadable JSON or blocked storage counts as nothing dismissed
    return [];
  }
}

function rememberDismissed(id: string): void {
  try {
    localStorage.setItem(DISMISSED_KEY, JSON.stringify([...dismissedIds().filter((other) => other !== id), id].slice(-MAX_REMEMBERED)));
  } catch {
    // expected: storage refused the write, so the file may be offered again
  }
}

/**
 * Suggests Compress or Split when a file is heavy for this device, until the person marks something or
 * says to keep it as it is. Only that "keep" is remembered: a file that got the tab killed is offered again.
 * @testSeam
 */
export function useHeavyFileOffer({ file, bytes, pages, limitBytes, killed, edited, onOffer }: HeavyFileOfferInput) {
  const [offered, setOffered] = useState<{ file: File; id: string; verdict: HeavyVerdict } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<false | 'error' | 'unavailable'>(false);
  const editedRef = useRef(edited);
  editedRef.current = edited;
  const bytesRef = useRef(bytes);
  bytesRef.current = bytes;
  const onOfferRef = useRef(onOffer);
  onOfferRef.current = onOffer;
  const announced = useRef<File | null>(null);

  // The press that may still leave the page: backing out, marking or another file takes it back.
  const leaving = useRef<object | null>(null);

  useEffect(() => {
    leaving.current = null;
    setOffered(null);
    setBusy(false);
    setFailed(false);
  }, [file]);

  useEffect(() => {
    const verdict = file ? heavyFile({ bytes: file.size, pages, limitBytes, killed }) : null;
    if (!file || !verdict) { setOffered(null); return; }
    let live = true;
    const ask = async () => {
      const id = await sourceIdForBytes(bytesRef.current());
      if (!live || !id || dismissedIds().includes(id)) return;
      const { canOpenPage } = await import('#lib/handoff/pageAvailability.ts');
      const targets = verdict === 'split' ? ['/split/'] : pages > 1 ? ['/compress/', '/split/'] : ['/compress/'];
      const open = await Promise.all(targets.map((path) => canOpenPage(path, { save: false })));
      if (!live || !open.every(Boolean) || editedRef.current) return;
      setOffered({ file, id, verdict });
      if (announced.current === file) return;
      announced.current = file;
      onOfferRef.current?.(verdict);
    };
    ask().catch((err) => { if (live) reportError('pdf_tool_run', documentFailed('HighlightHeavyOffer', err, { bytes: known(file.size), pages: known(pages) }), 'heavy_offer'); });
    return () => { live = false; };
  }, [file, pages, limitBytes, killed]);

  // A mark hides the card for good: the effect above does not rerun on undo.
  useEffect(() => { if (edited) { leaving.current = null; setOffered(null); setBusy(false); } }, [edited]);
  useEffect(() => () => { leaving.current = null; }, []);

  const shown = offered && offered.file === file ? offered : null;

  const keepAsIs = useCallback(() => {
    leaving.current = null;
    if (shown) rememberDismissed(shown.id);
    setOffered(null);
    setBusy(false);
  }, [shown]);

  const accept = useCallback((tool: HeavyVerdict) => {
    const data = bytesRef.current();
    if (busy || !file || !data) return;
    setBusy(true);
    setFailed(false);
    const press = {};
    leaving.current = press;
    let takenBack = false;
    const proceed = () => !(takenBack = leaving.current !== press);
    // `save`: the card is all that is in flight, so the target page is downloaded whole before this one is left.
    sendHandoff(tool, { fileName: file.name, fileType: 'application/pdf', fileBytes: data, from: 'highlight-pdf' }, { save: true, proceed })
      // Back from the other tool can restore this very page, so it must not come back stuck on busy.
      .then(async () => {
        // A newer press owns the card, and the parked file, from here.
        if (takenBack && !leaving.current) await unparkHandoff(tool);
        if (!leaving.current || leaving.current === press) setBusy(false);
      })
      .catch((error) => {
        if (leaving.current !== press) return; // expected: backed out, or another file is open by now
        // expected: sendHandoff and the store report their own failures; the person just sees the quiet failure line
        setFailed((error as Error)?.name === 'HandoffPageUnavailable' ? 'unavailable' : 'error');
        setBusy(false);
      });
  }, [busy, file]);

  return { verdict: shown?.verdict ?? null, busy, failed, accept, keepAsIs };
}
