import { describe, it, expect, vi, beforeEach } from 'vitest';
import { loadPdfjs } from './loadPdfjs.js';
import * as realPdfjs from 'pdfjs-dist';
import { isChunkLoadFailure } from '../app/chunkLoadFailure.ts';

const rejection = (mod) => loadPdfjs(async () => mod).then(() => null, (error) => error);

describe('loadPdfjs', () => {
  it('turns an empty module into a chunk failure named PdfjsModuleEmpty', async () => {
    const error = await rejection({});
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('PdfjsModuleEmpty');
    expect(error.message).toMatch(/^pdkef:chunk-interface-mismatch/);
    expect(isChunkLoadFailure(error)).toBe(true);
  });

  it('turns a module without the API into a chunk failure named PdfjsModulePartial', async () => {
    const error = await rejection({ version: '6' });
    expect(error.name).toBe('PdfjsModulePartial');
    expect(error.name).toMatch(/^[A-Za-z][A-Za-z0-9_]{0,63}$/);
    expect(isChunkLoadFailure(error)).toBe(true);
  });

  it('accepts the real pdf.js module, whose GlobalWorkerOptions is a class', async () => {
    await expect(loadPdfjs(async () => realPdfjs)).resolves.toBe(realPdfjs);
  });

  it('points a complete module at the bundled worker and returns it', async () => {
    const mod = { getDocument() {}, GlobalWorkerOptions: {} };
    await expect(loadPdfjs(async () => mod)).resolves.toBe(mod);
    expect(typeof mod.GlobalWorkerOptions.workerSrc).toBe('string');
  });
});

// PDK-146: the one import writes its steps to the diary; a memo hit writes nothing.
describe('getPdfjs diary steps', () => {
  beforeEach(() => { vi.resetModules(); });
  const load = async (mod) => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the import of pdfjs-dist is hardcoded in getPdfjs, so a broken module needs a mock.
    vi.doMock('pdfjs-dist', () => mod);
    // oxlint-disable-next-line landmines/no-cold-import-in-test -- Forced: the memo lives in the module, so each test needs a fresh copy.
    const { getPdfjs } = await import('./loadPdfjs.js');
    // oxlint-disable-next-line landmines/no-cold-import-in-test -- Forced: resetModules gave getPdfjs a fresh diary, so read that one.
    const { recentSteps, resetStepsForTest } = await import('../telemetry/stepDiary.ts');
    resetStepsForTest();
    const codes = () => recentSteps().split(' ').filter(Boolean).map((t) => t.slice(0, -2));
    return { getPdfjs, codes };
  };

  it('a new import records pdfjs_req then pdfjs_ok, and a memo hit records nothing', async () => {
    const { getPdfjs, codes } = await load({ getDocument() {}, GlobalWorkerOptions: {} });
    await getPdfjs();
    expect(codes()).toEqual(['pdfjs_req', 'pdfjs_ok']);
    await getPdfjs();
    expect(codes()).toEqual(['pdfjs_req', 'pdfjs_ok']);
  });

  it('a rejected import records pdfjs_req then pdfjs_err', async () => {
    const { getPdfjs, codes } = await load({});
    await expect(getPdfjs()).rejects.toThrow();
    expect(codes()).toEqual(['pdfjs_req', 'pdfjs_err']);
  });
});
