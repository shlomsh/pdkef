// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { peekHandoff } from '../drafts/draftStore.ts';
import { sendHandoff } from './sendHandoff.ts';
// Loaded here so the test pays no cold load of what the clean-up imports.
import './handoffPending.ts';

await import('./handoffRoute.ts').catch(() => {}); // the mocked load fails here too

// oxlint-disable-next-line landmines/no-test-doubles -- Forced: the real module cannot be made to fail to load
vi.mock('./handoffRoute.ts', () => {
  throw new TypeError('Importing a module script failed.');
});

describe('sendHandoff when its route module will not load', () => {
  it('takes back the parked file and stays put', async () => {
    const navigate = vi.fn();
    const payload = { fileName: 'a.pdf', fileType: 'application/pdf', fileBytes: new TextEncoder().encode('%PDF-1.7').buffer as ArrayBuffer };
    await expect(sendHandoff('compress', payload, { navigate })).rejects.toThrow('error when mocking a module'); // the load failed, not the save
    expect(navigate).not.toHaveBeenCalled();
    expect(await peekHandoff('compress')).toBeNull();
  });
});
