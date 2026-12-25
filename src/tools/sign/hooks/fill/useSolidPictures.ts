import { useEffect, useRef, useState } from 'preact/hooks';
import type { EditorElement } from '#editor/model/editorModel.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { documentFailed } from '#lib/telemetry/failed.ts';
import { isSolidPicture } from '../../lib/fill/solidPicture.ts';

/**
 * Fill mode (PDK-208): the pictures, by data URL, of the signatures that hide what is under them
 * (paintLayers.ts). Each is measured once, when it is first on a page, and never stored, so signatures
 * saved or placed before this was known are covered too.
 */
export function useSolidPictures(elements: EditorElement[], enabled: boolean): ReadonlySet<string> {
  const [solid, setSolid] = useState<ReadonlySet<string>>(() => new Set());
  const askedRef = useRef(new Set<string>());

  useEffect(() => {
    if (!enabled) return;
    for (const element of elements) {
      if (element.type !== 'signature' || askedRef.current.has(element.dataUrl)) continue;
      const { dataUrl } = element;
      askedRef.current.add(dataUrl);
      isSolidPicture(dataUrl).then((isSolid) => {
        if (isSolid) setSolid((known) => new Set(known).add(dataUrl));
      }, (err: unknown) => reportError('pdf_tool_run', documentFailed('SignMeasureSignature', err, { bytes: dataUrl.length, pages: 'unknown' }), 'measure_signature'));
    }
  }, [elements, enabled]);

  return solid;
}
