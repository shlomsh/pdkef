/**
 * PDK-179: what the saved-file check's outcome means for the download, decided in one pure place. Whether the copy
 * is held, what Fix it can do about it, and the few lines the hold shows. Reads the check's outcome; never changes it.
 */
import { formatMessage } from '#lib/text/formatMessage.ts';
import { englishRedactMessages, type RedactMessages } from '../messages.ts';
import { canCover, canRemove, detailsSurvivedText, findingText, hasStructureFinding, pageList, structureNotes, unsolidNote } from './check/checkCopy.ts';
import type { HoldReason } from '#lib/telemetry/usageEventSchema.ts';
import type { CheckOutcome } from './check/runCheck.ts';
import { foldLabel } from './check/deletedTerms.ts';
import type { CheckTerm, Finding, SavedPlace } from './check/types.ts';
import { uncoveredMatches, type SearchablePage } from './find/findMatches.ts';
import type { FindMatch, PercentBox } from './find/types.ts';
import type { PageGlyph } from './pageGlyphs.ts';
import { wordsUnderBoxes } from './textLayer.ts';
import { barePhrase } from './find/phrase.ts';
import type { RedactElement, ColorMode } from './redactElements.ts';
import type { BlurStrength } from '#editor/model/blurStrength.ts';

const touches = (a: PercentBox, b: PercentBox) =>
  a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;

/** Where on the page the word is under no box. */
const openOn = ({ original, boxes, measure }: CheckOutcome['context'], term: CheckTerm, pageIndex: number) =>
  uncoveredMatches(original.filter((page) => page.text.pageIndex === pageIndex), term.finder, boxes, measure);

/**
 * Shlomi, 2026-12-21: the hold is for what the person cannot see. A word left partly showing beside one of their
 * own boxes (Find boxed "Salary", the colon after it shows) is on their screen, so it does not hold and Fix it
 * leaves it. A finding is dropped only when every open match of its
 * word on that page touches one of their boxes; none found is kept, so an unread page never hides a finding.
 */
function unseenOnly(outcome: CheckOutcome): CheckOutcome {
  const { boxes } = outcome.context;
  const besideOwnBox = (term: CheckTerm, pageIndex: number) => {
    const onPage = boxes.filter((box) => box.pageIndex === pageIndex);
    if (onPage.length === 0) return false;
    const open = openOn(outcome.context, term, pageIndex);
    return open.length > 0 && open.every((match) => match.boxes.some((part) => onPage.some((box) => touches(part, box))));
  };
  const results = outcome.results.map((result) => ({
    ...result,
    findings: result.findings.filter((finding) => !(finding.kind === 'visible-in-picture' && besideOwnBox(result.term, finding.pageIndex))),
  }));
  return { ...outcome, results };
}

/** A word nobody sees: outside the pages (a bookmark, a file detail), hidden in a page's text, or a deletion that did not come out. */
const isUnseen = (finding: Finding): boolean => finding.kind === 'in-place' || (finding.kind === 'in-text' && finding.holds !== undefined);

/** The places with the same words the person was not asked about before the copy was made, by id (usePlacesLeft.ts). */
export type Uncounted = 'all' | readonly string[];

/** Whether the words at `match` are at one of `ids`: the note looks for a value, the check for all the words under the box. */
const isAmong = (ids: readonly string[], match: FindMatch) => ids.some((id) => {
  const [page, start, end] = id.split(/[:-]/).map(Number);
  return page === match.pageIndex && start! < match.end && match.start < end!;
});

/** A finding that is not about words in the open on a page: outside the pages, or a deletion that did not come out. */
const isOffPage = (finding: Finding) => finding.kind === 'in-place' || (finding.kind === 'in-text' && finding.holds === 'undeleted');

/** What was looked for and where it was found, for a finding with no place id. Kept with the work on the device, like the words themselves. */
const findingId = ({ label }: CheckTerm, finding: Finding) => (
  finding.kind === 'in-place' ? [finding.place, finding.pageIndex ?? '', label, finding.text] : ['page', finding.pageIndex, label]
).join('\n');

/** Everything `outcome` still asks about, by id, for the person who goes ahead anyway. */
export const letGoIds = ({ results, context }: CheckOutcome): string[] => results.flatMap(({ term, findings }) => findings.flatMap((finding) => {
  const open = isOffPage(finding) ? [] : openOn(context, term, finding.pageIndex!);
  return open.length > 0 ? open.map(({ id }) => id) : [findingId(term, finding)];
}));

