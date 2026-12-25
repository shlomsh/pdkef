import { describe, expect, it } from 'vitest';
import { englishShellMessages, getShellMessages, hebrewShellMessages } from './shellMessages';

describe('shell messages', () => {
  it('declare their direction, which describeFile uses to isolate the file size', () => {
    expect(englishShellMessages.dir).toBe('ltr');
    expect(hebrewShellMessages.dir).toBe('rtl');
  });

  it('say the approved offline line in English and Hebrew (MEM-44)', () => {
    expect(englishShellMessages.offlineNotReady).toBe("You're offline, and this tool hadn't finished getting ready to work offline. Connect once more, then open the file again.");
    expect(hebrewShellMessages.offlineNotReady).toBe('אין חיבור לאינטרנט, והכלי עוד לא סיים להתכונן לעבודה בלי רשת. התחברו פעם נוספת ופתחו את הקובץ שוב.');
  });

  it.each([
    ['en', 'How did we do?', 'Stars help other people find PDkef. A few words help make it better.'],
    ['he', 'איך היינו?', 'כוכבים עוזרים לאנשים אחרים למצוא את PDkef. כמה מילים עוזרות לשפר אותו.'],
    ['id', 'Bagaimana hasilnya?', 'Bintang membantu orang lain menemukan PDkef. Beberapa kata membantu membuatnya lebih baik.'],
  ] as const)('ask for a rating in the approved words (%s)', (locale, title, intro) => {
    const messages = locale === 'en' ? englishShellMessages : getShellMessages(locale)!;
    expect(messages.ratingModalTitle).toBe(title);
    expect(messages.ratingModalIntro).toBe(intro);
  });

  it('say what happened, the size as the reason, then what to do, when memory runs out (PDK-163)', () => {
    expect(englishShellMessages.outOfMemory).toBe('This device ran out of memory. Your file is {size}, and working on it takes several times that. Close other tabs and apps, then try again. If that is not enough, use a device with more memory, or work on a smaller part of the file.');
    expect(hebrewShellMessages.outOfMemory).toContain('\u2066{size}\u2069'); // the size keeps its own order inside Hebrew
    expect(getShellMessages('id')!.outOfMemory).toContain('{size}');
  });

  it('say the approved line for a reader that did not load (PDK-177)', () => {
    expect(englishShellMessages.readerNotLoaded).toBe("PDkef couldn't load the part that reads PDFs. Your file is fine and stays on your device. Check your connection, then reload to try again.");
  });
});
