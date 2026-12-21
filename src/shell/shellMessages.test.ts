import { describe, expect, it } from 'vitest';
import { englishShellMessages, hebrewShellMessages } from './shellMessages';

describe('shell messages', () => {
  it('declare their direction, which describeFile uses to isolate the file size', () => {
    expect(englishShellMessages.dir).toBe('ltr');
    expect(hebrewShellMessages.dir).toBe('rtl');
  });

  it('say the approved offline line in English and Hebrew (MEM-44)', () => {
    expect(englishShellMessages.offlineNotReady).toBe("You're offline, and this tool hadn't finished getting ready to work offline. Connect once more, then open the file again.");
    expect(hebrewShellMessages.offlineNotReady).toBe('אין חיבור לאינטרנט, והכלי עוד לא סיים להתכונן לעבודה בלי רשת. התחברו פעם נוספת ופתחו את הקובץ שוב.');
  });

  it('say the approved line for a reader that did not load (PDK-177)', () => {
    expect(englishShellMessages.readerNotLoaded).toBe("PDkef couldn't load the part that reads PDFs. Your file is fine and stays on your device. Check your connection, then reload to try again.");
  });
});
