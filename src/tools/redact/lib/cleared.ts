/** Tells the page that opens after Erase file what just happened. In this tab only, read once, and nothing about the file. */
const KEY = 'pdkef:just-cleared';

export function noteCleared(practice: boolean): void {
  try {
    sessionStorage.setItem(KEY, practice ? 'practice' : 'own');
  } catch {
    // expected: blocked storage; the page simply opens empty
  }
}

export function takeCleared(): 'practice' | 'own' | null {
  try {
    const what = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    return what === 'practice' || what === 'own' ? what : null;
  } catch {
    // expected: blocked storage has nothing to read
    return null;
  }
}