/**
 * PDK-186: what of the check's outcome the person has not decided on. A word in plain sight had its question before the
 * copy was made, unless it is `uncounted`; one nobody sees did not. A place that was let go (`skipped`) is decided.
 */
export function undecided(outcome: CheckOutcome, uncounted: Uncounted, skipped: readonly string[] = []): CheckOutcome {
  const asks = (term: CheckTerm, finding: Finding) => {
    if (skipped.includes(findingId(term, finding))) return false;
    if (isOffPage(finding)) return true;
    const open = openOn(outcome.context, term, finding.pageIndex!);
    const waiting = open.filter((match) => !isAmong(skipped, match));
    if (open.length > 0 && waiting.length === 0) return false;
    return isUnseen(finding) || uncounted === 'all' || waiting.some((match) => isAmong(uncounted, match));
  };
  const { results, ...rest } = unseenOnly(outcome);
  return { ...rest, results: results.map(({ term, findings }) => ({ term, findings: findings.filter((finding) => asks(term, finding)) })) };
}

/** Why the copy is held, as categories only (PDK-181): a word found, a box not solid, a page of the wrong shape, a detail left. */
export function holdReasons({ results, unsolidPages, structure }: CheckOutcome, detailsSurvived: number): HoldReason[] {
  const reasons: HoldReason[] = [];
  if (results.some(({ findings }) => findings.length > 0)) reasons.push('word');
  if (unsolidPages.length > 0) reasons.push('box');
  if (hasStructureFinding(structure)) reasons.push('structure');
  if (detailsSurvived > 0) reasons.push('detail');
  return reasons;
}

/** The copy itself came out wrong, which is a warning; a word left somewhere is only a question (saveAsk.ts). */
export const cameOutWrong = (reasons: readonly HoldReason[]) => reasons.some((reason) => reason !== 'word');

interface FixPlan {
  /** Each word to box on its page. */
  cover: Array<{ term: CheckTerm; pageIndex: number }>;
  /** Each place to take out; one place found under two words is taken out once. */
  places: SavedPlace[];
  /** Whether doing the plan answers every finding; when false the hold says what Fix it can't do. */
  complete: boolean;
}

export function fixPlan(outcome: CheckOutcome, detailsSurvived: number): FixPlan {
  const cover: FixPlan['cover'] = [];
  const placeIndexes = new Set<number>();
  let complete = outcome.unsolidPages.length === 0
    && !hasStructureFinding(outcome.structure)
    && detailsSurvived === 0;
  for (const { term, findings } of outcome.results) {
    for (const finding of findings) {
      if (canCover(finding)) cover.push({ term, pageIndex: finding.pageIndex });
      else if (canRemove(finding) && outcome.context.saved.places[finding.placeIndex]) placeIndexes.add(finding.placeIndex);
      else complete = false;
    }
  }
  const places = [...placeIndexes].map((index) => outcome.context.saved.places[index]!);
  return { cover, places, complete };
}

const SHOWN = 4;

/** The hold's list: what is wrong with the whole file first, then each word where it was found; the rest counted. */
export function holdLines(outcome: CheckOutcome, detailsSurvived: readonly string[], messages: RedactMessages = englishRedactMessages): { lines: string[]; more: number } {
  const all = [
    unsolidNote(outcome.unsolidPages, messages),
    ...structureNotes(outcome.structure, messages),
    detailsSurvived.length > 0 ? detailsSurvivedText(detailsSurvived.join(', '), messages) : null,
    // What nobody sees leads; the words in plain sight follow.
    ...[true, false].flatMap((unseen) => outcome.results.flatMap(({ term, findings }) => findings.filter((finding) => isUnseen(finding) === unseen)
      .map((finding) => formatMessage(messages.hold.termLine, { term: term.label, finding: findingText(finding, messages) })))),
  ].filter((line): line is string => line !== null);
  return { lines: all.slice(0, SHOWN), more: Math.max(0, all.length - SHOWN) };
}

const COVERING = new Set(['blur', 'blackout', 'whiteout', 'blurStroke', 'whiteoutStroke']);

/**
 * Which of the person's marks covered each phrase, keyed by the phrase as the check labels it: the words a
 * mark touches, read the way the check's covered terms read them (`coveredTerms`), the first mark in page order
 * owning a phrase two cover. Fix it covers a repeat the way the person covered the original. Delete marks own
 * no phrase here: a Delete is a piece of the file, not a rectangle.
 */
