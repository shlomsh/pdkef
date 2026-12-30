import { describe, expect, it } from 'vitest';
import { indonesianRedactMessages } from './indonesian/messages.ts';
import { englishOutOfMemory } from '#lib/telemetry/outOfMemory.ts';
import { redactSessionMessages } from './sessionMessages.ts';

describe('redactSessionMessages', () => {
  it('opens files in the island language, not loadPdf.ts English defaults', () => {
    expect(redactSessionMessages(indonesianRedactMessages, { offlineNotReady: 'Anda sedang offline.', readerNotLoaded: 'Pembaca tidak dimuat.', outOfMemory: englishOutOfMemory, unknownProtection: 'jenis', replacementGone: '{name}', stillOpen: '{open}', replacedKept: '{name}' }).load).toEqual({
      loadFailed: 'Gagal memuat file PDF.',
      restoredTemplate: 'Draf terakhir Anda untuk "{name}" sudah dipulihkan.',
      loadedTemplate: 'PDF "{name}" dimuat dengan {pages} halaman.',
      offlineNotReady: 'Anda sedang offline.',
      readerNotLoaded: 'Pembaca tidak dimuat.',
      outOfMemory: englishOutOfMemory,
      unknownProtection: 'jenis',
      replacementGone: '{name}',
      stillOpen: '{open}',
      replacedKept: '{name}',
    });
  });
});
