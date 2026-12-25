import { PAGE_WIDTH_DEFAULT_PTS, PAGE_HEIGHT_DEFAULT_PTS } from '#editor/model/signGeometry.js';
import type { EditorElement } from '#editor/model/editorModel.ts';
import { createPageGeometry } from '#editor/geometry/coords.ts';
import type { PageGeometry } from '#editor/geometry/coords.ts';
import { resolveCommentBoxes } from '#editor/comments/anchors.ts';
import type { SignMessages } from '#editor/registry/messages.ts';
import { formatMessage } from '#lib/text/formatMessage.ts';
import PdfPageCanvas from '#editor-ui/PdfPageCanvas.tsx';
import EditorPageHeader from '#editor-ui/EditorPageHeader.tsx';
import type { useCommentsView } from '#editor-ui/comments/useCommentsView.tsx';
import workspaceStyles from '#editor-ui/Workspace.module.css';
import type { useFillPages } from '../../hooks/fill/useFillPages.ts';
import type { useSlotTyping } from '../../hooks/fill/useSlotTyping.ts';
import type { useSolidPictures } from '../../hooks/fill/useSolidPictures.ts';
import type useFillTap from '../../hooks/fill/useFillTap.ts';
import type { useElementActions } from '../../hooks/useElementActions.ts';
import type useWorkspaceGestures from '../../hooks/useWorkspaceGestures.ts';
import { focusNextFillInput } from '../../lib/fill/fillDom.ts';
import type { fillToolOf } from '../../lib/fill/fillTap.ts';
import { paintLayers } from '../../lib/fill/paintLayers.ts';
import type { useFill } from '../fill/FillContext.tsx';
import FillLayer from '../fill/FillLayer.tsx';
import fillStyles from '../fill/fill.module.css';
import FormFieldHints from '../FormFieldHints.tsx';
import type { PdfWorkspaceProps } from '../pdfWorkspaceProps.ts';
import { renderWorkspaceElement, type ElementRenderContext } from './renderWorkspaceElement.tsx';

const DEFAULT_PAGE_GEOMETRY = createPageGeometry({
  cropBox: { x: 0, y: 0, width: PAGE_WIDTH_DEFAULT_PTS, height: PAGE_HEIGHT_DEFAULT_PTS },
});

/** Fill mode's part of a page: its state, what it offers to type in and tap, and its handlers. */
export interface WorkspacePageFill extends Pick<ReturnType<typeof useFill>, 'enabled' | 'aimedKey'> {
  tool: ReturnType<typeof fillToolOf>;
  tap: ReturnType<typeof useFillTap>;
  pages: ReturnType<typeof useFillPages>;
  typing: ReturnType<typeof useSlotTyping>;
  solidPictures: ReturnType<typeof useSolidPictures>;
}

interface WorkspacePageProps {
  pageIndex: number;
  geometry: PageGeometry | undefined;
  pdfDocument: PdfWorkspaceProps['document']['pdfDocument'];
  pageWrappers: PdfWorkspaceProps['refs']['pageWrappers'];
  rotateProps: PdfWorkspaceProps['turned']['rotateProps'];
  elements: EditorElement[];
  formRegions: NonNullable<PdfWorkspaceProps['document']['formRegions']>;
  selectedTool: string | null;
  elementContext: ElementRenderContext;
  fill: WorkspacePageFill;
  gestures: ReturnType<typeof useWorkspaceGestures>;
  comments: ReturnType<typeof useCommentsView>;
  onClearPage: ReturnType<typeof useElementActions>['clearPage'];
  t: SignMessages;
}