export function markOwners<M extends PercentBox & { pageIndex: number; type: string }>(pages: readonly SearchablePage[], marks: readonly M[]): Map<string, M> {
  const owners = new Map<string, M>();
  for (const page of pages) {
    if (!page.glyphs) continue;
    const onPage = marks.filter((mark) => mark.pageIndex === page.text.pageIndex && COVERING.has(mark.type));
    if (onPage.length === 0) continue;
    wordsUnderBoxes(page.glyphs as PageGlyph[], page.geometry, onPage).forEach((words, index) => {
      const phrase = barePhrase(words.join(' '));
      if (phrase && !owners.has(phrase)) owners.set(phrase, onPage[index]!);
    });
  }
  return owners;
}

/** How a repeat is covered: the kind of mark, with the strength or colour that made it. `brushed` is the look of a brush stroke (brushEnds.ts). */
export type CoverStyle = { brushed?: true } & (
  | { type: 'blur'; strength?: BlurStrength }
  | { type: 'blackout'; color: string }
  | { type: 'whiteout'; color?: string; colorMode?: ColorMode }
);

/** The cover a mark makes, a stroke as a box of its kind that looks like one; null for a Delete, which covers nothing. */
export function coverStyleOf(mark: RedactElement): CoverStyle | null {
  const style = boxStyleOf(mark);
  return style && (('points' in mark) || ('roundEnds' in mark && mark.roundEnds)) ? { ...style, brushed: true } : style;
}

function boxStyleOf(mark: RedactElement): CoverStyle | null {
  switch (mark.type) {
    case 'blur': case 'blurStroke':
      return mark.strength === undefined ? { type: 'blur' } : { type: 'blur', strength: mark.strength };
    case 'blackout':
      return { type: 'blackout', color: mark.color ?? '#000000' };
    case 'whiteout':
      return mark.colorMode === undefined ? { type: 'whiteout', color: mark.color ?? '#ffffff' } : { type: 'whiteout', color: mark.color ?? '#ffffff', colorMode: mark.colorMode };
    case 'whiteoutStroke':
      return { type: 'whiteout', color: mark.color ?? '#ffffff' };
    default:
      return null;
  }
}

/**
 * Shlomi, 2026-12-21: a repeat of something the person removed with Delete is deleted the same way where the file
 * stores it as its own piece (the same text, spacing and case aside), so the page keeps its text. One inside a
 * longer line, or whose piece is already marked, is pointed at for the person to delete or cover. A covered word
 * goes to the boxes (`boxed`).
 */
export function deleteRepeats<P extends { id: string; pageIndex: number; kind: string; preview?: string }>(
  cover: ReadonlyArray<{ term: CheckTerm; pageIndex: number }>,
  pieces: readonly P[],
  marked: ReadonlySet<string>,
): { pieces: P[]; pointAt: Array<{ label: string; pageIndex: number }>; boxed: Array<{ term: CheckTerm; pageIndex: number }> } {
  const chosen = new Map<string, P>();
  const pointAt: Array<{ label: string; pageIndex: number }> = [];
  const boxed: Array<{ term: CheckTerm; pageIndex: number }> = [];
  for (const entry of cover) {
    if (entry.term.source !== 'deleted') { boxed.push(entry); continue; }
    const want = foldLabel(entry.term.label);
    const own = pieces.filter((piece) => piece.pageIndex === entry.pageIndex && piece.kind !== 'image'
      && !marked.has(piece.id) && foldLabel(barePhrase(piece.preview ?? '')) === want);
    if (own.length === 0) pointAt.push({ label: entry.term.label, pageIndex: entry.pageIndex });
    for (const piece of own) chosen.set(piece.id, piece);
  }
  return { pieces: [...chosen.values()], pointAt, boxed };
}

/** The hold's note for the Delete repeats Fix it leaves, one per word with its pages. */
export function pointAtLines(pointAt: ReadonlyArray<{ label: string; pageIndex: number }>, messages: RedactMessages = englishRedactMessages): string[] {
  const pagesOf = new Map<string, number[]>();
  for (const { label, pageIndex } of pointAt) pagesOf.set(label, [...(pagesOf.get(label) ?? []), pageIndex]);
  return [...pagesOf].map(([term, pages]) => {
    const sorted = [...new Set(pages)].sort((a, b) => a - b);
    return formatMessage(sorted.length === 1 ? messages.hold.pointAtOne : messages.hold.pointAtMany, { term, pages: pageList(sorted, messages) });
  });
}
