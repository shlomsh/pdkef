import { useRef, useState } from 'preact/hooks';
import { toggleWorkspaceFullscreen, useFullscreenChange } from '#editor-ui/hooks/workspaceFullscreen.ts';
import useCurrentPage from '#editor-ui/hooks/useCurrentPage.js';
import type { NeedsUnlockKind } from '#shell/NeedsUnlock.tsx';
import { isFullscreenActive as isFullscreenActiveOf, type RedactAction, type RedactState } from '../state/redactState.ts';
import { isSaving } from '../lib/saveStep.ts';
import { picturesKept } from '../lib/workAhead.ts';
import usePageColours from './usePageColours.ts';
import usePageLimit from '#editor-ui/pageWindow/usePageLimit.ts';
import usePageSizesPt from './usePageSizesPt.ts';
import useSelectionDismiss from './useSelectionDismiss.ts';

/**
 * The page column's own plumbing: the workspace element and its fullscreen,
 * one wrapper ref per page, every page's size, the most memory drawn pages may take, the
 * colour sample read from a drawn page, the protected-file state, and the page
 * the reader is on.
 */
export default function useRedactPages({ state, dispatch }: {
  state: RedactState;
  dispatch: (action: RedactAction) => void;
}) {
  const { activeStyle } = state.tool;
  const { activeBoxId, selectedBoxId } = state.selection;
  const { isPseudoFullscreen } = state.view;
  const { numPages, pdfDocument } = state.document;

  const workspaceRef = useRef<HTMLDivElement | null>(null);

  useFullscreenChange(workspaceRef, (active) => dispatch({ type: 'FULLSCREEN_CHANGED', active }));

  const tapOutside = useSelectionDismiss({ activeStyle, activeBoxId, selectedBoxId, noteOpen: state.places !== null, dispatch });

  const toggleFullscreen = () => toggleWorkspaceFullscreen(
    workspaceRef.current,
    isPseudoFullscreen,
    (active) => dispatch({ type: 'PSEUDO_FULLSCREEN_CHANGED', active }),
  );

  const pageWrapperRefs = useRef<(HTMLDivElement | null)[]>([]);
  const sizesRead = useRef(0);
  const pageSizesPt = usePageSizesPt(pdfDocument, numPages, sizesRead);
  const { limit: pageLimit } = usePageLimit({ tool: 'redact', working: state.document.status === 'loading' || !!pdfDocument, saving: isSaving(state.save), bytes: state.document.file?.size, pages: numPages, kept: picturesKept });
  const { samplePage, handlePagePainted, handlePageReleased } = usePageColours({ elements: state.edits.elements, dispatch, pageWrapperRefs });
  // ENC-02: a protected PDF is not a failed load. It gets one quiet state in place of the editor
  // (src/shell/NeedsUnlock.tsx), reset whenever a new file is chosen.
  const [needsUnlock, setNeedsUnlock] = useState<NeedsUnlockKind | null>(null);

  const isFullscreenActive = isFullscreenActiveOf(state);
  const currentPage = useCurrentPage({
    active: isFullscreenActive,
    rootRef: workspaceRef,
    pageRefs: pageWrapperRefs,
    numPages,
  });

  return {
    workspaceRef, tapOutside, toggleFullscreen, pageWrapperRefs, samplePage, pageSizesPt, sizesRead, pageLimit,
    handlePagePainted, handlePageReleased, needsUnlock, setNeedsUnlock, isFullscreenActive, currentPage,
  };
}

export type RedactPages = ReturnType<typeof useRedactPages>;
