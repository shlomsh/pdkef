import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { sourceIdForBytes } from '#lib/drafts/draftSourceId.ts';
import { sendHandoff, unparkHandoff } from '#lib/handoff/sendHandoff.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { documentFailed, known } from '#lib/telemetry/failed.ts';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { ScanVerdict } from '../lib/enhance/scanCheck.ts';
import { claimScanOffer, isCrooked, type CrookedVerdict } from '../lib/enhance/scanOffer.ts';
import { useScanCheck } from './useScanCheck.ts';

interface ScanOfferInput {
  /** null while unknown; goes null when a new document opens. */
  verdict: ScanVerdict | null;
  file: File | null;
  bytes: () => ArrayBuffer | null;
  hasMarks: boolean;
  /** The line has just appeared, for the page's announcement. */
  onOffer?: (verdict: CrookedVerdict) => void;
}

/** localStorage can throw on access itself (blocked site data); this hands the claim a store that does so inside its own try. */
const safeStorage: Pick<Storage, 'getItem' | 'setItem'> = {
  getItem: (key) => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
};

/**
 * PE-07: offers Scan once, the first time a crooked scan opens, as long as nothing is marked yet.
 * The claim is spent even when marks hide the line, so that file has had its one offer.
 * @testSeam
 */
export function useScanOffer({ verdict, file, bytes, hasMarks, onOffer }: ScanOfferInput) {
  const [offered, setOffered] = useState<CrookedVerdict | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<false | 'error' | 'unavailable'>(false);
  const hasMarksRef = useRef(hasMarks);
  hasMarksRef.current = hasMarks;
  const bytesRef = useRef(bytes);
  bytesRef.current = bytes;
  const onOfferRef = useRef(onOffer);
  onOfferRef.current = onOffer;

  // The press that may still leave the page: backing out, marking or another file takes it back.
  const leaving = useRef<object | null>(null);

  useEffect(() => {
    leaving.current = null;
    setOffered(null);
    setBusy(false);
    setFailed(false);
    if (!isCrooked(verdict)) return;
    let live = true;
    const claim = async () => {
      const id = await sourceIdForBytes(bytesRef.current());
      if (!live || !id) return;
      // Asked before the claim, so a file that opens offline keeps its one offer for a time Scan can load.
      const { canOpenPage } = await import('#lib/handoff/pageAvailability.ts');
      if (!(await canOpenPage('/scan-to-pdf/', { save: false })) || !live) return;
      const first = claimScanOffer(id, safeStorage);
      if (!first || hasMarksRef.current) return;
      setOffered(verdict);
      onOfferRef.current?.(verdict);
    };
    claim().catch((err) => { if (live) reportError('pdf_tool_run', documentFailed('HighlightScanOffer', err, { bytes: known(bytesRef.current()?.byteLength), pages: 'unknown' }), 'scan_offer'); });
    return () => { live = false; };
  }, [verdict]);

  // A mark hides the line for good: the verdict effect is the only way back, and it does not rerun on undo.
  useEffect(() => { if (hasMarks) { leaving.current = null; setOffered(null); } }, [hasMarks]);
  useEffect(() => () => { leaving.current = null; }, []);

  const keepAsIs = useCallback(() => { leaving.current = null; setOffered(null); }, []);

  const straighten = useCallback(() => {
    const data = bytesRef.current();
    if (busy || !file || !data) return;
    setBusy(true);
    setFailed(false);
    const press = {};
    leaving.current = press;
    let takenBack = false;
    const proceed = () => !(takenBack = leaving.current !== press);
    // `save`: the card is all that is in flight, so Scan is downloaded whole before the page is left.
    sendHandoff('scan-to-pdf', { fileName: file.name, fileType: 'application/pdf', fileBytes: data, from: 'highlight-pdf' }, { save: true, proceed })
      // Back from Scan can restore this very page, so it must not come back stuck on busy.
      .then(async () => {
        // A newer press owns the card, and the parked file, from here.
        if (takenBack && !leaving.current) await unparkHandoff('scan-to-pdf');
        if (!leaving.current || leaving.current === press) setBusy(false);
      })
      .catch((error) => {
        if (leaving.current !== press) return; // expected: backed out, or another file's card is showing by now
        // expected: sendHandoff and the store report their own failures; the person just sees the quiet failure line
        setFailed((error as Error)?.name === 'HandoffPageUnavailable' ? 'unavailable' : 'error');
        setBusy(false);
      });
  }, [busy, file]);

  return { verdict: offered, busy, failed, straighten, keepAsIs };
}

/** The silent check on the open document, and what Highlight offers from its verdict. */
export function useOpenScanOffer(pdfDocument: PDFDocumentProxy | null, input: Omit<ScanOfferInput, 'verdict'>) {
  const checked = useScanCheck(pdfDocument, input.bytes);
  return { ...useScanOffer({ ...input, verdict: checked }), checked };
}
