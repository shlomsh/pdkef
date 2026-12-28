/**
 * RED-17 contract: check the saved file. Everything here but the adapters
 * (`readSavedFile.ts`, `renderBoxes.ts`) is pure, so it runs the same in a unit
 * test, a corpus script in Node, and the island.
 *
 *   original pages + boxes ──coveredTerms──▶ CheckTerm[] (plus Find's and typed terms)
 *   saved bytes ──readSavedFile──▶ SavedFile
 *   terms + original + boxes + SavedFile ──checkSavedFile──▶ TermResult[]
 *   saved page render + boxes ──boxSolidity──▶ BoxSolidity[]
 *
 * Nothing here ever reports that a term is absent. A term with no findings
 * means only that no match was found in the text we could read; the UI says
 * so, names the picture pages, and leaves the decision to the person.
 */
import type { SearchablePage } from '../find/findMatches.ts';
import type { Finder, PercentBox } from '../find/types.ts';

/** Where a term came from: under a box, a deleted text run, a Find search, or typed in the check. */
export type TermSource = 'covered' | 'deleted' | 'find' | 'typed';

export interface CheckTerm {
  /** What the person sees: the covered or deleted text, the Find term, or the preset's label. */
  label: string;
  source: TermSource;
  finder: Finder;
  /** PDK-204: the page of each deletion of this text, so a deletion that did not come out is told from a repeat. */
  deletedOn?: readonly number[];
}

/** A box the person drew, in page-percent units. */
export interface CheckBox extends PercentBox {
  pageIndex: number;
  type: 'blur' | 'blackout' | 'whiteout';
  /** Fill colour of a blackout or whiteout, `#rrggbb`. */
  color?: string;
  /** PDK-182: what a white brush stroke painted. It is a `blur` here, never checked itself, but it does end on top of a box drawn before it. */
  stroke?: { color: string; points: readonly (readonly [number, number])[]; sizePt: number };
}

/** Places outside page text where a secret can sit. */
export type PlaceKind =
  | 'field'
  | 'comment'
  | 'link'
  | 'bookmark'
  | 'title'
  | 'author'
  | 'subject'
  | 'keywords'
  | 'metadata'
  | 'attachment'
  /** A part of the file no page shows (RED-49): an old revision's leftovers,
   * an orphaned stream. One place for all of them, since Remove it drops them together. */
  | 'unused';

export interface SavedPlace {
  kind: PlaceKind;
  text: string;
  /** Set for page-bound places (a field, a comment). */
  pageIndex?: number;
  /** False for a place Remove it cannot take out alone (a form field's name).
   * Absent means removable. */
  removable?: boolean;
}

/** What `readSavedFile` reads from the saved bytes. */
export interface SavedFile {
  /** Each saved page's text, visible and invisible, as Find reads it. */
  pages: SearchablePage[];
  places: SavedPlace[];
  /** Pages saved as a picture, or whose content is a picture (a scan):
   * text search can't see what they show. Sorted, zero-based. */
  picturePages: number[];
  attachmentCount: number;
  /** PDK-251: the parts no page shows could not be read, so `places` says nothing about them. */
  unusedPartsUnread?: true;
}

/** PDK-251: what the check could not read. The rest of it stands, but it is no clean check. */
export interface UnreadParts {
  /** The saved file's shape (`savedStructure.ts`). */
  structure: boolean;
  /** The parts of the saved file no page shows. */
  unusedParts: boolean;
  /** Pages, zero-based, where the words under the boxes could not be read, so nothing looked for them elsewhere. */
  coveredWords: number[];
}

export type UndrawnKind = 'image' | 'form' | 'font' | 'other' | 'unread';

/** PDK-176: what the saved file is made of (`savedStructure.ts`). Both empty on a file Redact wrote right. */
export interface SavedStructure {
  /** Page objects in the file that are not in its page list, so no viewer shows them. */
  hiddenPages: number;
  /** Covered pages, zero-based and sorted, that draw more than their one picture. */
  notOnlyPicture: number[];
  /** PDK-178: kept pages, zero-based and sorted, whose resources (or a form's they reach) list a part their content never draws. Read only when some page was saved as a picture. */
  undrawnParts: number[];
  /**
   * What those lists hold that nothing draws, sorted, for the report only (no page, no name): `image`, `form`,
   * `font`, `other`, or `unread` when some content on a page could not be read, so nothing is known to be drawn.
   * Absent when there is no such page; it says what the first list found on each page holds, not all of them, so a kind's absence proves nothing.
   */
  undrawnKinds?: UndrawnKind[];
  /**
   * PDK-180: what the saved file's form holds that no kept page shows, sorted: `field` (a field
   * with no widget a kept page lists), `DR/<Category>/<Name>` (a default resource no field's /DA
   * names), `XFA`. Read only when some page was saved as a picture.
   */
  unshownFormParts: string[];
}

export type Finding =
  /** In the original, under no box, on a page that is now a picture. */
  | { kind: 'visible-in-picture'; pageIndex: number }
  /** Found in a saved page's text. `holds` says why it must hold the copy (PDK-204): nobody sees it there, or it was
   * deleted there and did not come out. Without it the word is in plain sight. */
  | { kind: 'in-text'; pageIndex: number; holds?: 'unseen' | 'undeleted' }
  /** Found in a place outside page text. `placeIndex` is that place's index in
   * `SavedFile.places`, and `text` its text, so a caller can hand the place
   * back unchanged (to `removePlaces`). */
  | { kind: 'in-place'; place: PlaceKind; pageIndex?: number; text: string; placeIndex: number; removable?: boolean };

export interface TermResult {
  term: CheckTerm;
  /** In page order, then place order. Empty means no match was found in what
   * could be read, never that the term is absent. */
  findings: Finding[];
}

export interface BoxSolidity {
  /** Index into the boxes passed in. */
  boxIndex: number;
  /** True when every pixel inside the box's inset area is its fill colour,
   * within tolerance. Blur boxes are not checked and never appear here. */
  solid: boolean;
}
