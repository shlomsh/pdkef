import { useEffect } from 'preact/hooks';
import { keepSaveWorker } from '../lib/saveWorker.ts';
import { pictureTypeOf } from '../lib/pictureType.ts';
import type { RedactState } from '../state/redactState.ts';

/**
 * From the first mark on a PDF, keeps a pdf.js worker ready for its saves. A picture is saved without pdf.js.
 * A tab out of sight keeps none: the system may end its idle worker, and a save on a dead one would wait for good.
 */
export default function useSaveWorker({ document: { file, pdfDocument }, edits: { elements } }: Pick<RedactState, 'document' | 'edits'>): void {
  const wanted = pdfDocument !== null && elements.length > 0 && pictureTypeOf(file) === null;
  useEffect(() => {
    if (!wanted) return undefined;
    let stop = keepSaveWorker();
    const onVisibility = () => {
      stop();
      if (!document.hidden) stop = keepSaveWorker();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      stop();
    };
  }, [wanted]);
}
