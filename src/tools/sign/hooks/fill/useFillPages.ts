import { useMemo } from 'preact/hooks';
import type { DocumentStyle } from '#editor/model/documentStyle.ts';
import type { EditorElement, TextElement } from '#editor/model/editorModel.ts';
import { DEFAULT_FONT_FAMILY } from '#editor/model/signGeometry.js';
import type { PdfWorkspaceProps } from '../../components/pdfWorkspaceProps.ts';
import { orderTypableFields } from '../../lib/fieldOrder.ts';
import { enterKeyHint } from '../../lib/fill/fillOrder.ts';
import type { EnterKeyHint, FillItem, FillTool, LiveSlot, PagePoint, ReachTarget } from '../../lib/fill/fillTypes.ts';
import { boxOf, documentFillItems, fillItemIndex, fillItemsByPage, fillReachTargets } from '../../lib/fill/fillWorkspace.ts';
import type { FormFieldRegions } from '../useFormFieldRegions.ts';

interface FillPagesInput extends Pick<PdfWorkspaceProps['turned'], 'pageSizeOf' | 'directionOfPage'> {
  enabled: boolean;
  tool: FillTool;
  freeAt: PagePoint | null;
  live: LiveSlot | null;
  elements: EditorElement[];
  formRegions: FormFieldRegions;
  style: Partial<DocumentStyle>;
  numPages: number;
}

interface FillPages {
  /** Each page's slots and texts, in reading order. */
  fillPages: FillItem[][];
  reachTargetsByPage: ReadonlyMap<number, ReachTarget[]>;
  enterKeyHintOf: (key: string) => EnterKeyHint;
}

/** Fill mode (SNG-15): what each page offers to type in and to tap. Empty while fill mode is off. */
export function useFillPages({
  enabled, tool, freeAt, live, elements, formRegions, style, numPages, pageSizeOf, directionOfPage,
}: FillPagesInput): FillPages {
  const order = useMemo(
    () => (enabled ? orderTypableFields(formRegions.combs, formRegions.cells, directionOfPage) : []),
    [enabled, formRegions, directionOfPage],
  );
  const items = useMemo<FillItem[]>(() => (enabled ? documentFillItems({
    order,
    textElements: elements.filter((el): el is TextElement => el.type === 'text'),
    live,
    freeAt,
    typography: { fontFamily: style.font ?? DEFAULT_FONT_FAMILY, carriedFontSize: style.fontSize ?? null },
    pageSizeOf,
    directionOfPage,
  }) : []), [enabled, order, elements, live, freeAt, style.font, style.fontSize, pageSizeOf, directionOfPage]);
  const fillPages = useMemo(() => fillItemsByPage(items, numPages), [items, numPages]);
  const reachTargetsByPage = useMemo(() => {
    const byPage = new Map<number, ReachTarget[]>();
    if (!enabled) return byPage;
    const boxOfItem = (item: FillItem) => boxOf(item, order, (pageIndex) => pageSizeOf(pageIndex).height);
    for (const target of fillReachTargets(tool, items, formRegions.checkboxes, boxOfItem)) {
      byPage.set(target.pageIndex, [...(byPage.get(target.pageIndex) ?? []), target]);
    }
    return byPage;
  }, [enabled, tool, items, order, formRegions.checkboxes, pageSizeOf]);
  const enterKeyHintOf = (key: string) => enterKeyHint(fillItemIndex(items, key), items.length);

  return { fillPages, reachTargetsByPage, enterKeyHintOf };
}
