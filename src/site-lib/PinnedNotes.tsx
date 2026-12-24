// SEO-57: approved notes pinned beside the rating (RatingBoard.astro). The notes are read once at build and
// arrive as props, so they are in the page's HTML and nothing is fetched. With none the board is the stars
// alone. Most notes are a vote with no words. They sit in columns that move sideways by native scrolling (PDK-223).
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { formatMessage } from '#lib/text/formatMessage.ts';
import { toolLabel } from '#lib/app/toolIds.ts';
import { noteDay } from '#lib/text/noteDay.ts';
import { withIslandBoundary } from '#lib/telemetry/IslandErrorBoundary.tsx';
import type { PinnedNote } from './pinnedNote';
import { IN_VIEW, openPlace, stripAim, stripEnds } from './notesStrip';
import styles from './PinnedNotes.module.css';

const STAR_PATH = 'M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-3-5.4 3 1.1-6L3.2 9.6l6.1-.8z';

const countryName = (code: string, locale: string) => {
  try {
    return new Intl.DisplayNames([locale], { type: 'region' }).of(code) ?? code;
  } catch {
    // expected: a code or locale this browser cannot name reads as the code
    return code;
  }
};

// English in every language: the region is a place name as the vote carried it (Latin script), and an approved
// note's hand-written place is English, so a localized country made the cards read in two formats.
const placeOf = (n: PinnedNote) => [n.region, countryName(n.country ?? '', 'en')].filter(Boolean).join(', ');

// The direction most of a comment's letters are written in, so "PDF" opening a Hebrew note does not turn it
// left to right. With no letters (emoji, "10/10") it follows the page.
const directionOf = (text: string) => {
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  if (!letters) return undefined;
  const rtl = text.match(/[\p{Script=Hebrew}\p{Script=Arabic}]/gu)?.length ?? 0;
  return rtl * 2 > letters ? 'rtl' : 'ltr';
};

interface Props {
  /** Already the notes for this page's tool, mixed. */
  notes: readonly PinnedNote[];
  byLine: string;
  /** A note's button, closed and open. */
  more: string;
  less: string;
  /** The names of the two arrows that move through the notes. */
  previous: string;
  next: string;
  locale?: string;
  /** The country codes the flag sprite carries; a note from any other shows no flag. */
  flags?: readonly string[];
  /** Where the sprite is served (`/flags/notes-<hash>.svg`, MEM-42); without one no flag is drawn. */
  spriteUrl?: string;
}

type Side = ReturnType<typeof openPlace>['side'];

/** A comment longer than this opens two columns wide on a wide screen: one column would outgrow the strip. */
const LONG_COMMENT = 240;

interface NoteProps {
  note: PinnedNote;
  byLine: string;
  more: string;
  less: string;
  locale: string;
  flags: readonly string[];
  spriteUrl?: string;
  open: boolean;
  /** The side of the view an open note sits on; it grows away from it. */
  side: Side;
  onToggle: () => void;
  /** A keyboard has reached the note. */
  onReach: () => void;
}

/** One paper. The whole paper is a button that lifts it over the board, larger: the handwriting is small, so every
 *  note opens, not only one whose words are cut. */
