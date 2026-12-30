import { signFeedbackUrl } from '../../lib/signFeedbackUrl.ts';
import type { SignMessages } from '#editor/registry/messages.ts';
import type { ElementType, SignToolType } from '#editor/model/editorModel.ts';
import type { FieldNavigation } from '../../hooks/useFieldNavigation.ts';
import type { FormDetectionState } from '../../hooks/useFormFieldRegions.ts';

/** Nothing claimed about the document yet - the toolbar's own tests and any
 * caller that does not run the detector get this and say nothing. */
export const NO_FORM_DETECTION: FormDetection = { state: 'pending', count: 0, detail: null };

/** What the detector found, as the toolbar needs it: the state of the one walk
 * per file, and how many regions it came back with. Regions themselves never
 * reach the toolbar - a count is the whole of what the copy may say, and a
 * label out of somebody's form is document content. */
export interface FormDetection {
  state: FormDetectionState;
  count: number;
  /**
   * One sanitised line naming what the walk died of, when it died - the only
   * automatic content of the report the status line links to. Null in every other state.
   * `formDetectionDetail.ts` is what makes it safe to carry; nothing else may
   * put an error into this field.
   */
  detail?: string | null;
}

// PdfSignTool.tsx builds the real one (it owns the state useFieldNavigation
// needs); this is only what a caller that never detected any fields - or a
// unit test that mounts PdfWorkspace or SignToolbar on its own - falls back to:
// a fixed "nothing to do here" value rather than an optional prop every read
// site has to guard.
export const NOOP_FIELD_NAVIGATION: FieldNavigation = {
  hasFields: false,
  hasTickBoxes: false,
  hasNext: false,
  hasPrevious: false,
  direction: 'ltr',
  goToNext: () => {},
  goToPrevious: () => {},
};

// FORM-11: the detector's report, worded here because TOOL_COPY owns every
// tool-facing string (CLAUDE.md's editor rule) and `t` is where a locale's
// edition of it arrives. Four states, three of them things worth saying:
//   - pending and done: null. No count, no "none found": the detector
//     drives fill mode and says nothing about the document.
//   - failed: an answer about us - the detector ran on this file and threw.
//   - unavailable: the detector never loaded, which a shell cached before a
//     deploy causes and reopening the page usually clears. It is the one a
//     person can do something about, so it is the only one whose second
//     sentence is an instruction rather than a pointer.
//   - not-started: its inputs were not all there and it never ran. Nothing
//     is thrown on that path, so this line is the only evidence that
//     exists, which is why it says so rather than staying quiet.
// Keeping all five apart is the point: before FORM-11 they were one
// silence. See useFormFieldRegions.ts's `detection`.
export function fieldSummaryOf(formDetection: FormDetection, t: SignMessages) {
  return {
    problem: formDetection.state === 'failed'
      || formDetection.state === 'unavailable'
      || formDetection.state === 'not-started',
    // A failed or unstarted check ends in a link to the prefilled report.
    action: formDetection.state === 'failed' || formDetection.state === 'not-started'
      ? { label: t.fieldsCheckDetailsLink, href: signFeedbackUrl(formDetection.detail ?? null) }
      : undefined,
    text: (() => {
      if (formDetection.state === 'pending') return null;
      if (formDetection.state === 'not-started') return t.fieldsCheckNotStarted;
      if (formDetection.state === 'unavailable') return t.fieldsCheckUnavailable;
      if (formDetection.state === 'failed') return t.fieldsCheckFailed;
      // A clean run is silent: Sign never claims what a form has or needs.
      return null;
    })(),
  };
}

// The chevrons keep typing's company: they exist to move between fields you
// are filling, so standing over an idle document they were two controls for
// a job nobody had started (Shlomi, 2026-09-20, on the live /sign/ - the
// first iPhone where detection worked at all, so the first time anyone saw
// them at rest). They arrive with Text or Date and leave with them.
//
// `selectedTool` alone will not do. A tool is one-shot and disarms on the
// placement that opens the very first field (useWorkspaceGestures.ts's four
// DISARM_TOOL sites), so gating on it alone would take the control away at
// exactly the moment "tap a field, type, Next, type" begins. A selected text
// box is the same context under another name, and it is what the person is
// holding for the whole of that loop.
//
// Within that context the control still never blinks on desktop: `hasFields`
// and this gate both hold steady across a move, and only `disabled` changes
// as either end of the order is reached (FieldNavigation.hasFields, and the
// `fieldNav` prop doc in EditorToolStatus.tsx). On a touch device it blinks
// exactly once more, deliberately: it steps aside the moment an edit session
// opens (`state.editingElementId`), because that is the moment
// `DraggableWrapper.tsx`'s own Previous/Next, anchored to the element, takes
// over the job - see SignToolbar.tsx's `isCoarsePointer` comment. Selecting a box
// without opening it (a tap that only activates, not edits) still shows this
// one, same as always.
export function fieldNavOf({ enabled, fieldNavigation, selectedTool, activeType, elementNavTakesOver, t }: {
  /** Fill mode is on (`useFill`). */
  enabled: boolean;
  fieldNavigation: FieldNavigation;
  selectedTool: SignToolType | null;
  activeType: ElementType | undefined;
  /** A touch device with an edit session open: the element grows its own pair. */
  elementNavTakesOver: boolean;
  t: SignMessages;
}) {
  const fillingFields = selectedTool === 'text' || selectedTool === 'date' || activeType === 'text';

  // Off in fill mode (docs/sign-fill-mode.md): the platform's own next/
  // previous (iOS's keyboard arrows, Tab) does the hopping there instead.
  return !enabled && fieldNavigation.hasFields && fillingFields && !elementNavTakesOver ? {
    hasNext: fieldNavigation.hasNext,
    hasPrevious: fieldNavigation.hasPrevious,
    onNext: fieldNavigation.goToNext,
    onPrevious: fieldNavigation.goToPrevious,
    direction: fieldNavigation.direction,
    nextLabel: t.nextFieldLabel,
    previousLabel: t.previousFieldLabel,
  } : null;
}
