import { useLayoutEffect, useState } from 'preact/hooks';
import type { RefObject } from 'preact';

// A long output name is cut in the middle at rest so its end stays visible
// (the "(final) (3)" that tells two merges apart); see OutputName.tsx. What is
// shown is one string, head + ellipsis + tail, so the browser orders a mix of
// Hebrew, Latin and digits as one paragraph. Editing shows the full name.

interface NameCut {
  head: string;
  /** Empty when the whole name is the head. */
  tail: string;
}

const ELLIPSIS = '…';
const TAIL_LENGTH = 20;
/** The head is worth this much before the tail gets all of its 20. */
const HEAD_LENGTH = 6;

const isLowSurrogate = (unit: number) => unit >= 0xdc00 && unit <= 0xdfff;
const startsWithMark = (name: string, at: number) => /^\p{M}/u.test(name.slice(at, at + 2));

/** `at`, or the start of the character it falls inside: a surrogate pair, or a letter with its marks. */
function characterStart(name: string, at: number): number {
  let start = at;
  while (start > 0 && (isLowSurrogate(name.charCodeAt(start)) || startsWithMark(name, start))) start--;
  return start;
}

/** The cut that keeps about `keep` characters; no space is left beside the ellipsis. */
function cutKeeping(name: string, keep: number): NameCut {
  const tailLength = Math.min(TAIL_LENGTH, Math.ceil((keep * TAIL_LENGTH) / (TAIL_LENGTH + HEAD_LENGTH)));
  let tailStart = characterStart(name, name.length - tailLength);
  while (tailStart < name.length - 1 && /\s/.test(name[tailStart])) tailStart++;
  const head = name.slice(0, characterStart(name, keep - tailLength)).trimEnd();
  return { head, tail: name.slice(tailStart) };
}

const isRtlLetter = (letter = '') => /[\p{Script=Hebrew}\p{Script=Arabic}]/u.test(letter);

/**
 * The ellipsis, in the tail's direction. Between two directions a bare one takes the paragraph's and lands at the
 * tail's far end, so an invisible mark (U+200F, U+200E) holds it beside the letters that are missing.
 */
function ellipsisFor({ head, tail }: NameCut): string {
  const first = tail.match(/\p{L}/u)?.[0];
  if (!first || isRtlLetter(first) === isRtlLetter(head.match(/\p{L}/gu)?.pop())) return ELLIPSIS;
  return (isRtlLetter(first) ? '\u200f' : '\u200e') + ELLIPSIS;
}

/** The text on screen for a cut. */
export function cutNameText(cut: NameCut): string {
  return cut.tail ? cut.head + ellipsisFor(cut) + cut.tail : cut.head;
}

/**
 * The whole name if it fits, else the longest cut that does (the last character alone when none does).
 * @testSeam
 */
export function cutNameToFit(name: string, fits: (text: string) => boolean): NameCut {
  if (!name || fits(name)) return { head: name, tail: '' };
  let best = cutKeeping(name, 1);
  let low = 2;
  let high = name.length - 1;
  while (low <= high) {
    const keep = (low + high) >> 1;
    const cut = cutKeeping(name, keep);
    if (fits(cutNameText(cut))) {
      best = cut;
      low = keep + 1;
    } else {
      high = keep - 1;
    }
  }
  return best;
}

/** An offset in the text on screen, as an offset in the full name. */
export function fullNameOffset(name: string, cut: NameCut, offset: number): number {
  const { head, tail } = cut;
  if (!tail || offset <= head.length) return offset;
  const intoTail = Math.max(0, offset - head.length - ellipsisFor(cut).length);
  return name.length - tail.length + intoTail;
}

interface FittedCut extends NameCut {
  name: string;
  /** The file name's width uncut, in px. */
  fullWidth: number;
}

const widthOf = (el: Element) => el.getBoundingClientRect().width;
/** Box and text widths round apart by less than this. */
const ROUNDING = 0.5;

/** Measures `name` in its line (the prefix, the name, the extension). Null: it fits, or it wraps. */
function fitCut(line: HTMLElement, nameEl: HTMLElement, name: string, probeClass: string): FittedCut | null {
  if (getComputedStyle(line).display === 'inline') return null;
  const lineWidth = widthOf(line);
  let around = 0;
  for (const part of line.children) if (part !== nameEl) around += widthOf(part);
  const probe = line.ownerDocument.createElement('span');
  probe.className = probeClass;
  line.appendChild(probe);
  const measure = (text: string) => {
    probe.textContent = text;
    return widthOf(probe);
  };
  const room = lineWidth - around + ROUNDING;
  const cut = cutNameToFit(name, (text) => measure(text) <= room);
  const fitted = cut.tail ? { ...cut, name, fullWidth: around + measure(name) } : null;
  probe.remove();
  return fitted;
}

/**
 * The cut to show at rest, or null for the whole name. The owner gives the line
 * `fullWidth` as its width while it is cut: the line then takes the room the
 * whole name would, whatever is shown, so its own size tells when to fit again
 * and fitting never changes that size.
 */
export function useNameCut(
  lineRef: RefObject<HTMLElement>, nameRef: RefObject<HTMLElement>, name: string, editing: boolean, probeClass: string,
): FittedCut | null {
  const [cut, setCut] = useState<FittedCut | null>(null);
  useLayoutEffect(() => {
    const line = lineRef.current;
    if (!line || editing) return undefined;
    let live = true;
    const fit = () => {
      const nameEl = nameRef.current;
      // A hidden line measures nothing; the observer reports it when it shows.
      if (!live || !nameEl || widthOf(line) === 0) return;
      const next = fitCut(line, nameEl, name, probeClass);
      setCut((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next));
    };
    fit();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    observer?.observe(line);
    void document.fonts?.ready.then(fit); // reason: `ready` never rejects
    return () => {
      live = false;
      observer?.disconnect();
    };
  }, [lineRef, nameRef, name, editing, probeClass]);
  return !editing && cut?.name === name ? cut : null;
}
