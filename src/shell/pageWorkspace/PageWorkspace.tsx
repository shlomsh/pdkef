import type { ComponentChildren, JSX, Ref } from 'preact';
import styles from './PageWorkspace.module.css';

export { styles as workspaceStyles };

interface PageWorkspaceProps {
  /** Attributes for the outermost element (a tool's ready / restored hooks). */
  rootAttrs?: JSX.HTMLAttributes<HTMLDivElement> & Record<string, unknown>;
  /** Below 1024px, above the pages: the files as a sticky bar (chips, quiet Download, done strip). */
  phoneBar?: ComponentChildren;
  /** Below 1024px, under the bar: the controls the rail carries on desktop. */
  phoneControls?: ComponentChildren;
  /** Coarse-pointer drag hint, already localized; nothing renders when empty. */
  touchHint?: string | false;
  /** With `headingFirst`, below 768px: a passing note that takes the hint's
   * line while it is set (Merge's "Picked up where you left off"). */
  hintNote?: ComponentChildren;
  /** With `headingFirst`, below 768px: the hint's line keeps its height with
   * nothing to show, so nothing under it moves when a note leaves (QUAL-10). */
  keepHintLine?: boolean;
  /** The document heading's content. */
  heading: ComponentChildren;
  /** The header's right-hand slot: Undo and Redo, a one-off sentence. */
  headerStatus?: ComponentChildren;
  /** Under the header: errors, then the PageGrid. */
  children?: ComponentChildren;
  /** The rail's scrolling region (hidden below 1024px). */
  railContent?: ComponentChildren;
  /** A passing line (a failed hand-off, the install line). On desktop it sits above the pinned region's
   * divider, so its coming never moves Download; below 1024px it follows the completion row. */
  railNote?: ComponentChildren;
  /** The rail's pinned region, at the rail's foot under a divider: the Download element and what goes with it. */
  railPinned?: ComponentChildren;
  /** The stage fit measures the layout and the document column. */
  layoutRef?: Ref<HTMLDivElement>;
  /** The whole frame: the phone bar, the document and the rail, for anything
   * that has to see all three at once (Merge's linked highlight). */
  rootRef?: Ref<HTMLDivElement>;
  documentRef?: Ref<HTMLDivElement>;
  /** Below 1024px, the header comes first, then the phone bar, the two pinned
   * together under the app bar; the hint and the phone controls follow and
   * scroll with the pages, inside the document column. Merge's phone header
   * (Shlomi, 2026-12-17, docs/merge-phone-header.md). */
  headingFirst?: boolean;
}

/**
 * The frame around a tool's page grid (GRID-02, moved from Merge): a document
 * column (header, then the pages) beside a rail, with the phone bar above on
 * narrow screens. Every region is a slot; the tool owns what goes in it.
 */
export default function PageWorkspace({
  rootAttrs,
  phoneBar,
  phoneControls,
  touchHint,
  hintNote,
  keepHintLine = false,
  heading,
  headerStatus,
  children,
  railContent,
  railNote,
  railPinned,
  layoutRef,
  rootRef,
  documentRef,
  headingFirst = false,
}: PageWorkspaceProps) {
  // A state that stands in for the document (a locked file) has no heading: no empty row above it.
  const docHeader = (heading != null || headerStatus != null) && (
    <div class={styles['doc-header']} data-sticky-top>
      <div class={styles['heading-row']}>{heading}</div>
      <div class={styles['doc-header-right']}>{headerStatus}</div>
    </div>
  );
  const note = headingFirst ? hintNote : undefined;
  const keep = headingFirst && keepHintLine;
  const hint = (note || touchHint || keep) ? (
    <p
      class={styles['touch-drag-hint']}
      data-note={note ? '' : undefined}
      data-keep={keep ? '' : undefined}
    >
      {note || touchHint || null}
    </p>
  ) : null;
  return (
    <div class={`${styles.layout}${headingFirst ? ` ${styles['heading-first']}` : ''}`} ref={rootRef} {...rootAttrs}>
      {!headingFirst && (
        <>
          {phoneBar}
          {phoneControls}
          {hint}
        </>
      )}

      <div class={styles.main} ref={layoutRef}>
        <div class={styles.document} ref={documentRef}>
          {headingFirst ? (
            <>
              <div class={styles['pinned-head']} data-sticky-top>
                {docHeader}
                {phoneBar}
              </div>
              {hint}
              {phoneControls}
            </>
          ) : docHeader}
          {children}
        </div>

        <div class={styles.rail} data-rail>
          <div class={styles['rail-top']}>
            <div class={styles['rail-scroll']}>{railContent}</div>
          </div>
          {railNote != null && <div class={styles['rail-note']}>{railNote}</div>}
          <div class={styles['rail-pinned']} data-rail-pinned>{railPinned}</div>
        </div>
      </div>
    </div>
  );
}
