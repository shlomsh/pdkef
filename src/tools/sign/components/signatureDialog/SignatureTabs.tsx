import type { SignMessages } from '#editor/registry/messages.ts';
import styles from '../SignatureDialog.module.css';

export type SignatureMode = 'draw' | 'type' | 'upload';

const TABS = [
  ['draw', 'tabDraw'],
  ['type', 'tabType'],
  ['upload', 'tabUpload'],
] as const;

export default function SignatureTabs({ t, mode, onSelect }: { t: SignMessages; mode: SignatureMode; onSelect: (mode: SignatureMode) => void }) {
  return (
    <div className={styles.tabs} role="tablist">
      {TABS.map(([tab, label]) => (
        <button
          key={tab}
          type="button"
          role="tab"
          aria-selected={mode === tab}
          className={`${styles.tab}${mode === tab ? ` ${styles.active}` : ''}`}
          data-editor-dialog-tab={tab}
          onClick={() => onSelect(tab)}
        >
          {t[label]}
        </button>
      ))}
    </div>
  );
}
