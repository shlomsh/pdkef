import { HANDWRITING_FONTS, resolveFontFamily } from '#editor/text/fonts.js';
import type { SignMessages } from '#editor/registry/messages.ts';
import styles from '../SignatureDialog.module.css';

/** A typed name, the handwriting face to write it in, and its preview. */
export default function TypeTab({
  t,
  typedName,
  setTypedName,
  typeFont,
  setTypeFont,
}: {
  t: SignMessages;
  typedName: string;
  setTypedName: (name: string) => void;
  typeFont: string;
  setTypeFont: (font: string) => void;
}) {
  return (
    <div className={styles['type-container']}>
      <input
        type="text"
        className={styles['type-input']}
        data-editor-signature-input
        placeholder={t.typedNamePlaceholder}
        value={typedName}
        onInput={(e) => setTypedName(e.currentTarget.value)}
        autoFocus
      />
      <div className={styles['font-picker']}>
        {HANDWRITING_FONTS.map(font => (
          <button
            key={font}
            type="button"
            className={`${styles['font-button']} ${typeFont === font ? styles.active : ''}`}
            data-editor-signature-font
            data-editor-active={typeFont === font || undefined}
            onClick={() => setTypeFont(font)}
            style={{ fontFamily: `'${font}', cursive` }}
          >
            {font}
          </button>
        ))}
      </div>
      <div className={styles['type-preview']} style={{ fontFamily: `'${resolveFontFamily(typeFont, typedName)}', cursive` }}>
        {typedName || t.signaturePreviewPlaceholder}
      </div>
    </div>
  );
}
