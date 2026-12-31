import type { PDFDocumentProxy } from 'pdfjs-dist';
import usePageLimit from '#editor-ui/pageWindow/usePageLimit.ts';
import HeavyFileOffer from '../components/HeavyFileOffer.tsx';
import ScanOffer from '../components/ScanOffer.tsx';
import type { HighlightMessages } from '../messages.ts';
import { useHeavyFileOffer } from './useHeavyFileOffer.ts';
import { useOpenScanOffer } from './useScanOffer.ts';

/**
 * The memory drawn pages may take on this device, and the card that floats over page 1. Two checks can ask for that place,
 * so one shows at a time: a file too heavy to read comes before a crooked one.
 */
export function usePageOneOffer({ pdfDocument, file, bytes, pages, opening, savedWork, edited, hasMarks, setAnnouncement, t }: {
  pdfDocument: PDFDocumentProxy | null;
  file: File | null;
  /** The file as it was opened, which is what another tool is handed. */
  bytes: () => ArrayBuffer | null;
  pages: number;
  opening: boolean;
  /** The file came back with marks the person made before; another tool would get it without them. */
  savedWork: boolean;
  /** The person has changed something since the file opened. */
  edited: boolean;
  hasMarks: boolean;
  setAnnouncement: (message: string) => void;
  t: HighlightMessages;
}) {
  const { limit, killed } = usePageLimit({ tool: 'highlight', working: opening || !!pdfDocument, bytes: file?.size, pages });
  const heavy = useHeavyFileOffer({ file, bytes, pages, limitBytes: limit, killed, edited: edited || savedWork, onOffer: (verdict) => setAnnouncement(t.heavyOffer[verdict].title) });
  const scan = useOpenScanOffer(pdfDocument, { file, bytes, hasMarks, onOffer: (verdict) => { if (!heavy.verdict) setAnnouncement(t.scanOffer[verdict].title); } });
  const offer = heavy.verdict
    ? <HeavyFileOffer verdict={heavy.verdict} pages={pages} busy={heavy.busy} failed={heavy.failed} onAccept={heavy.accept} onKeepAsIs={heavy.keepAsIs} />
    : scan.verdict && <ScanOffer verdict={scan.verdict} busy={scan.busy} failed={scan.failed} onStraighten={scan.straighten} onKeepAsIs={scan.keepAsIs} />;
  return { pageLimit: limit, offer, checked: scan.checked };
}
