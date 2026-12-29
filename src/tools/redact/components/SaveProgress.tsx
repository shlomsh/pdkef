import type { ExportProgress } from '../lib/exportProgress.ts';
import { saveLines } from '../lib/saveLines.ts';
import useExportProgress from '../hooks/useExportProgress.ts';
import { useRedactEditorMessages, useRedactMessages } from '../state/redactMessagesContext.tsx';
import styles from './SaveProgress.module.css';

/** A running save: one bar from the press to the file, and the box or page it is on. */
export default function SaveProgress({ progress, fileName }: { progress: ExportProgress; fileName: string }) {
  const [t, { dir }] = [useRedactMessages(), useRedactEditorMessages()];
  const now = useExportProgress(progress);
  const { title, pct, detail } = saveLines(now, fileName, t);
  return (
    <div class={styles.progress} dir={dir} data-redact-save-progress>
      <p class={styles.title}><span class={styles.name}>{title}</span> <span class={styles.pct}>{pct}</span></p>
      <div class={styles.track} role="progressbar" aria-label={title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(now.fraction * 100)} aria-valuetext={`${pct}, ${detail}`}>
        <span class={styles.fill} style={{ transform: `scaleX(${now.fraction})` }} />
        <span class={styles.sheen} />
      </div>
      <p class={styles.detail}>{detail}</p>
    </div>
  );
}

/** The same save in the toolbar's one line, for a save started under the pages. */
export function SaveProgressLine({ progress, fileName }: { progress: ExportProgress; fileName: string }) {
  const { title, pct } = saveLines(useExportProgress(progress), fileName, useRedactMessages());
  return <>{title} · {pct}</>;
}
