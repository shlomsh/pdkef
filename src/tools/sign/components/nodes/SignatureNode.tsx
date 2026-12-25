import { useState, useEffect } from 'preact/hooks';
import ElementResizers from '#editor-ui/ElementResizers.tsx';
import { tintImageDataUrl } from '#editor/text/imageTint.js';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { documentFailed } from '#lib/telemetry/failed.ts';
import { englishSignMessages } from '../../messages';
import styles from '#editor-ui/EditorElement.module.css';
import type { SignatureElement } from '#editor/model/editorModel.ts';
import type { ElementNodeProps } from '#editor-ui/nodeProps.ts';

export default function SignatureNode({ element, isActive, onResizeStart, messages }: ElementNodeProps<SignatureElement>) {
  const [tintedSigUrl, setTintedSigUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!element.dataUrl) return;
    if (!element.color || element.color === '#000000') {
      setTintedSigUrl(null);
      return;
    }
    let cancelled = false;
    tintImageDataUrl(element.dataUrl, element.color).then((tinted: string) => {
      if (!cancelled) setTintedSigUrl(tinted);
    }, (err: unknown) => reportError('pdf_tool_run', documentFailed('SignTintSignature', err, { bytes: element.dataUrl.length, pages: 'unknown' }), 'tint_signature'));
    return () => { cancelled = true; };
  }, [element.dataUrl, element.color]);

  return (
    <>
      <img
        src={tintedSigUrl || element.dataUrl}
        alt={messages?.savedSignatureAlt ?? englishSignMessages.savedSignatureAlt}
        className={styles['signature-image']}
        draggable={false}
      />
      <ElementResizers
        element={element}
        isActive={isActive}
        onResizeStart={onResizeStart}
        messages={messages}
      />
    </>
  );
}
