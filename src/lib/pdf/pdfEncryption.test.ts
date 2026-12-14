import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { classifyPdfOpen, probeEncryption } from './pdfEncryption';

const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`../__fixtures__/encrypted/${name}.pdf`, import.meta.url)));
// pdf.js's legacy build runs under Node with its own fake worker; the app loads the modern build.
const legacyPdfjs = () => import('pdfjs-dist/legacy/build/pdf.mjs') as never;

describe('classifyPdfOpen', () => {
  it('reads null permissions as open and any permission set as owner-restricted', () => {
    expect(classifyPdfOpen({ opened: true, permissions: null })).toBe('open');
    expect(classifyPdfOpen({ opened: true, permissions: new Set() })).toBe('owner-restricted');
    expect(classifyPdfOpen({ opened: true, permissions: new Set([4]) })).toBe('owner-restricted');
  });

  it('maps pdf.js errors by name', () => {
    expect(classifyPdfOpen({ opened: false, error: { name: 'PasswordException', code: 1 } })).toBe('needs-password');
    for (const name of ['InvalidPDFException', 'MissingPDFException', 'FormatError']) {
      expect(classifyPdfOpen({ opened: false, error: { name } })).toBe('unreadable');
    }
  });

  it('rethrows an error it cannot classify', () => {
    const boom = new TypeError('worker died');
    expect(() => classifyPdfOpen({ opened: false, error: boom })).toThrow(boom);
  });
});

describe('probeEncryption on real files', () => {
  it('says a file that needs a password needs one', async () => {
    expect(await probeEncryption(fixture('needs-password'), legacyPdfjs)).toBe('needs-password');
  });

  it('says an owner-password-only file is owner-restricted', async () => {
    expect(await probeEncryption(fixture('owner-only'), legacyPdfjs)).toBe('owner-restricted');
  });

  it('says a plain file is open', async () => {
    expect(await probeEncryption(fixture('plain'), legacyPdfjs)).toBe('open');
  });

  it('says a truncated or non-PDF file is unreadable', async () => {
    expect(await probeEncryption(fixture('truncated'), legacyPdfjs)).toBe('unreadable');
    expect(await probeEncryption(new TextEncoder().encode('not a pdf'), legacyPdfjs)).toBe('unreadable');
    expect(await probeEncryption(new Uint8Array(), legacyPdfjs)).toBe('unreadable');
  });

  it('leaves the caller bytes usable', async () => {
    const bytes = fixture('plain');
    await probeEncryption(bytes, legacyPdfjs);
    expect(bytes.byteLength).toBeGreaterThan(0);
  });
});

describe('probeEncryption when pdf.js never answers', () => {
  afterEach(() => vi.useRealTimers());

  it('gives up after 60 s and destroys the task, through the failed-open path', async () => {
    vi.useFakeTimers();
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: no real PDF makes pdf.js hang forever; this records the destroy call on the never-settling task.
    const destroy = vi.fn(async () => {});
    const stub = (async () => ({ getDocument: () => ({ promise: new Promise(() => {}), destroy }) })) as never;
    const probe = probeEncryption(new Uint8Array([1]), stub);
    const settled = expect(probe).rejects.toMatchObject({ name: 'DeadlineExceeded' });
    await vi.advanceTimersByTimeAsync(60_000);
    await settled;
    expect(destroy).toHaveBeenCalled();
  });

  it('keeps waiting while the loading task reports progress, however long the open takes', async () => {
    vi.useFakeTimers();
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a real open of a slow file cannot be made to take minutes; this drives the loading task's onProgress on a fake clock.
    const task: { promise: Promise<unknown>; destroy: () => Promise<void>; onProgress?: (p: unknown) => void } = {
      promise: new Promise((resolve) => {
        setTimeout(() => resolve({ getPermissions: async () => null, destroy: async () => {} }), 180_000);
      }),
      destroy: async () => {},
    };
    const stub = (async () => ({ getDocument: () => task })) as never;
    const probe = probeEncryption(new Uint8Array([1]), stub);
    const settled = expect(probe).resolves.toBe('open');
    for (let t = 50_000; t < 180_000; t += 50_000) {
      await vi.advanceTimersByTimeAsync(50_000);
      task.onProgress?.({ loaded: t, total: 1_000_000 });
    }
    await vi.advanceTimersByTimeAsync(30_000);
    await settled;
  });
});