function Note({ note: n, byLine, more, less, locale, flags, spriteUrl, open, side, onToggle, onReach }: NoteProps) {
  const [before, after = ''] = byLine.split('{place}');
  const long = open && (n.comment?.length ?? 0) > LONG_COMMENT;
  const classes = [styles.note, n.comment ? styles.worded : '', open ? styles.open : '', long ? styles.long : ''].filter(Boolean).join(' ');
  return (
    <li class={classes} data-side={open ? side : undefined}>
      {n.comment && (
        <p dir={directionOf(n.comment)} class={open ? styles.comment : `${styles.comment} ${styles.folded}`}>
          {n.comment}
        </p>
      )}
      <div class={styles.foot}>
        <div class={styles.rate}>
          <svg class={styles.stars} viewBox="0 0 120 24" role="img" aria-label={`${n.stars} / 5`}>
            {[0, 1, 2, 3, 4].map((s) => (
              <path
                key={s}
                d={STAR_PATH}
                transform={`translate(${s * 24} 0)`}
                class={s < n.stars ? styles.on : styles.off}
                stroke-width="1.2"
                stroke-linejoin="round"
                aria-hidden="true"
              />
            ))}
          </svg>
          {n.day && (
            <time class={styles.when} dateTime={n.day}>
              {noteDay(n.day, locale)}
            </time>
          )}
        </div>
        <p class={styles.by}>
          {formatMessage(before, { tool: toolLabel(n.tool) })}
          <span class={styles.where}>
            {spriteUrl && n.country && flags.includes(n.country) && (
              <img
                class={styles.flag}
                src={`${spriteUrl}#${n.country}`}
                alt=""
                width="36"
                height="24"
                loading="lazy"
                onError={(e) => e.currentTarget.remove()}
              />
            )}
            {n.place ?? placeOf(n)}
          </span>
          {formatMessage(after, { tool: toolLabel(n.tool) })}
        </p>
      </div>
      <button
        type="button"
        class={styles.cover}
        aria-expanded={open}
        aria-label={open ? less : more}
        onClick={onToggle}
        // A press does not match `:focus-visible`, and scrolls (if at all) when it opens.
        onFocus={(e) => { if (!open && e.currentTarget.matches(':focus-visible')) onReach(); }}
      />
    </li>
  );
}

/** A small round button drawn with a chevron that points back, turned for the forward one. At its end it is
 *  `aria-disabled` rather than `disabled`, which would drop a keyboard's focus to the body. */
function Arrow({ label, forward, disabled, onClick }: { label: string; forward?: boolean; disabled: boolean; onClick: () => void }) {
  return (
    <button type="button" class={forward ? `${styles.arrow} ${styles.forward}` : styles.arrow} aria-label={label} title={label} aria-disabled={disabled} onClick={disabled ? undefined : onClick}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M14.5 6 8.5 12l6 6" />
      </svg>
    </button>
  );
}

/** Which way is onward: a right-to-left strip scrolls toward negative numbers. */
const inlineSign = (el: Element) => (getComputedStyle(el).direction === 'rtl' ? -1 : 1);

/** Where the arrows stand. Before anything is scrolled the strip is at its start, as the build rendered it. */
function useStripEnds(list: { current: HTMLUListElement | null }) {
  const [ends, setEnds] = useState({ start: true, end: false });
  const measure = useCallback(() => {
    const el = list.current;
    if (!el || !el.clientWidth) return;
    const next = stripEnds(el.scrollLeft, el.clientWidth, el.scrollWidth);
    setEnds((was) => (was.start === next.start && was.end === next.end ? was : next));
  }, []);
  useEffect(() => {
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [measure]);
  return { ends, measure };
}

/** Where the last scroll we asked for is heading, as a distance from the start, until the strip arrives or the
 *  person moves it: a second press steps from there, not from a position read in mid-flight. */
function useStripAim(list: { current: HTMLUListElement | null }) {
  const aim = useRef<number | null>(null);
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const forget = () => { aim.current = null; };
    const theirs = ['wheel', 'touchstart', 'focus'];
    for (const type of theirs) el.addEventListener(type, forget, { capture: true, passive: true });
    window.addEventListener('resize', forget);
    return () => {
      for (const type of theirs) el.removeEventListener(type, forget, { capture: true });
      window.removeEventListener('resize', forget);
    };
  }, []);
  const gone = (el: Element) => aim.current ?? Math.abs(el.scrollLeft);
  const headFor = (el: Element, to: number) => {
    aim.current = Math.min(el.scrollWidth - el.clientWidth, Math.max(0, to));
    el.scrollTo({ left: inlineSign(el) * aim.current });
  };
  const arrive = () => {
    const el = list.current;
    // Within a tilt: scroll snapping rests on a turned paper's box, some pixels off its column.
    if (el && aim.current !== null && Math.abs(Math.abs(el.scrollLeft) - aim.current) < 16) aim.current = null;
  };
  return { gone, headFor, arrive };
}

