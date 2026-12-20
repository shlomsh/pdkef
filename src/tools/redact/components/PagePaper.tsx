import { useEffect, useRef } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { PageSizePt } from '../hooks/usePageSizesPt.ts';
import styles from '../PdfRedactTool.module.css';

/** The shape a page holds until its size is known: an A4 sheet. */
const A4: PageSizePt = { width: 595, height: 842 };

/**
 * The paper a page is drawn on. It keeps the page's place whether or not the page is drawn, so nothing moves when a far
 * page is let go and drawn again (PDK-165). `children` is the page's canvas, there only while the page is drawn.
 */
export default function PagePaper({ index, size, drawn, onPainted, onReleased, children }: {
  index: number;
  size: PageSizePt | undefined;
  drawn: boolean;
  onPainted: (index: number) => void;
  onReleased: (index: number) => void;
  children: ComponentChildren;
}) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const paper = ref.current;
    if (!drawn || !paper) return undefined;
    const canvas = paper.querySelector<HTMLCanvasElement>('canvas');
    const painted = () => onPainted(index);
    paper.addEventListener('page-painted', painted);
    return () => {
      paper.removeEventListener('page-painted', painted);
      onReleased(index);
      // A canvas with no pixels gives its memory back at once, not when the browser next tidies up.
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
    };
  }, [drawn, index]);

  const { width, height } = size ?? A4;
  return (
    <div ref={ref} className={styles['page-paper']} style={size || !drawn ? { aspectRatio: `${width} / ${height}` } : undefined}>
      {children}
    </div>
  );
}
