import { useEffect, useRef } from 'preact/hooks';
import { sourceIdForBytes } from '#lib/drafts/draftStore.ts';
import { reportTrail, trailIds, type TrailIds, type TrailStage } from '../lib/documentTrail.ts';
import { acceptedSource } from '#lib/handoff/fileArrival.ts';
import { pageVisit } from '#lib/telemetry/visitRecency.ts';
import { emptiedBy, type TakenBack } from '../lib/emptied.ts';
import { markBand, stayBand } from '../lib/leftBands.ts';
import { placedCount, usedMarks } from '../lib/usedMarks.ts';
import type { WordsBand } from '../lib/wordsBand.ts';
import type { RedactState } from '../state/redactState.ts';

/** Kept low so that switching tabs all day never uses up the page's events; the time still goes out with the finish. */
const MAX_LEFT = 10;

/** One document in front of the person: its ids, what was said of it in this page load, and the time in view not yet said. */
interface Trail {
  file: File;
  ids: TrailIds;
  context: Parameters<typeof reportTrail>[2];
  said: Set<string>;
}

/**
 * PDK-281: reports each step of the open document once per page load, under an id the same file has on every visit.
 * `onKept` is to be called once the file is stored on the device, when its fingerprint is already made: nothing is read or
 * hashed twice for this, and nothing waits for it. `onRead` is to be called when the open file's text has been read, which
 * the note under a first mark or Find asks for. `onVisibility` is to be called when the page is hidden or shown.
 */
export default function useDocumentTrail({ document: { file }, edits, save }: RedactState): { onKept: (bytes: ArrayBuffer) => void; onRead: (words: WordsBand) => void; onVisibility: () => void } {
  const { elements } = edits;
  const now = useRef({ file, elements, at: save.at });
  now.current = { file, elements, at: save.at };
  const trail = useRef<Trail | null>(null);
  /** What was said of each document in this page load, so going back to one says nothing twice. */
  const said = useRef(new Map<string, Set<string>>());
  /**
   * The work on the open file as last drawn: a new file has replaced it by the time the old one is left. With it, the most
   * marks there were at one time, and how and when (in view) the last one went.
   */
  const work = useRef({ file, edits, most: 0, by: null as TakenBack['emptied'] | null, at: 0 });
  /** What the text of a file read as, kept until its ids are made. */
  const read = useRef<{ file: File | null; words: WordsBand } | null>(null);
  const seen = useRef({ ms: 0, since: null as number | null, left: 0, told: 0 });
  /** What the open file does when the page is hidden or shown. */
  const visibility = useRef<(() => void) | null>(null);

  /** Milliseconds in view since the file was opened. */
  const inView = () => {
    const { told, ms, since } = seen.current;
    return told + ms + (since === null ? 0 : performance.now() - since);
  };
  /** Seconds in view since the last report, and starts counting again. */
  const takeSeen = () => {
    const clock = seen.current;
    const t = performance.now();
    if (clock.since !== null) clock.ms += t - clock.since;
    if (clock.since !== null) clock.since = t;
    const seconds = clock.ms / 1000;
    clock.told += clock.ms;
    clock.ms = 0;
    return seconds;
  };
  const say = (key: string, step: () => TrailStage) => {
    const { current } = trail;
    if (!current || current.said.has(key)) return;
    current.said.add(key);
    reportTrail(current.ids, step(), current.context);
  };
  /** Says every step the document has reached and that was not said yet. */
  const catchUp = () => {
    const { file: open, elements: marks, at } = now.current;
    if (!trail.current || trail.current.file !== open) return;
    say('opened', () => ({ stage: 'opened' }));
    for (const { kind, way, repeated } of usedMarks(marks)) {
      say(`used ${kind} ${way} ${repeated}`, () => ({ stage: 'used', kind, ...(way ? { way } : {}), ...(repeated ? { repeated: true as const } : {}) }));
    }
    const { current: text } = read;
    if (text?.file === open) say('read', () => ({ stage: 'read', words: text.words }));
    if (at !== 'idle' && at !== 'cancelled') say('pressed', () => ({ stage: 'pressed' }));
    if (at === 'saved') say('finished', () => ({ stage: 'finished', seen: takeSeen() }));
  };

  /** The page was hidden, or another file took this one's place, before a copy was made. */
  const sayLeft = (left: File) => {
    const { current } = trail;
    const clock = seen.current;
    if (!current || current.file !== left || current.said.has('finished') || clock.left >= MAX_LEFT) return;
    clock.left += 1;
    const { edits: { elements: marks }, most, by, at } = work.current;
    const back = by && !marks.length ? { emptied: by, had: markBand(most), empty_for: stayBand(inView() - at) } : undefined;
    reportTrail(current.ids, { stage: 'left', seen: takeSeen(), marks: markBand(placedCount(marks)), back }, current.context);
  };

  // Read before any file is stored: a stored one reads as an earlier visit.
  useEffect(() => { pageVisit(); }, []);

  // The clock of the open file runs while the page is in view, and stops being told once a copy is made.
  useEffect(() => {
    if (!file) return undefined;
    const visible = () => document.visibilityState !== 'hidden';
    seen.current = { ms: 0, since: visible() ? performance.now() : null, left: 0, told: 0 };
    visibility.current = () => {
      const clock = seen.current;
      if (visible()) {
        clock.since ??= performance.now();
        return;
      }
      if (clock.since !== null) clock.ms += performance.now() - clock.since;
      clock.since = null;
      sayLeft(file);
    };
    return () => {
      visibility.current = null;
      if (seen.current.since !== null) sayLeft(file); // hidden, it was said already
    };
  }, [file]);

  useEffect(() => {
    const last = work.current;
    if (last.file !== file) work.current = { file, edits, most: placedCount(elements), by: null, at: 0 };
    else if (last.edits !== edits) {
      const by = emptiedBy(last.edits, edits);
      work.current = { file, edits, most: Math.max(last.most, placedCount(elements)), by: by ?? last.by, at: by ? inView() : last.at };
    }
    catchUp();
  }, [file, edits, save.at]);

  const follow = async (bytes: ArrayBuffer) => {
    const { file: opening } = now.current;
    // expected: the bytes cannot be hashed (reported in draftSourceId.ts), nothing is counted
    const fingerprint = await sourceIdForBytes(bytes).catch(() => null);
    const ids = fingerprint && await trailIds(fingerprint);
    if (!opening || !ids || opening !== now.current.file) return;
    if (!said.current.has(ids.document)) said.current.set(ids.document, new Set());
    trail.current = { file: opening, ids, context: { source: acceptedSource(), since: pageVisit()?.since }, said: said.current.get(ids.document)! };
    catchUp();
  };
  return {
    onKept: (bytes) => { void follow(bytes); }, // reason: follow handles its own failures
    onRead: (words) => {
      read.current = { file: now.current.file, words };
      catchUp();
    },
    onVisibility: () => visibility.current?.(),
  };
}
