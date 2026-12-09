import { describe, expect, it } from 'vitest';
import { indonesianRedactMessages } from './indonesian/messages.ts';
import { redactSessionMessages } from './sessionMessages.ts';

describe('redactSessionMessages', () => {
  it('opens files in the island language, not loadPdf.ts English defaults', () => {
    expect(redactSessionMessages(indonesianRedactMessages, 'Anda sedang offline.').load).toEqual({
      timeout: 'PDF ini terlalu lama dimuat, mungkin rusak. Silakan coba file lain.',
      timeoutRestored: 'PDF ini terlalu lama dibuka. Pekerjaan Anda di file ini tetap tersimpan, jadi Anda bisa memuat ulang halaman untuk mencoba lagi.',
      loadFailed: 'Gagal memuat file PDF.',
      restoredTemplate: 'Draf terakhir "{name}" Anda dipulihkan.',
      loadedTemplate: 'PDF "{name}" dimuat dengan {pages} halaman.',
      offlineNotReady: 'Anda sedang offline.',
    });
  });
});
