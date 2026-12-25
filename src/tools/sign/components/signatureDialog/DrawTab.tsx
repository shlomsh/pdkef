import type { RefObject } from 'preact';
import ColorPicker from '#editor-ui/ColorPicker.tsx';
import { presetColorNames } from '#editor-ui/colorNames.ts';
import type { SignMessages } from '#editor/registry/messages.ts';
import styles from '../SignatureDialog.module.css';

/** The pen settings and the pad to sign on. */
export default function DrawTab({
  t,
  canvasPadRef,
  penColor,
  penThickness,
  rememberPenColor,
  rememberPenThickness,
  clearDrawing,
}: {
  t: SignMessages;
  canvasPadRef: RefObject<HTMLCanvasElement>;
  penColor: string;
  penThickness: number;
  rememberPenColor: (color: string) => void;
  rememberPenThickness: (thickness: number) => void;
  clearDrawing: () => void;
}) {
  return (
    <>
      <div className={styles['pen-controls']}>
        <ColorPicker value={penColor} onChange={rememberPenColor} title={t.penColorTitle} names={presetColorNames(t)} defaultColor="#000000" />
        <div className={styles['thickness-control']}>
          <label htmlFor="sig-pen-thickness">{t.thicknessLabel}</label>
          <input
            id="sig-pen-thickness"
            type="range"
            min="1"
            max="6"
            step="0.5"
            value={penThickness}
            // onInput on purpose: the pen width follows the drag live (a preference, no undo history)
            onInput={(e) => rememberPenThickness(parseFloat((e.target as HTMLInputElement).value))}
          />
        </div>
      </div>
      <div className={styles.pad}>
        <canvas ref={canvasPadRef} className={styles.canvas} />
        <button type="button" className={styles.clear} onClick={clearDrawing}>
          {t.clearDrawingLabel}
        </button>
      </div>
    </>
  );
}
