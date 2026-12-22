import { useCallback, useRef } from 'preact/hooks';
import { openThumbnailSource } from '#lib/pdf/thumbnails.js';

export interface GridSource {
  id: number;
  file: File;
  pageCount: number | null;
  error: 'encrypted' | 'unreadable' | 'moved' | null;
}

/** The bytes a tool already holds for a file. They stay the tool's own: whoever reads them takes a copy. */
export type ReadBytes = (file: File) => Promise<ArrayBuffer>;

interface RenderOptions { width?: number; type?: string; quality?: number; signal?: AbortSignal }

/** Draws one page of a file in the grid to a data URL. */
export type DrawPage = (entry: Pick<GridSource, 'id' | 'file'>, pageIndex: number, opts: RenderOptions) => Promise<string>;

interface ThumbnailSource {
  pageCount: number;
  /** Every page's width / height, read without rendering. */
  aspects?: () => Promise<number[]>;
  render: (pageIndex: number, opts: RenderOptions) => Promise<string>;
  destroy: () => Promise<void>;
}

/* One pdf.js document per file, opened the first time a page or an aspect needs it, and shared by the grid's
   thumbnails and the large preview, so opening a page large never reads the file again (PDK-211). */
export function useThumbnailSources(readBytes?: ReadBytes) {
  const sources = useRef(new Map<number, { source: Promise<ThumbnailSource>; controller: AbortController }>());
  const sourceFor = useCallback((entry: { id: number; file: File }) => {
    let held = sources.current.get(entry.id);
    if (!held) {
      const controller = new AbortController();
      const read = readBytes && (() => readBytes(entry.file));
      held = { source: openThumbnailSource(entry.file, read) as Promise<ThumbnailSource>, controller };
      sources.current.set(entry.id, held);
    }
    return held;
  }, [readBytes]);

  const drawPage = useCallback<DrawPage>(async (entry, pageIndex, opts) => {
    const held = sourceFor(entry);
    let source: ThumbnailSource;
    try {
      source = await held.source;
    } catch (err) {
      // The file left the grid, or the person left the page: opening it again would be for no one, and nothing would close it.
      if (held.controller.signal.aborted || opts.signal?.aborted) throw err;
      // expected: an open that failed once (a time limit, code that did not load) gets one more try when a person asks for the page; a second failure is the caller's to report
      if (sources.current.get(entry.id) === held) sources.current.delete(entry.id);
      source = await sourceFor(entry).source;
    }
    return source.render(pageIndex, opts);
  }, [sourceFor]);

  return { sources, sourceFor, drawPage };
}
