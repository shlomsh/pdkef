import { useMemo, useState } from 'preact/hooks';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { countPagesWithoutText } from '../lib/find/countPagesWithoutText.ts';
import { findMatches, hiddenBy } from '../lib/find/findMatches.ts';
import { PRESET_FINDERS, termFinder } from '../lib/find/finders.ts';
import type { FindMatch, PresetKey } from '../lib/find/types.ts';
import type { MeasureText } from '../lib/find/matchBoxes.ts';
import { isCover, type RedactElement } from '../lib/redactElements.ts';
import usePageTexts from './usePageTexts.ts';
import type { FindSummary } from '../components/FindBar.tsx';

const NO_MATCHES: FindMatch[] = [];

/** A sans-serif measurement, to split one text item's advance between its
 * letters more closely than an equal share each. Since RED-15 this is only
 * the fallback for an item whose glyphs could not be mapped (matchBoxes boxes
 * the rest on their real glyphs); the PDF's own font is not available here,
 * so the cut-edge padding in matchBoxes covers the difference. */
function createMeasure(): MeasureText | undefined {
  const context = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  if (!context) return undefined;
  context.font = '100px sans-serif';
  const cache = new Map<string, number>();
  return (text) => {
    let width = cache.get(text);
    if (width === undefined) {
      width = context.measureText(text).width;
      cache.set(text, width);
    }
    return width;
  };
}

/**
 * RED-02: the find panel's state. Text is read only once the panel first
 * opens, or once `readText` asks for it (the note under a new box, PDK-227).
 * A match that a box or brush stroke among `elements` hides shows as done, and "Redact all" skips it. One that still
 * shows in part stays on the list, also where the note under a box takes that box as the answer (placeState.ts).
 */
export default function useFind(pdfDocument: PDFDocumentProxy | null, numPages: number, elements: readonly RedactElement[], readText = false) {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState('');
  const [preset, setPreset] = useState<PresetKey | null>(null);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const texts = usePageTexts(pdfDocument, numPages, open || readText);

  const measure = useMemo(createMeasure, []);
  const finder = useMemo(() => (preset ? PRESET_FINDERS[preset] : termFinder(term)), [preset, term]);
  const matches = useMemo(
    () => (open ? findMatches(texts.pages, finder, measure) : NO_MATCHES),
    [open, texts.pages, finder, measure],
  );
  const pagesWithoutText = useMemo(() => countPagesWithoutText(texts.pages), [texts.pages]);
  const isHidden = useMemo(() => hiddenBy(texts.pages, measure), [texts.pages, measure]);
  const coveredIds = useMemo(() => {
    const covers = elements.filter(isCover);
    return new Set(matches.filter((match) => isHidden(match, covers)).map((match) => match.id));
  }, [matches, elements, isHidden]);

  const currentIndex = Math.max(0, matches.findIndex((match) => match.id === currentId));
  const current = matches[currentIndex] ?? null;
  const openMatches = matches.filter((match) => !coveredIds.has(match.id));

  const step = (delta: number) => {
    if (matches.length === 0) return;
    setCurrentId(matches[(currentIndex + delta + matches.length) % matches.length].id);
  };

  /** The next match after the current one that is still open, for after a redaction. */
  const nextOpenAfter = (redacted: ReadonlySet<string>) => {
    for (let i = 1; i <= matches.length; i += 1) {
      const match = matches[(currentIndex + i) % matches.length];
      if (!coveredIds.has(match.id) && !redacted.has(match.id)) return match.id;
    }
    return current?.id ?? null;
  };

  const summary: FindSummary = {
    open: openMatches.length,
    covered: coveredIds.size,
    position: current ? currentIndex + 1 : 0,
    total: matches.length,
    pages: new Set(matches.map((match) => match.pageIndex)).size,
    reading: texts.status === 'reading' ? { done: texts.pages.length, of: numPages } : null,
    failed: texts.status === 'failed',
    currentCovered: current ? coveredIds.has(current.id) : false,
    numPages,
    pagesWithoutText,
  };

  const matchesOnPage = (pageIndex: number) => matches.filter((match) => match.pageIndex === pageIndex);

  return {
    open,
    setOpen,
    term,
    setTerm: (next: string) => { setTerm(next); setCurrentId(null); },
    preset,
    setPreset: (next: PresetKey | null) => { setPreset(next); setCurrentId(null); },
    current,
    currentId: current?.id ?? null,
    setCurrentId,
    openMatches,
    coveredIds,
    summary,
    next: () => step(1),
    prev: () => step(-1),
    nextOpenAfter,
    matchesOnPage,
    /** Every page's text, once all of it is read. */
    pages: texts.status === 'ready' ? texts.pages : null,
    /** The text measurement Find places its boxes with (RED-17 reuses it). */
    measure,
  };
}