/** How long the notes rest before another column slides in. */
const REST_MS = 4000;

/** Whether the middle of the strip is on screen with nothing over it, such as the home page's next card. */
const inSight = (list: Element) => {
  const { left, top, width, height } = list.getBoundingClientRect();
  return list.contains(document.elementFromPoint(left + width / 2, top + height / 2));
};

/** A sideways swipe or wheel moves the notes; an up-and-down one is only on its way past them. */
const sideways = (x: number, y: number) => Math.abs(x) > 8 && Math.abs(x) > Math.abs(y);

/**
 * While someone only looks at the board, `slideOn` brings the next column in after each rest. It waits for a pointer
 * moving over the board, a finger or a keyboard on it, and an open note. It ends for good at the last column, or
 * once the person moves the notes: by a swipe or a wheel, seen here, or by an arrow, which calls what this returns.
 * It goes by what they do, never by where the strip is: its own scroll, snapping and a new window size move that too.
 */
function useSlideOnward(list: { current: HTMLUListElement | null }, slideOn: (el: HTMLUListElement) => void) {
  const over = useRef<AbortController | null>(null);
  const end = () => over.current?.abort();
  useEffect(() => {
    const el = list.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    // The arrows and the notes.
    const board = el.parentElement!;
    // In sight and left alone at the last look too, so the notes never move the moment they are reached.
    let watched = false;
    let finger: { x: number; y: number } | null = null;
    // Added up from one look to the next: a trackpad sends a gentle swipe as many small steps.
    let wheeled = { x: 0, y: 0 };
    const { signal } = (over.current = new AbortController());
    const on = <K extends keyof HTMLElementEventMap>(type: K, does: (e: HTMLElementEventMap[K]) => void) =>
      board.addEventListener(type, does, { passive: true, signal });
    // Safari sends a move of nothing when the notes slide under a pointer that lies still.
    on('pointermove', (e) => { if (e.movementX !== 0 || e.movementY !== 0) watched = false; });
    on('wheel', (e) => {
      // Shift turns a mouse's wheel sideways; some systems still report it as up and down.
      wheeled.x += e.shiftKey ? e.deltaX || e.deltaY : e.deltaX;
      wheeled.y += e.shiftKey ? 0 : e.deltaY;
      if (sideways(wheeled.x, wheeled.y)) end();
    });
    const at = (e: TouchEvent) => ({ x: e.changedTouches[0]!.clientX, y: e.changedTouches[0]!.clientY });
    on('touchstart', (e) => { finger = at(e); });
    on('touchmove', (e) => {
      const { x, y } = at(e);
      if (finger && sideways(x - finger.x, y - finger.y)) end();
    });
    const lift = () => { finger = null; watched = false; };
    on('touchend', lift);
    on('touchcancel', lift);
    const timer = setInterval(() => {
      if (stripEnds(el.scrollLeft, el.clientWidth, el.scrollWidth).end) return end();
      const free = !finger && !document.hidden && inSight(el) && !board.contains(document.activeElement) && !el.querySelector('[aria-expanded="true"]');
      if (free && watched) slideOn(el);
      watched = free;
      wheeled = { x: 0, y: 0 };
    }, REST_MS);
    signal.addEventListener('abort', () => clearInterval(timer));
    return end;
  }, []);
  return end;
}

/** The strip's room around the papers, and a column with its gap. */
function stripSize(list: HTMLUListElement, column: HTMLElement) {
  const css = getComputedStyle(list);
  const gap = parseFloat(css.columnGap) || 0;
  return { left: parseFloat(css.paddingLeft) || 0, right: parseFloat(css.paddingRight) || 0, gap, pitch: column.offsetWidth + gap };
}

