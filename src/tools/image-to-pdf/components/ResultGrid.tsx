import type { ComponentChildren, Ref } from 'preact';
import type { ImageToPdfMessages } from '../messages';
import layoutStyles from '#shell/loadedLayout.module.css';
import styles from '../PdfImageToPdfTool.module.css';
import AddImagesTile from './AddImagesTile.tsx';
import ImageTile from './ImageTile.tsx';

interface GridEntry {
  id: number;
  file: { name: string };
  thumbnail: string;
}

interface ResultGridProps {
  t: ImageToPdfMessages;
  entries: GridEntry[];
  /** The output name over the pages; absent below 1024px, where the first row has it. */
  heading?: ComponentChildren;
  listRef: Ref<HTMLUListElement>;
  onTileKeyDown: (event: KeyboardEvent, id: number) => void;
  onRemove: (id: number) => void;
}

export default function ResultGrid({ t, entries, heading, listRef, onTileKeyDown, onRemove }: ResultGridProps) {
  return (
    <div class={`${styles.result} ${layoutStyles.stage} ${layoutStyles.band}`}>
      {heading}
      <p class="sr-only" id="reorder-hint">
        {t.reorderHint}
      </p>
      <ul class={styles.grid} ref={listRef} aria-describedby="reorder-hint">
        {entries.map((entry, index) => (
          <ImageTile
            key={entry.id}
            id={entry.id}
            name={entry.file.name}
            thumbnail={entry.thumbnail}
            index={index}
            total={entries.length}
            t={t}
            onKeyDown={onTileKeyDown}
            onRemove={onRemove}
          />
        ))}
        <AddImagesTile label={t.addImages} />
      </ul>
    </div>
  );
}
