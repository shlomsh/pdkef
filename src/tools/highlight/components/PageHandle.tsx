import useCoarsePointer from '#editor-ui/hooks/useCoarsePointer.ts';
import { formatMessage } from '#lib/text/formatMessage.ts';
import { useMemo } from 'preact/hooks';
import type { EditorElement } from '#editor/model/editorModel.ts';
import { usePageHandle } from '../hooks/usePageHandle.ts';
import { tickPlaces } from '../lib/handle/pagePosition.ts';
import { useHighlightMessages } from '../state/highlightMessagesContext.tsx';
import styles from './PageHandle.module.css';

/** A shorter document is quick to scroll. */
const MORE_THAN_PAGES = 10;

/**
 * PDK-307: a handle at the right edge that moves fast through a long document, with a tick where each marked page is. A
 * mouse has the browser's own scroll bar outside full screen, so there the handle is for touch only.
 */
export default function PageHandle({ pageRefs, numPages, workspaceRef, fullscreen, elements }: {
  pageRefs: { current: (HTMLElement | null)[] };
  numPages: number;
  workspaceRef: { current: HTMLElement | null };
  fullscreen: boolean;
  elements: readonly EditorElement[];
}) {
  const t = useHighlightMessages();
  const coarse = useCoarsePointer();
  const active = numPages > MORE_THAN_PAGES && (fullscreen || coarse);
  const pageLabel = (page: number) => formatMessage(t.capsule.page, { n: page, count: numPages });
  const { trackRef, handleRef, bubbleRef, onPress, onKeyDown } = usePageHandle({ pageRefs, numPages, workspaceRef, fullscreen, active, pageLabel });
  const ticks = useMemo(() => tickPlaces(elements.filter((el) => el.type === 'highlight').map((el) => el.pageIndex), numPages), [elements, numPages]);
  if (!active) return null;
  return (
    <div ref={trackRef} className={styles.track} data-page-handle>
      {ticks.map((place) => <span key={place} className={styles.tick} style={{ '--place': place }} data-page-tick />)}
      <div
        ref={handleRef} role="slider" tabIndex={0} className={styles.handle} aria-label={t.capsule.jump} aria-orientation="vertical"
        aria-valuemin={1} aria-valuemax={numPages} aria-valuenow={1} onMouseDown={onPress} onTouchStart={onPress} onKeyDown={onKeyDown}
      >
        <span className={styles.grip} aria-hidden="true">
          <svg width="14" height="20" viewBox="0 0 14 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 6 4-4 4 4" /><path d="m3 14 4 4 4-4" /></svg>
        </span>
        <span ref={bubbleRef} className={styles.bubble} aria-hidden="true" dir="auto" />
      </div>
    </div>
  );
}
