/**
 * The question to someone who seems about to leave without a file: when it may be asked, and that it is asked once per browser.
 * Whether that person was only looking around or gave up is what the answer says; nothing here guesses it.
 */
import type { RedactState } from '../../state/redactState.ts';

export const LEAVING_ANSWERS = ['looking', 'did_not_work', 'need_else', 'later', 'got_it'] as const;
export type LeavingAnswer = (typeof LEAVING_ANSWERS)[number];

/** @testSeam */
export const ASKED_KEY = 'pdkef:leaving-asked';

/** Nothing is under way and no copy was made: the only time a question does not interrupt. Pure. */
export function mayAsk({ document: { file, status }, tool, save, asking }: RedactState): boolean {
  return file !== null && status === 'editing' && tool.activeStyle === null && asking === null && (save.at === 'idle' || save.at === 'cancelled');
}

/** True the first time in this browser, and never again. Where that cannot be kept nobody is asked, or they would be asked every time. */
export function claimAsk(): boolean {
  try {
    if (localStorage.getItem(ASKED_KEY)) return false;
    localStorage.setItem(ASKED_KEY, '1');
    return true;
  } catch {
    // expected: blocked storage, so nobody is asked
    return false;
  }
}
