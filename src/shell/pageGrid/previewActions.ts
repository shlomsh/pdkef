import { formatMessage } from '#lib/text/formatMessage.ts';
import type { PreviewActions } from '../PagePreviewDialog.tsx';
import type { PageGridMessages } from '../shellMessages';

/** The full-screen view's Rotate and Hide buttons for one page: the words are
 * the same ones the grid's own buttons use, so both places read alike. */
export function previewActionsFor(
  t: PageGridMessages,
  hidden: boolean,
  position: number,
  handlers: { onRotate: (delta: 90 | -90) => void; onToggleHidden: () => void },
): PreviewActions {
  return {
    hidden,
    ...handlers,
    labels: {
      rotateLeft: t.previewRotateLeft,
      rotateRight: t.previewRotateRight,
      hide: t.tipSkip,
      show: t.tipBringBack,
      hideAria: formatMessage(t.skipPage, { number: position }),
      showAria: formatMessage(t.includePage, { number: position }),
      hiddenState: t.skippedState,
    },
  };
}
