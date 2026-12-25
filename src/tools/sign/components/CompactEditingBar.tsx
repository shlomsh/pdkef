import elementStyles from '#editor-ui/EditorElement.module.css';
import controlStyles from '#editor-ui/EditorControls.module.css';
import type { SignMessages } from '#editor/registry/messages.ts';
import { englishSignMessages } from '../messages';

export interface FieldNav {
  hasNext: boolean;
  hasPrevious: boolean;
  onNext: () => void;
  onPrevious: () => void;
  direction: 'ltr' | 'rtl';
}

/**
 * The one-row options bar of a text being typed on a small screen (MOBI-16): Previous and Next when the old editor's
 * field navigation is on, and Aa, which opens the whole bar. `compactBarFor` decides who gets it.
 */
export default function CompactEditingBar({ fieldNav, onExpand, messages }: {
  fieldNav: FieldNav | null;
  onExpand: () => void;
  messages?: Partial<SignMessages>;
}) {
  const t: SignMessages = { ...englishSignMessages, ...messages };
  return (
    <>
      {fieldNav && (
        <>
          <span className={elementStyles['quick-field-nav']} dir={fieldNav.direction}>
            <button
              type="button"
              className={controlStyles['element-button']}
              onClick={fieldNav.onPrevious}
              disabled={!fieldNav.hasPrevious}
              aria-label={t.previousFieldLabel}
              title={t.previousFieldLabel}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <polyline points="15 18 9 12 15 6" />
              </svg>
            </button>
            <button
              type="button"
              className={controlStyles['element-button']}
              onClick={fieldNav.onNext}
              disabled={!fieldNav.hasNext}
              aria-label={t.nextFieldLabel}
              title={t.nextFieldLabel}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <polyline points="9 18 15 12 9 6" />
              </svg>
            </button>
          </span>
          <div className={controlStyles.divider} />
        </>
      )}
      <button
        type="button"
        className={[controlStyles['element-button'], controlStyles['font-trigger']].join(' ')}
        onClick={onExpand}
        aria-expanded={false}
        aria-label={t.formattingOptionsTitle}
        title={t.formattingOptionsTitle}
      >
        Aa
      </button>
    </>
  );
}