/** One page card: its header, the rendered page, the overlay with its elements, and its comment rail. */
export default function WorkspacePage({
  pageIndex: pageIdx, geometry, pdfDocument, pageWrappers, rotateProps, elements, formRegions, selectedTool,
  elementContext, fill, gestures: { handlePageClick, handleOverlayPointerDown }, comments, onClearPage, t,
}: WorkspacePageProps) {
  const size = geometry || DEFAULT_PAGE_GEOMETRY;

  const pageElements = resolveCommentBoxes(elements).filter((el) => el.pageIndex === pageIdx);
  const layers = fill.enabled ? paintLayers(pageElements, size.height, fill.solidPictures) : null;

  return (
    <div data-editor-page-card className={comments.cardClass}>
      <EditorPageHeader
        pageNumber={pageIdx + 1}
        onClear={pageElements.length > 0 ? () => onClearPage(pageIdx) : null}
        clearTitle={t.clearPageTitle}
        pageLabel={formatMessage(t.pageLabel, { number: pageIdx + 1 })}
        clearLabel={t.clearPageLabel} note={comments.headerNote(pageIdx)} {...rotateProps(pageIdx)}
        lang={t.lang}
        dir={t.dir}
      />
      <div
        ref={(el) => { pageWrappers.current[pageIdx] = el; }}
        data-sign-page-surface={pageIdx}
        data-eyedropper-surface
        className={workspaceStyles['page-wrapper']}
        data-page-wrapper
        style={{ aspectRatio: `${size.width} / ${size.height}` }}
      >
        <PdfPageCanvas
          pdfDocument={pdfDocument}
          pageNum={pageIdx + 1}
          pageGeometry={size}
        />

        <div
          data-page-overlay
          className={`${workspaceStyles['page-overlay']}${fill.enabled ? ` ${fillStyles['tab-stops']}` : ''}${fill.enabled && fill.tool !== 'text' ? ` ${fillStyles[fill.tool === 'none' ? 'taps-skip-slots' : 'taps-go-to-tool']}` : ''}`}
          // Capture sees a tap on an existing checkbox mark before
          // its wrapper consumes the bubble event, so the same
          // detected square remains a real toggle target. Fill mode
          // asks fillTapDecision first (useFillTap).
          onClickCapture={(e) => (fill.enabled ? fill.tap.onClickCapture(e, pageIdx) : handlePageClick(e, pageIdx))}
          // Capture: an element's own press stops propagation (makeOnSelect), and
          // fill mode must see one on a mark: a tap unticks its box, a drag does not.
          onMouseDownCapture={fill.enabled ? fill.tap.onMouseDown : undefined}
          onMouseDown={(e) => handleOverlayPointerDown(e, pageIdx)}
          onTouchStartCapture={fill.enabled ? (e) => fill.tap.onTouchStart(e, pageIdx) : undefined}
          onTouchStart={(e) => handleOverlayPointerDown(e, pageIdx)}
          onTouchEnd={fill.enabled ? (e) => fill.tap.onTouchEnd(e, pageIdx) : undefined}
          onTouchCancel={fill.enabled ? fill.tap.onTouchCancel : undefined}
          onPointerMove={fill.enabled ? (e) => fill.tap.onPointerMove(e, pageIdx) : undefined}
          onPointerLeave={fill.enabled ? fill.tap.onPointerLeave : undefined}
        >
          {/* In fill mode a slot draws its own frame over a comb or cell. */}
          {!fill.enabled && (selectedTool === 'text' || selectedTool === 'date') && (
            <>
              <FormFieldHints regions={formRegions.combs} kind="comb" pageIndex={pageIdx} />
              <FormFieldHints regions={formRegions.cells} kind="cell" pageIndex={pageIdx} />
            </>
          )}
          {selectedTool === 'symbol' && (
            <FormFieldHints regions={formRegions.checkboxes} kind="checkbox" pageIndex={pageIdx} aimedKey={fill.aimedKey} />
          )}
          {fill.enabled ? (
            <>
              {pageElements.filter((el) => el.type !== 'text').map((el) => renderWorkspaceElement(el, size, elementContext, layers?.get(el.id)))}
              {/* Last, in reading order; paintLayers puts what was drawn over a text above it. */}
              <FillLayer
                items={fill.pages.fillPages[pageIdx] ?? []}
                pageWidthPoints={size.width}
                enterKeyHintOf={fill.pages.enterKeyHintOf}
                slotLabel={t.textButton} tickBoxLabel={t.markButton} isTicked={elementContext.tickBoxes.isTicked}
                renderText={(el) => renderWorkspaceElement(el, size, elementContext, layers?.get(el.id))}
                onEnter={focusNextFillInput}
                onTypeSlot={fill.typing.typeInSlot}
                onCommitSlot={fill.typing.leaveSlot}
                slotElementOf={fill.typing.slotElementOf}
              />
            </>
          ) : pageElements.map((el) => renderWorkspaceElement(el, size, elementContext))}
        </div>
      </div>
      {comments.rail(pageIdx)}
    </div>
  );
}
