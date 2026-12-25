import { useLayoutEffect, useRef } from 'preact/hooks';
import type { JSX } from 'preact';
import elementStyles from '#editor-ui/EditorElement.module.css';
import { caretX, type Extent } from '../../lib/caretPosition.ts';

/** How far past its field's edge the end of a scrolled line can land. */
const EDGE_PX = 3;

/** The painted extent of `text`'s characters from `start` to `end`. */
function extent(text: Text, start: number, end: number): Extent {
  const range = document.createRange();
  range.setStart(text, start);
  range.setEnd(text, end);
  // WebKit can add an empty rect for the neighbouring run where the direction turns.
  const rects = [...range.getClientRects()];
  const painted = rects.filter((rect) => rect.width > 0);
  const kept = painted.length ? painted : rects;
  return {
    left: Math.min(...kept.map((rect) => rect.left)),
    right: Math.max(...kept.map((rect) => rect.right)),
  };
}

interface TextCaretProps {
  field: { readonly current: HTMLInputElement | HTMLTextAreaElement | null };
  /** The caret's offset in `text` (useFieldCaret's `textCaret`); null draws nothing. */
  offset: number | null;
  text: string;
  direction: 'ltr' | 'rtl';
  className: string;
  style: JSX.CSSProperties;
}

/**
 * The text caret, drawn by us (PDK-130): the browser draws its own as tall as
 * the font's line metrics, up to twice the text line in some faces, so it ran
 * out of the field above and below, and CSS cannot set its height. This one is
 * one text line tall, and drawn only for those faces (caretOutgrowsLine).
 *
 * It lies over `field` with the same text, font, padding and alignment, unseen,
 * and reads the caret's place from that copy. The real input keeps the focus,
 * the selection, the loupe and the typing; only its own caret is hidden, by the
 * `data-own-caret` its owner sets. `className` and `style` give the copy the
 * field's box; the caret goes in as cosmetic layout, never through state.
 */
export default function TextCaret({ offset, ...rest }: TextCaretProps) {
  return offset === null ? null : <DrawnCaret offset={offset} {...rest} />;
}

function DrawnCaret({ field, offset, text, direction, className, style }: TextCaretProps & { offset: number }) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const textRef = useRef<HTMLSpanElement | null>(null);
  const caretRef = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const place = () => {
      const box = boxRef.current;
      const copy = textRef.current?.firstChild as Text | null | undefined;
      const caret = caretRef.current;
      // jsdom has no text layout at all.
      if (!box || !copy || !caret || !Range.prototype.getClientRects) return;
      const at = Math.min(offset, text.length);
      const lineStart = text.slice(0, at).lastIndexOf('\n') + 1;
      const nextBreak = text.indexOf('\n', at);
      const lineEnd = nextBreak < 0 ? text.length : nextBreak;
      const boxRect = box.getBoundingClientRect();
      const x = caretX({
        line: text.slice(lineStart, lineEnd),
        offset: at - lineStart,
        direction,
        extentOf: (start, end) => extent(copy, lineStart + start, lineStart + end),
        // An empty line still has its own break, or the zero-width space, to stand on.
        lineExtent: extent(copy, lineStart, Math.max(lineEnd, lineStart + 1)),
      }) - boxRect.left - (field.current?.scrollLeft ?? 0);
      // The end of a line that fills its field lands on the field's edge: the caret keeps inside it, as the browser's does.
      caret.style.left = `${Math.max(0, Math.min(x, boxRect.width - caret.getBoundingClientRect().width))}px`;
      caret.style.marginTop = `${(text.slice(0, lineStart).split('\n').length - 1) * 1.05}em`;
      // A text longer than its field scrolls inside it, and so does the caret.
      caret.style.visibility = x < -EDGE_PX || x > boxRect.width + EDGE_PX ? 'hidden' : '';
    };
    place();
    // The copy's own box moves the text too: a tight cell's padding, which TextNode.tsx sets after this
    // runs, the page's width, and a corner drag.
    const observer = new ResizeObserver(place);
    if (boxRef.current) observer.observe(boxRef.current);
    const input = field.current;
    input?.addEventListener('scroll', place);
    // A face picked for this text can arrive after it was first drawn.
    document.fonts?.addEventListener('loadingdone', place);
    return () => {
      observer.disconnect();
      input?.removeEventListener('scroll', place);
      document.fonts?.removeEventListener('loadingdone', place);
    };
  });

  // Something to stand on where the last line is empty, and only there: after a letter, iOS reports the
  // letter's end about 2px short of where it draws it (iPhone simulator, iOS 27.2).
  const emptyLastLine = text === '' || text.endsWith('\n');

  return (
    <div ref={boxRef} aria-hidden="true" dir={direction} className={`${elementStyles['text-caret-copy']} ${className}`} style={style}>
      {/* Keyed by where it is, so it starts its blink again, visible, at every move, as the platform's does. */}
      <i key={`${offset}:${text.length}`} ref={caretRef} className={elementStyles['text-caret']} data-text-part="caret" />
      <span ref={textRef}>{emptyLastLine ? `${text}\u200B` : text}</span>
    </div>
  );
}
