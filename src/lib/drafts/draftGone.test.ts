// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import * as errorReport from '../telemetry/errorReport.ts';
import { reportDraftGone } from './draftGone.ts';
import { readCurrentEntryId, saveDraft } from './draftStore.ts';
import { withStore } from './draftIdb.ts';

const bytesOf = (value: string) => new TextEncoder().encode(value).buffer as ArrayBuffer;

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  localStorage.clear();
});
afterEach(() => { vi.restoreAllMocks(); });

describe('reportDraftGone', () => {
  it('says whether the other files and this one\'s own work are still stored, and how old it was', async () => {
    await saveDraft('redact', { fileBytes: bytesOf('%PDF-1.4 kept'), fileName: 'kept.pdf' });
    await saveDraft('sign', { fileBytes: bytesOf('%PDF-1.4 gone'), fileName: 'a.pdf' });
    const id = readCurrentEntryId('sign') as string;
    await withStore('readwrite', (store) => { store.delete(`recent:${id}`); });
    const report = vi.spyOn(errorReport, 'reportError');
    await reportDraftGone('sign', id, 'load_draft');
    expect(report.mock.calls[0][1].facts).toMatchObject({ others_listed: true, others_kept: true, work_left: true, saved_today: true });
  });
});
