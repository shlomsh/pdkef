import styles from '../PdfRedactTool.module.css';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import { formatMessage } from '#lib/text/formatMessage.ts';

export interface DeletablePdfObject {
  id: string;
  pageIndex: number;
  kind: 'image' | 'text' | 'mark';
  /** Text and marks: the words in the box, read from the page's glyphs (RED-16); absent until read. */
  preview?: string;
  /** The box in PDF user space, as the parser found it. */
  bbox?: { x: number; y: number; width: number; height: number };
  /** Images only: the XObject the PDF draws, e.g. "5 0 R" (RED-26). */
  imageRef?: string;
  rect: { left: number; top: number; width: number; height: number };
  start: number;
  end: number;
  /** RED-29: the Form XObjects from page to the stream holding the span; absent or empty for the page's own content. */
  formPath?: string[];
  /** How far down `formPath` the last Form drawn more than once is, counted from the page (twins.ts). */
  repeatDepth?: number;
}

/**
 * Hover targets for the Delete tool: one invisible-until-hovered region per
 * object the PDF actually stores as a single piece (an image placement, or
 * whatever span of text the producing tool wrote in one `BT`/`ET` run).
 *
 * Only unmarked objects render here: once something is queued for deletion
 * the page is drawn without it (RED-13), so there is nothing left to target.
 */
export default function DeletableObjectOverlay({ objects, markedIds, onSelect }: {
  objects: DeletablePdfObject[];
  markedIds: ReadonlySet<string>;
  onSelect: (object: DeletablePdfObject) => void;
}) {
  const t = useRedactMessages();
  return objects
    .filter((object) => !markedIds.has(object.id))
    .map((object) => (
      <div
        key={object.id}
        className={styles['delete-candidate']}
        data-delete-id={object.id}
        title={
          object.kind === 'image'
            ? t.deleteImage
            : object.preview?.trim()
              ? formatMessage(t.deleteText, { preview: object.preview.trim() })
              : object.kind === 'mark'
                ? t.deleteMark
                : t.deleteTextFallback
        }
        style={{
          position: 'absolute',
          left: `${object.rect.left}%`,
          top: `${object.rect.top}%`,
          width: `${object.rect.width}%`,
          height: `${object.rect.height}%`,
          zIndex: 12,
        }}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(object);
        }}
      />
    ));
}
