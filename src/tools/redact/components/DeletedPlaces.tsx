import { isDeleteElement, type RedactElement } from '../lib/redactElements.ts';
import PeekDots from './PeekDots.tsx';
import styles from '../PdfRedactTool.module.css';

/** Where objects were deleted on one page: unmarked, like a whiteout at rest, until the mouse is there or Peek is held (PDK-188). */
export default function DeletedPlaces({ elements, pageIndex, peekAll }: {
  elements: readonly RedactElement[];
  pageIndex: number;
  peekAll: boolean;
}) {
  return elements
    .filter(isDeleteElement)
    .filter((el) => el.pageIndex === pageIndex)
    .map((el) => (
      <div
        key={el.id}
        className={styles['deleted-place']}
        data-deleted-place
        data-peeking={peekAll || undefined}
        style={{ position: 'absolute', left: `${el.left}%`, top: `${el.top}%`, width: `${el.width}%`, height: `${el.height}%` }}
      >
        <PeekDots />
      </div>
    ));
}