/** How far to scroll to show all of a note, and the side it will sit on, with the strip at `at`. Layout
 *  positions (`offsetLeft`), so a paper's tilt or drop-in does not count as being out of view. */
function placeOpening(list: HTMLUListElement, note: HTMLElement, at: number) {
  const size = stripSize(list, note);
  const left = note.offsetLeft - list.offsetLeft - at;
  return openPlace(
    { left, right: left + note.offsetWidth },
    { left: size.left, right: list.clientWidth - size.right, pitch: size.pitch },
  );
}

function PinnedNotes({ notes, byLine, more, less, previous, next, locale = 'en', flags = [], spriteUrl }: Props) {
  const [openAt, setOpenAt] = useState(-1);
  const [side, setSide] = useState<Side>('center');
  const list = useRef<HTMLUListElement>(null);
  const { ends, measure } = useStripEnds(list);
  const { gone, headFor, arrive } = useStripAim(list);
  // One note open at a time; Escape or a press anywhere off it puts it back.
  useEffect(() => {
    if (openAt < 0) return;
    const close = () => setOpenAt(-1);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    const onPress = (e: PointerEvent) => {
      const opened = list.current?.children[openAt];
      if (!opened?.contains(e.target as Node)) close();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPress);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPress);
    };
  }, [openAt]);
  // Scrolls all of a note into view by whole columns, and says which side of the view it is then on.
  const bringIn = (el: HTMLUListElement, note: HTMLElement) => {
    const sign = inlineSign(el);
    const from = gone(el);
    const place = placeOpening(el, note, sign * from);
    if (place.shift) headFor(el, from + sign * place.shift);
    return place.side;
  };
  const toggle = (i: number) => {
    const el = list.current;
    const note = el?.children[i] as HTMLElement | undefined;
    if (openAt === i || !el || !note) return setOpenAt(-1);
    setSide(bringIn(el, note));
    setOpenAt(i);
  };
  const move = (onward: 1 | -1) => {
    endSlide();
    const el = list.current;
    if (!el) return;
    // The first two papers are a full column wide (every fourth is narrower); one of them is always closed,
    // and an open long note is two columns wide.
    const { left, right, gap, pitch } = stripSize(el, el.children[openAt === 0 ? 1 : 0] as HTMLElement);
    const strip = { width: el.clientWidth - left - right + gap, pitch, max: el.scrollWidth - el.clientWidth };
    headFor(el, stripAim(gone(el), strip, onward));
  };
  const endSlide = useSlideOnward(list, (el) => {
    const { pitch } = stripSize(el, el.children[0] as HTMLElement);
    headFor(el, stripAim(gone(el), { width: pitch, pitch, max: el.scrollWidth - el.clientWidth }, 1));
  });
  if (notes.length === 0) return null;
  return (
    <>
    {notes.length > IN_VIEW && (
      <div class={styles.nav} data-notes-nav>
        <Arrow label={previous} disabled={ends.start} onClick={() => move(-1)} />
        <Arrow label={next} forward disabled={ends.end} onClick={() => move(1)} />
      </div>
    )}
    <ul ref={list} class={openAt < 0 ? styles.list : `${styles.list} ${styles.lifted}`} onScroll={() => { measure(); arrive(); }}>
      {notes.map((n, i) => (
        <Note
          key={i}
          note={n}
          byLine={byLine}
          more={more}
          less={less}
          locale={locale}
          flags={flags}
          spriteUrl={spriteUrl}
          open={openAt === i}
          side={side}
          onToggle={() => toggle(i)}
          onReach={() => bringIn(list.current!, list.current!.children[i] as HTMLElement)}
        />
      ))}
    </ul>
    </>
  );
}

export default withIslandBoundary(PinnedNotes, 'PinnedNotes');
