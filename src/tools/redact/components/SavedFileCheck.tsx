import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import type { ChangePiece } from '../lib/details/describeDetails.ts';
import pdfToolStyles from '#shell/PdfTool.module.css';
import styles from './SavedFileCheck.module.css';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import {
  canCover,
  canRemove,
  detailsChangedText,
  detailsSurvivedText,
  findingText,
  unsolidNote,
  structureNotes,
} from '../lib/check/checkCopy.ts';
import type { InPlaceFinding } from '../lib/check/checkCopy.ts';
import { checkView } from '../lib/check/checkView.ts';
import type { CheckTerm } from '../lib/check/types.ts';
import type { SavedFileCheckState } from '../hooks/useSavedFileCheck.ts';

const MARK = '\u0001';

/** The copy's sentence with each name in its own `<bdi>`, so a Hebrew name can't reorder its neighbours. */
function withPieces<T>(sentence: (pieces: string) => string, pieces: readonly T[], render: (piece: T) => ComponentChildren) {
  const [lead, tail] = sentence(MARK).split(MARK);
  return (
    <>
      {lead}
      {pieces.map((piece, i) => (
        <>
          {i > 0 && ', '}
          {render(piece)}
        </>
      ))}
      {tail}
    </>
  );
}

/**
 * RED-17: the check of the saved file, under the export actions. It reports
 * what it found and where; it never says a term is absent (checkCopy.ts).
 */
export default function SavedFileCheck({
  state,
  onSearch,
  onCover,
  onRemove,
  removing = false,
  note = null,
  detailsChanged = [],
  detailsSurvived = [],
  onReviewDetails,
}: {
  state: SavedFileCheckState;
  onSearch: (text: string) => void;
  onCover: (term: CheckTerm, pageIndex: number) => void;
  /** RED-25: take one place outside page text out of the saved file. */
  onRemove?: (finding: InPlaceFinding) => void;
  removing?: boolean;
  /** What the last Remove it did, said plainly. */
  note?: string | null;
  /** RED-59: the person's detail changes, empty when none. */
  detailsChanged?: readonly ChangePiece[];
  /** RED-59: labels of edited details that are still in the saved file. */
  detailsSurvived?: readonly string[];
  onReviewDetails?: () => void;
}) {
  const t = useRedactMessages();
  const [query, setQuery] = useState('');
  const [opened, setOpened] = useState(false);
  if (state.status === 'idle') return null;
  if (state.status === 'checking') {
    return <p className={pdfToolStyles['hint-message']} role="status">{t.check.checking}</p>;
  }
  if (state.status === 'failed') {
    return <p className={pdfToolStyles['hint-message']} role="status">{t.check.failed}</p>;
  }

  if (state.status === 'updated') {
    return <p className={pdfToolStyles['hint-message']} role="status">{t.check.updated}</p>;
  }

  const { outcome, typed } = state;
  const { saved, original } = outcome.context;
  const view = checkView({
    results: outcome.results,
    typed,
    pageCount: saved.pages?.length || original.length,
    picturePages: saved.picturePages,
    unsolidPages: outcome.unsolidPages,
    structure: outcome.structure,
    detailsSurvived: detailsSurvived.length,
    hasNote: Boolean(note),
  }, t);
  const unsolid = unsolidNote(outcome.unsolidPages, t);
  const shape = structureNotes(outcome.structure, t);

  return (
    <section className={styles.check} aria-label={t.checkLabel} data-saved-file-check>
      {unsolid && <p className={styles.danger} role="alert">{unsolid}</p>}
      {shape.map((line) => <p key={line} className={styles.danger} role="alert" data-check-structure>{line}</p>)}
      {note && <p className={styles.note} role="status" data-check-removed>{note}</p>}
      {detailsSurvived.length > 0 ? (
        <p className={styles.danger} role="alert" data-details-survived>
          {withPieces((labels) => detailsSurvivedText(labels, t), detailsSurvived, (label) => <bdi>{label}</bdi>)}
        </p>
      ) : (
        detailsChanged.length > 0 && (
          <p className={styles.details} data-details-changed>
            {withPieces((summary) => detailsChangedText(summary, t), detailsChanged, ({ name, verb }) => <><bdi>{name}</bdi> {t.details.verbs[verb]}</>)}
            <button type="button" className={styles.review} onClick={onReviewDetails}>{t.details.review}</button>
          </p>
        )
      )}
      {view.lines.map((line) => <p key={line} className={styles.note}>{line}</p>)}
      <details className={styles.more} open={view.expanded || opened} data-check-more onToggle={(event) => setOpened((event.currentTarget as HTMLDetailsElement).open)}>
        <summary className={styles.summary}>{t.check.searchSummary}</summary>
        <p className={styles.lead}>{t.check.lead}</p>
      {view.rows.length > 0 && (
        <ul className={styles.terms}>
          {view.rows.map(({ term, findings }) => (
            <li key={`${term.source}:${term.label}`} data-check-term={term.label}>
              <span className={styles.term}>&ldquo;{term.label}&rdquo;</span>
              {findings.length === 0 ? (
                <span className={styles.finding}>{t.check.noMatch}</span>
              ) : (
                <ul className={styles.findings}>
                  {findings.map((finding) => (
                    <li key={finding.kind === 'in-place' ? `place:${finding.placeIndex}` : findingText(finding, t)} className={styles.finding}>
                      {findingText(finding, t)}
                      {canCover(finding) && (
                        <button type="button" className={styles.cover} onClick={() => onCover(term, finding.pageIndex)}>
                          {t.check.coverIt}
                        </button>
                      )}
                      {onRemove && canRemove(finding) && (
                        <button type="button" className={styles.cover} disabled={removing} onClick={() => onRemove(finding)}>
                          {removing ? t.check.removing : t.check.removeIt}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
      {view.rows.some(({ findings }) => findings.some(canCover)) && <p className={styles.note}>{t.check.coverItNote}</p>}
      <form
        className={styles.search}
        onSubmit={(event) => {
          event.preventDefault();
          onSearch(query);
          setQuery('');
          setOpened(true);
        }}
      >
        <label className={styles.label}>
          {t.check.searchLabel}
          <input
            className={styles.input}
            type="search"
            value={query}
            onInput={(event) => setQuery((event.currentTarget as HTMLInputElement).value)}
          />
        </label>
        <button type="submit" className={styles.submit} disabled={!query.trim()}>{t.check.searchButton}</button>
      </form>
      </details>
    </section>
  );
}

