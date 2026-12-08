import { describe, it, expect } from 'vitest';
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
