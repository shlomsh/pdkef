import { useMemo, useState } from 'preact/hooks';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { countPagesWithoutText } from '../lib/find/countPagesWithoutText.ts';
import { findMatches, isCovered } from '../lib/find/findMatches.ts';
import { PRESET_FINDERS, termFinder } from '../lib/find/finders.ts';
import type { FindMatch, PercentBox, PresetKey } from '../lib/find/types.ts';
import type { MeasureText } from '../lib/find/matchBoxes.ts';
import usePageTexts from './usePageTexts.ts';
import type { FindRedactStyle, FindSummary } from '../components/FindBar.tsx';

type Cover = { pageIndex: number; type: string; left?: number; top?: number; width?: number; height?: number };

const isBox = (cover: Cover): cover is Cover & PercentBox => (
  cover.type !== 'delete'
  && [cover.left, cover.top, cover.width, cover.height].every((value) => typeof value === 'number')
);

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
 * `covers` are the document's redaction boxes, so a match already
 * under one shows as done and "Redact all" skips it.
 */
export default function useFind(pdfDocument: PDFDocumentProxy | null, numPages: number, covers: readonly Cover[], readText = false) {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState('');
  const [preset, setPreset] = useState<PresetKey | null>(null);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [redactStyle, setRedactStyle] = useState<FindRedactStyle>('blackout');
  const texts = usePageTexts(pdfDocument, numPages, open || readText);

  const measure = useMemo(createMeasure, []);
  const finder = useMemo(() => (preset ? PRESET_FINDERS[preset] : termFinder(term)), [preset, term]);
  const matches = useMemo(
    () => (open ? findMatches(texts.pages, finder, measure) : NO_MATCHES),
    [open, texts.pages, finder, measure],
  );
  const pagesWithoutText = useMemo(() => countPagesWithoutText(texts.pages), [texts.pages]);
  const coveredIds = useMemo(() => {
    const boxes = covers.filter(isBox);
    return new Set(matches.filter((match) => isCovered(match, boxes)).map((match) => match.id));
  }, [matches, covers]);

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
    redactStyle,
    setRedactStyle,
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
