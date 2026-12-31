import { useState } from 'preact/hooks';
import type { RedactAction, RedactState } from '../state/redactState.ts';
import type { RedactArming } from '../hooks/useRedactArming.ts';
import type { RedactEditing } from '../hooks/useRedactEditing.ts';
import type { RedactPages as RedactPagesHook } from '../hooks/useRedactPages.ts';
import type { RedactFind } from '../hooks/useRedactFind.ts';
import useDrawnPages from '#editor-ui/pageWindow/useDrawnPages.ts';
import workspaceStyles from '#editor-ui/Workspace.module.css';
import styles from '../PdfRedactTool.module.css';
import { BoxControlsSlot } from './RedactBoxBar.tsx';
import RedactPage from './RedactPage.tsx';
import PlacesNote from './PlacesNote.tsx';
import type { PlacesNoteState } from '../hooks/usePlaces.ts';

/** The column of page cards, with the tap-outside handlers a phone needs to let go of a selection. */
export default function RedactPages({ state, dispatch, pages, arming, editing, findKit, places }: {
  state: RedactState;
  dispatch: (action: RedactAction) => void;
  pages: RedactPagesHook;
  arming: RedactArming;
  editing: RedactEditing;
  findKit: RedactFind;
  /** PDK-227: the note under the box just drawn, while there is one. */
  places: PlacesNoteState | null;
}) {
  const { tapOutside, pageSizesPt, sizesRead, pageWrapperRefs, pageLimit } = pages;
  const { numPages, pdfDocument } = state.document;
  const [controlsSlot, setControlsSlot] = useState<HTMLElement | null>(null);
  const drawing = useDrawnPages({ tool: 'redact', pdfDocument, numPages, pageSizes: pageSizesPt, sizesRead, pageWrapperRefs, limit: pageLimit, bytes: state.document.file?.size });
  return (
    <div
      className={`${workspaceStyles['pages-container']} ${styles['pages-column']}`}
      onTouchStart={tapOutside.onTouchStart}
      onTouchEnd={tapOutside.onTouchEnd}
      onTouchCancel={tapOutside.onTouchCancel}
    >
      <BoxControlsSlot.Provider value={controlsSlot}>
        {Array.from({ length: numPages }).map((_, i) => (
          <RedactPage key={i} index={i} state={state} dispatch={dispatch} pages={pages} drawing={drawing} arming={arming} editing={editing} findKit={findKit} marked={places?.marked?.pageIndex === i ? places.marked : null} />
        ))}
      </BoxControlsSlot.Provider>
      {places && (
        <PlacesNote note={places} peek={{ active: arming.peekAll, onChange: arming.setPeekAll }} getPageWrapper={(index) => pageWrapperRefs.current[index] ?? null} controlsRef={setControlsSlot} />
      )}
    </div>
  );
}
