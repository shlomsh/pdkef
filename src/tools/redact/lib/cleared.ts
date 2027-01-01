/** Tells the page that opens after Clear what just happened. In this tab only, read once, and nothing about the file. */
const KEY = 'pdkef:just-cleared';

/** `practice`: it was our own letter. `erased`: by the button that says so (`fileButtons.ts`). */
export interface Cleared { practice: boolean; erased: boolean }

export function noteCleared({ practice, erased }: Cleared): void {
  try {
    sessionStorage.setItem(KEY, `${practice ? 'practice' : 'own'} ${erased ? 'erased' : 'cleared'}`);
  } catch {
    // expected: blocked storage; the page simply opens empty
  }
}

export function takeCleared(): Cleared | null {
  try {
    const [, whose, how] = /^(practice|own) (erased|cleared)$/.exec(sessionStorage.getItem(KEY) ?? '') ?? [];
    sessionStorage.removeItem(KEY);
    return whose ? { practice: whose === 'practice', erased: how === 'erased' } : null;
  } catch {
    // expected: blocked storage has nothing to read
    return null;
  }
}
