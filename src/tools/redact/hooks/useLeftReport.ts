import { useEffect, useRef } from 'preact/hooks';
import { sendTogether } from '#lib/telemetry/analyticsSink.ts';
import { reportLeft } from '#lib/telemetry/productAnalytics.ts';
import { LEFT_STEPS, type LeftStep, type MarkKind } from '#lib/telemetry/usageEventSchema.ts';
import { markBand, stayBand } from '../lib/leftBands.ts';
import type { RedactElement } from '../lib/redactElements.ts';
import { workAhead } from '../lib/workAhead.ts';
import { KIND_OF } from '../lib/usedMarks.ts';
import type { RedactState } from '../state/redactState.ts';

/** Kept low so that leaving and coming back never uses up the page's events. */
const MAX_REPORTS = 10;

/** The step this file is at now, the furthest first. Pure. */
function stepNow({ document: { status }, edits, tool, asking, save }: RedactState): LeftStep {
  if (save.at === 'saved') return 'saved';
  if (save.at !== 'idle' && save.at !== 'cancelled') return 'pressed';
  if (asking) return 'asked';
  if (edits.elements.length) return 'marked';
  if (tool.activeStyle) return 'armed';
  return status === 'editing' ? 'opened' : 'chosen';
}

function kindOf(elements: readonly RedactElement[]): MarkKind | undefined {
  const [kind, ...others] = new Set(elements.map(({ type }) => KIND_OF[type]));
  return others.length ? 'mixed' : kind;
}

/**
 * PDK-280: says where the work on the file stood each time the page is hidden, when that changed since the last time.
 * A page being closed is hidden first, so this is also the last word on a file nobody downloaded.
 * `also` runs on every such change while a file is open, and what it reports goes in the same request.
 */
export default function useLeftReport(state: RedactState, also: () => void): void {
  const { file } = state.document;
  const { elements } = state.edits;
  const latest = useRef(elements);
  latest.current = elements;
  const other = useRef(also);
  other.current = also;
  const reached = useRef<{ file: File | null; step: LeftStep }>({ file: null, step: 'chosen' });
  const sent = useRef({ last: '', count: 0 });

  // A new file starts over; the furthest step stays through an undo or an edit after a save.
  const step = stepNow(state);
  if (reached.current.file !== file) {
    reached.current = { file, step };
    sent.current.last = '';
  }
  else if (LEFT_STEPS.indexOf(step) > LEFT_STEPS.indexOf(reached.current.step)) reached.current.step = step;

  useEffect(() => {
    if (!file) return undefined;
    let seenMs = 0;
    let shownAt = document.visibilityState === 'hidden' ? null : performance.now();
    const tell = () => {
      if (document.visibilityState !== 'hidden') {
        shownAt ??= performance.now();
        return;
      }
      if (shownAt !== null) seenMs += performance.now() - shownAt;
      shownAt = null;
      const kind = kindOf(latest.current);
      const left = { reached: reached.current.step, marks: markBand(latest.current.length), ...(kind ? { kind } : {}), stay: stayBand(seenMs), ...workAhead() };
      const said = JSON.stringify(left);
      if (said === sent.current.last || sent.current.count >= MAX_REPORTS) return;
      sent.current = { last: said, count: sent.current.count + 1 };
      reportLeft('redact', left);
    };
    const onVisibility = () => sendTogether(() => {
      tell();
      other.current();
    });
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [file]);
}
