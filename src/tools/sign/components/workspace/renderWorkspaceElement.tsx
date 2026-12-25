import { createElementRenderers } from '#editor/registry/renderers.ts';
import type { EditorElement } from '#editor/model/editorModel.ts';
import type { PageGeometry } from '#editor/geometry/coords.ts';
import HighlightNode from '#editor-ui/highlight/HighlightNode.tsx';
import type { useElementActions } from '../../hooks/useElementActions.ts';
import type { tickBoxControls } from '../../lib/fill/tickBoxes.ts';
import DraggableWrapper from '../DraggableWrapper.tsx';
import TextNode from '../nodes/TextNode.tsx';
import ShapeNode from '../nodes/ShapeNode.tsx';
import LineNode from '../nodes/LineNode.tsx';
import SignatureNode from '../nodes/SignatureNode.tsx';
import MarkNode from '../nodes/MarkNode.tsx';
import WhiteoutNode from '../nodes/WhiteoutNode.tsx';
import CommentNode from '../CommentNode.tsx';
import type { PdfWorkspaceProps } from '../pdfWorkspaceProps.ts';

// Sign's own map of the seven node components it draws, built once at module
// load. Redact never builds this map with anything - its whiteout/blackout/
// blur elements always take the `renderTarget: 'redact'` branch inside
// createElementRenderers(), which is core-only and never touches a supplied
// component.
const ELEMENT_RENDERERS = createElementRenderers({
  text: TextNode,
  rectangle: ShapeNode,
  ellipse: ShapeNode,
  line: LineNode,
  symbol: MarkNode,
  signature: SignatureNode,
  whiteout: WhiteoutNode,
  highlight: HighlightNode,
  comment: CommentNode,
});

/** What drawing any element needs, the same for every element on every page. */
export interface ElementRenderContext {
  selection: { activeElementId: string | null; editingElementId: string | null };
  actions: Pick<ReturnType<typeof useElementActions>, 'makeOnBeginEdit' | 'makeOnSelect' | 'makeOnChange' | 'deleteElement' | 'cloneElement'>;
  tickBoxes: Pick<ReturnType<typeof tickBoxControls>, 'barOffTab' | 'isTicked'>;
  fillEnabled: boolean;
  fieldNavigation: NonNullable<PdfWorkspaceProps['fieldNavigation']>;
  messages: PdfWorkspaceProps['messages'];
}

/** One element, drawn as production draws it; fill mode draws text through FillLayer, the rest here. */
export function renderWorkspaceElement(el: EditorElement, size: PageGeometry, context: ElementRenderContext, layer?: number) {
  const {
    selection: { activeElementId, editingElementId },
    actions: { makeOnBeginEdit, makeOnSelect, makeOnChange, deleteElement, cloneElement },
    tickBoxes, fillEnabled, fieldNavigation, messages,
  } = context;
  return (
    <DraggableWrapper
      key={el.id}
      layer={layer} barOffTab={tickBoxes.barOffTab(el)}
      element={el}
      isActive={activeElementId === el.id}
      isEditing={editingElementId === el.id}
      onBeginEdit={makeOnBeginEdit(el.id)}
      onSelect={makeOnSelect(el.id)}
      onChange={makeOnChange(el.id)}
      onDelete={() => deleteElement(el.id)}
      onClone={cloneElement}
      pageWidthPoints={size.width}
      pageGeometry={size}
      messages={messages}
      /* MOBI-16: only the element actually in the edit
         session gets a fieldNav, and only when the
         document has a detected field to walk at all -
         same `hasFields` gate toolbarStatus.ts uses for
         the top toolbar's copy of this control, so a
         free-placed box in a document with no detected
         fields still gets today's full toolbar rather
         than a Previous/Next pair with nowhere to go.
         Every other wrapper's prop stays the stable
         `null` default, so this never re-renders a
         wrapper that isn't about to collapse its
         toolbar. Off in fill mode: the platform's own
         next and previous do the hopping there. */
      fieldNav={!fillEnabled && fieldNavigation.hasFields && editingElementId === el.id ? {
        hasNext: fieldNavigation.hasNext,
        hasPrevious: fieldNavigation.hasPrevious,
        onNext: fieldNavigation.goToNext,
        onPrevious: fieldNavigation.goToPrevious,
        direction: fieldNavigation.direction,
      } : null}
    >
      {ELEMENT_RENDERERS[el.type]({
        element: el,
        onChange: makeOnChange(el.id),
        onSelect: makeOnSelect(el.id),
        pageWidthPoints: size.width,
        messages,
      })}
    </DraggableWrapper>
  );
}
