/**
 * Whether this person ever got a file out of PDkef: a download, a share or a save to Drive, in any tool, tab or visit
 * (PDK-299). About the person, not one file: from then on, clearing the page or going away is not giving up, so nothing
 * that is meant for someone about to leave empty-handed is shown again. Kept on the device for good and never sent.
 * Every tool sets it, through the shell (`useRunLifecycle.ts`). Read it with `everSucceeded()`, at the moment it matters: another tab may have set it.
 */
const SUCCEEDED_KEY = 'pdkef:succeeded';
/** Device-wide: when any rating prompt was last shown (epoch ms). It is only shown to someone who just took a file. */
export const ASKED_AT_KEY = 'pdkef:rating-asked-at';

const SUCCESSES: ReadonlySet<string> = new Set(['download', 'share', 'save_to_drive']);

export function noteSuccess(action: string): void {
  if (!SUCCESSES.has(action)) return;
  try {
    localStorage.setItem(SUCCEEDED_KEY, '1');
  } catch {
    // expected: blocked storage remembers nothing
  }
}

export function everSucceeded(): boolean {
  try {
    // The rating prompt's mark tells of successes from before this flag existed.
    return localStorage.getItem(SUCCEEDED_KEY) !== null || localStorage.getItem(ASKED_AT_KEY) !== null;
  } catch {
    // expected: blocked storage has nothing to read
    return false;
  }
}
