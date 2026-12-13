import workerUrl from './pdfjsWorker.js?worker&url';
import { installPdfjsPolyfills } from './pdfjsPolyfills.js';
import { recordStep } from '../telemetry/stepDiary.ts';

/**
 * Sets pdf.js up around an import the caller supplies. Callers use `getPdfjs()` below;
 * this stays exported for tests that pass a legacy build or a broken module.
 *
 * Installs the built-ins an older browser lacks before pdf.js is first imported (it
 * calls some at load, DEBT-42), and points pdf.js at the bundled worker, which installs
 * them in its own realm (pdfjsWorker.js). Both are same-origin, never a CDN.
 *
 * @param {() => Promise<typeof import('pdfjs-dist')>} importPdfjs
 * @returns {Promise<typeof import('pdfjs-dist')>}
 * @testSeam
 */
export async function loadPdfjs(importPdfjs) {
  installPdfjsPolyfills();
  const pdfjsLib = await importPdfjs();
  // A cached empty chunk can resolve to a module without its API. The browser keeps that
  // module record for the page's life, so only a reload helps: the message hands it to the reload path.
  // GlobalWorkerOptions is a class in pdf.js (typeof 'function'), so only its presence is checked.
  if (typeof pdfjsLib?.getDocument !== 'function' || !pdfjsLib?.GlobalWorkerOptions) {
    const empty = !pdfjsLib || Object.keys(pdfjsLib).length === 0;
    const error = new Error('pdkef:chunk-interface-mismatch: pdf.js arrived without its API');
    error.name = empty ? 'PdfjsModuleEmpty' : 'PdfjsModulePartial';
    throw error;
  }
  pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;
  return pdfjsLib;
}

/** @type {Promise<typeof import('pdfjs-dist')> | undefined} */
let pdfjsPromise;

/**
 * The one pdf.js loader (ARCH-39): the only `import('pdfjs-dist')` in src/, memoized, so every
 * tool sets pdf.js up once. `vi.mock('pdfjs-dist')` reaches it because Vitest mocks by module id.
 * A failed import is not cached, so a retry can succeed.
 *
 * @returns {Promise<typeof import('pdfjs-dist')>}
 */
export async function getPdfjs() {
  if (!pdfjsPromise) {
    // A new import writes its steps to the diary (PDK-146); a memo hit writes none.
    recordStep('pdfjs_req');
    pdfjsPromise = loadPdfjs(() => import('pdfjs-dist')).then(
      (lib) => { recordStep('pdfjs_ok'); return lib; },
      (error) => { recordStep('pdfjs_err'); throw error; },
    );
  }
  try {
    return await pdfjsPromise;
  } catch (error) {
    pdfjsPromise = undefined;
    throw error;
  }
}
