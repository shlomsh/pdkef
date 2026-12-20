import { describe, expect, it } from 'vitest';
import { indonesianRedactMessages } from './indonesian/messages.ts';
import { redactSessionMessages } from './sessionMessages.ts';

describe('redactSessionMessages', () => {
  it('opens files in the island language, not loadPdf.ts English defaults', () => {
    expect(redactSessionMessages(indonesianRedactMessages, 'Anda sedang offline.').load).toEqual({
      loadFailed: 'Gagal memuat file PDF.',
      restoredTemplate: 'Draf terakhir "{name}" Anda dipulihkan.',
      loadedTemplate: 'PDF "{name}" dimuat dengan {pages} halaman.',
      offlineNotReady: 'Anda sedang offline.',
    });
  });
});
