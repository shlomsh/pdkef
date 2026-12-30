import type { ComponentChildren } from 'preact';
import type { ToolId } from '#lib/app/toolIds.ts';
import FeedbackLink from '#shell/feedback/FeedbackLink.tsx';
import styles from './SignToolbar.module.css';
import { formatMessage } from '#lib/text/formatMessage.ts';

/** What an armed tool says, in each toolbar's TOOL_COPY. `actionTouch` is the same instruction
 * for a coarse pointer: "Tap" and "Tap and drag" instead of "Click" and "Click and drag", and short enough to stay within two
 * lines beside the keep-on switch (and Sign's field arrows) on a phone. Both are rendered and CSS
 * shows one (`.action-touch`, SignToolbar.module.css), so the hidden reservation rows measure
 * whichever one this device actually shows. */
export type ToolCopy = { action: string; actionTouch: string; button: string };

type FieldSummary = { text: string | null; problem: boolean; action?: { label: string; tool: ToolId } };

/** The detector's row of the status stack; see the long comment where it is placed. */
function FieldsRow({ summary, shown }: { summary: FieldSummary; shown: boolean }) {
  const { text, problem, action } = summary;
  return (
    <div
      className={`${styles['help-row']} ${styles['help-fields']}${problem ? ` ${styles['help-fields-problem']}` : ''} ${shown ? styles['help-shown'] : styles['help-spare']}`}
      data-help-row="fields"
      data-shown={shown ? true : undefined}
      data-problem={problem ? true : undefined}
      role="status"
    >
      <span>
        {text}
        {action && (
          <>
            {' '}
            <FeedbackLink tool={action.tool} moment="error" className={styles['help-fields-link']} tabIndex={shown ? undefined : -1}>{action.label}</FeedbackLink>
          </>
        )}
      </span>
    </div>
  );
}

/**
 * The editor hint line, shared by the Sign and Redact toolbars: what the armed
 * tool is waiting for, and the one control that turns repeat placement on and
 * off again.
 *
 * The chip is not decoration. A locked tool used to be escapable only by
 * pressing Escape or by knowing that clicking its button again disarms it, and
 * a phone has neither an Escape key nor any way to discover the second one -
 * so on touch, "keep adding" was a state you could enter by accident and not
 * get out of. One visible control, in the line that is already explaining the
 * tool, says both halves out loud on every device.
 *
 * It is a real switch - `role="switch"`, one stable label, state carried by the
 * knob - and the three things that made it one are each worth not undoing:
 *   - **It toggles one setting, and toggling it back undoes it.** Two earlier
 *     versions ("Keep adding" / "Stop", then "Keep X on" / "Turn X off") only
 *     looked like toggles: pressing the second one disarmed the tool *entirely*
 *     rather than returning it to one-shot, so pressing twice did not put you
 *     back where you started. It was worse than asymmetric - disarming drops
 *     this whole line for the idle tip, so the control deleted itself from
 *     under the pointer that had just clicked it, with nothing to click to get
 *     back. Switching off now leaves the tool armed for one placement, which is
 *     the state it was in before you switched on. Stopping entirely is a
 *     statement about the tool, and belongs where the tool does: its own
 *     toolbar button, or Escape.
 *   - **Never a bare verb.** "Keep adding" was simply wrong on Redact's Delete
 *     tool, which adds nothing - it takes a run out of the file. Naming the
 *     button instead of the action sidesteps every per-tool verb, and it is
 *     also the only version that says *which* of the eight tools the chip is
 *     about, which "Stop" never did. As a switch label it reads the way
 *     "Keep me signed in" does: the setting, not the next action, so it can
 *     hold still while the knob moves.
 *   - **The shortcut is visible, not just in a title.** Double-click was
 *     discoverable only by accident, and a `title` is not an affordance - it
 *     needs a hover the device may not have. See `.status-hint`, which is why
 *     the hint renders only where the gesture it describes actually exists.
 *
 * The caller owns every tool-facing string (`copy`), so a rename of an internal
 * tool id can never rewrite the UI copy - see TOOL_COPY in each toolbar.
 *
 * @param {object|null} props.copy - { action, button } for the armed tool, or null when idle
 * @param {boolean} props.locked - whether the armed tool stays on across placements
 * @param {function} props.onToggleKeepOn - flip that setting, leaving the tool armed either way
 * @param {boolean} [props.showKeepOn] - false for a tool that stays armed anyway (Redact's brush, RED-42):
 *   no switch and no "or double-click" hint, which names the same setting. The hidden
 *   reservations keep both, so the row's reserved height does not change
 * @param {any} props.idle - what to say when no tool is armed
 * @param {ToolCopy[]} [props.reserveCopies] - every other tool
 *   this toolbar can arm, rendered hidden purely to hold the row's height steady - see the
 *   comment on `.help` in SignToolbar.module.css for why arming needs this at all.
 * @param {any} [props.override] - something that takes the slot over for a while (Redact's
 *   undo chip). It is rendered *inside* the same stack, over the same reservations, rather
 *   than in place of this component: a chip mounted instead of the stack was a row of its own
 *   height, so the toolbar under it moved when the chip appeared and again, 5s later with no
 *   input to excuse it, when the chip went.
 * @param {object} [props.fieldSummary] - `{ text, problem, action? }`: what the form-field detector
 *   found in this document, already worded by the caller (Sign), and whether what it found is a
 *   result or a failure. Undefined for a toolbar with no detector at all (Redact), which renders
 *   nothing; `text` null while the walk is still running. It is one of the stack's rows, and
 *   shows at rest - the answer belongs to the document, not to whichever tool happens to be
 *   armed, and having no surface at rest is what made a working detector look broken three
 *   separate times (FORM-11). `problem` is not a colour - it is whether this is a result or a
 *   failure, which decides whether the phone's one shared row is worth spending on it and
 *   whether the slot counts as live (see `.help-fields` and the row itself).
 *   `action` is an optional way to the private feedback form after the text ({ label, tool }); it is
 *   not tabbable while the row is only holding space for the stack's height.
 * @param {object|null} [props.fieldNav] - Sign's Next/Previous across detected fields
 *   (MOBI-06), null for Redact. Unlike `override` it is not part of the stack at all: it sits
 *   beside whichever row the stack is showing. When it mounts is entirely the caller's policy -
 *   Sign mounts it for as long as somebody is filling fields in a document that has some
 *   (`fillingFields` in Sign's toolbarStatus.ts), and within one such spell it stays mounted with only its
 *   two buttons' `disabled` changing, as the person reaches either end of the order. It un-mounts
 *   again on a touch device for the one spell where a text box is actually being typed into
 *   (MOBI-16's follow-up), because `DraggableWrapper.tsx` grows its own Previous/Next anchored to
 *   that element and this copy would just be redundant chrome over the identity row -
 *   SignToolbar.tsx's `elementNavTakesOver` is the gate. It is never mounted over an idle document
 *   (e114c8c); `reserveFieldNav` below keeps the mount from moving anything. Its `direction` is the document's,
 *   not this component's `dir`, and goes on the `.field-nav` element so the arrows point the way
 *   they travel even when the two disagree - see SignToolbar.module.css.
 * @param {boolean} [props.reserveFieldNav] - true while the document has any detected field
 *   (SignToolbar.tsx's `fieldNavigation.hasFields`). While `fieldNav` is absent, the row reserves
 *   its height and width so arming Text or Date cannot move the toolbar (SIGN-30; the reason and
 *   the rejected alternatives are on `.help-reserve-nav` in SignToolbar.module.css).
 */
export default function EditorToolStatus({
  copy,
  locked,
  onToggleKeepOn,
  showKeepOn = true,
  idle,
  reserveCopies = [],
  override = null,
  // LOC-09 stage 1: individual label props, not a whole message catalogue -
  // this component is shared with Redact, which stays English by not passing
  // any of these, so every default here is the exact literal this file used
  // to hardcode. SignToolbar.tsx is the only caller passing its own values,
  // read from SignMessages (src/editor/registry/messages.ts).
  keepOnLabel = 'Keep {button} on',
  // The phone-width label, where the pill sits beside the sentence that has
  // just named the tool ("...draw a blackout box.") and every character of it
  // is a character the sentence has to wrap around - see `.keep-short`.
  keepOnShort = 'Keep on',
  keepOnTitleOn = 'Switch off to go back to one at a time. {button} stays selected either way.',
  keepOnTitleOff = 'Keep {button} on to use it several times. Double-clicking {button} does the same.',
  hintEsc = 'or press Esc to stop entirely',
  hintDoubleClick = 'or double-click {button}',
  fieldSummary,
  fieldNav = null,
  reserveFieldNav = false,
  lang = 'en',
  dir = 'ltr',
}: {
  copy: ToolCopy | null;
  locked: boolean;
  onToggleKeepOn: () => void;
  showKeepOn?: boolean;
  idle: ComponentChildren;
  reserveCopies?: ToolCopy[];
  override?: ComponentChildren;
  keepOnLabel?: string;
  keepOnShort?: string;
  keepOnTitleOn?: string;
  keepOnTitleOff?: string;
  hintEsc?: string;
  hintDoubleClick?: string;
  /** FORM-11: the detector's own one-line report - see the prop doc above.
   * `undefined` (Redact) renders nothing; a null `text` renders the empty live
   * region, which has to be in the DOM *before* the text arrives for a screen
   * reader to announce the arrival rather than a node appearing from nowhere. */
  fieldSummary?: FieldSummary;
  /** MOBI-06: Next/Previous across the document's own detected fields - Sign's
   * only caller, so Redact gets its current behaviour by leaving this null.
   * Mounted only while somebody is filling fields; see the prop doc above. */
  fieldNav?: {
    hasNext: boolean;
    hasPrevious: boolean;
    onNext: () => void;
    onPrevious: () => void;
    nextLabel: string;
    previousLabel: string;
    direction: 'ltr' | 'rtl';
  } | null;
  reserveFieldNav?: boolean;
  lang?: string;
  dir?: 'ltr' | 'rtl';
}) {
  // Both labels are always in the DOM and CSS picks one by width (`.keep-long`
  // / `.keep-short` in SignToolbar.module.css), so the pill's width - and with
  // it the row's wrap - is settled by the stylesheet, never by a resize
  // listener. `display: none` keeps the unused one out of the accessible name.
  const keepOnText = (button: string) => (
    <>
      <span className={styles['keep-long']}>{formatMessage(keepOnLabel, { button })}</span>
      <span className={styles['keep-short']}>{formatMessage(keepOnShort, { button })}</span>
    </>
  );

  // The interactive row for whichever tool is actually armed. Pulled out so the
  // hidden reservations below (real copy text, no live handlers) can share its
  // markup instead of drifting from it.
  const armedRow = (rowCopy: ToolCopy, interactive: boolean) => (
    <>
      <svg className={styles['help-icon']} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
        <circle cx="12" cy="12" r="10" />
        <line x1="12" y1="16" x2="12" y2="12" />
        <line x1="12" y1="8" x2="12.01" y2="8" />
      </svg>
      <span className={styles['help-text']}>
        <span className={styles['action-long']}>{rowCopy.action}</span>
        <span className={styles['action-touch']}>{rowCopy.actionTouch}</span>
      </span>
      {/* aria-checked, not a second sentence: the knob says "on" to the eye and
          this says it to a screen reader, so the line does not have to spend a
          phone's scarce vertical space stating a state the control is already
          showing. The pill itself only tints - the knob is what moves, because
          a switch whose whole row changes colour reads as a button that swapped
          identity rather than as one setting that changed value. A hidden
          reservation renders a plain span here, never a second real switch. */}
      {interactive ? (showKeepOn && (
        <button
          type="button"
          role="switch"
          className={`${styles['status-action']}${locked ? ` ${styles['status-action-on']}` : ''}`}
          onClick={onToggleKeepOn}
          aria-checked={locked}
          title={formatMessage(locked ? keepOnTitleOn : keepOnTitleOff, { button: rowCopy.button })}
        >
          <span className={styles['status-switch']} aria-hidden="true" />
          {keepOnText(rowCopy.button)}
        </button>
      )) : (
        <span className={styles['status-action']}>
          <span className={styles['status-switch']} aria-hidden="true" />
          {keepOnText(rowCopy.button)}
        </span>
      )}
      {/* Shown only on a device that has the gesture it names: a double-tap is
          the browser's zoom and a phone has no Escape key, so on touch both of
          these would be advice you cannot follow. `.status-hint` is display:none
          there, which also keeps it out of the accessibility tree.
          The two are deliberately not a matched pair. Double-click is the same
          action as switching on; Escape is not the inverse - it drops the tool
          altogether - so it says "entirely", and it is here at all because the
          switch no longer offers that and it is worth one visible mention.

          Both are always rendered, stacked in one grid cell, with the inactive
          one hidden rather than dropped. This whole line is pinned to the
          trailing edge of the identity row (`.status`, ToolShell.module.css), so
          its left edge is a function of its total width - and a hint that grew
          or shrank on toggle dragged the switch sideways with it, out from under
          the pointer mid-click. Reserving the wider of the two costs a hidden
          span and needs no measured width to keep in sync.

          A hidden reservation row (`interactive` false) pins both to
          `status-hint-spare`, never `status-hint-shown`: `visibility` is only
          inherited until something sets it explicitly, and `status-hint-shown`
          does exactly that - inside a row its own ancestor `.help-row` has just
          set to `visibility: hidden`, that one span's `visible` won a fight the
          ancestor should have won, and every reservation row's "or double-click
          <button>" painted on screen at once, stacked on top of the real one. */}
      {(showKeepOn || !interactive) && <StatusHint shownLocked={interactive && locked} shownUnlocked={interactive && !locked} locked={hintEsc} unlocked={formatMessage(hintDoubleClick, { button: rowCopy.button })} />}
    </>
  );

  // Shown only at rest: an armed tool's row owns the cell while it is armed
  // (see the comment on the row itself), and an override owns it outright.
  const fieldsShown = Boolean(fieldSummary?.text) && !copy && !override;

  return (
    // `data-status-active` is how the shell (ToolShell.module.css) knows this
    // line has something live to say. On a phone the identity line and this one
    // share a single fixed-height row, and that attribute is what swaps the
    // filename out for the armed row. It is an attribute rather than a class
    // because the two live in different CSS modules.
    <div
      className={`${styles.help}${reserveFieldNav && !fieldNav ? ` ${styles['help-reserve-nav']}` : ''}`}
      dir={dir}
      lang={lang}
      data-tool-status
      data-reserve-nav={reserveFieldNav && !fieldNav ? true : undefined}
      data-status-active={copy || override || fieldNav || (fieldsShown && fieldSummary?.problem) ? '' : undefined}
    >
      {/* Everything this toolbar could ever show lives here at once - the idle
          tip, whichever tool is actually armed, and a hidden copy of every other
          tool's row - stacked in one grid cell (`.help-stack`/`.help-row` in
          SignToolbar.module.css) so the tallest of them, at the current width
          and in the current language, sets the row's real height permanently.
          `role="status"` moves with the armed row itself, since that is the one
          state change worth announcing; the idle tip is standing advice, not a
          change, and a hidden reservation is not a state at all. */}
      <div className={`${styles['help-stack']}`}>
        <div
          className={`${styles['help-row']} ${styles['help-idle']} ${!copy && !override && !fieldsShown ? styles['help-shown'] : styles['help-spare']}`}
          data-help-row="idle"
          data-shown={!copy && !override && !fieldsShown ? true : undefined}
        >
          <span>{idle}</span>
        </div>
        {/* The detector's answer, in the stack rather than beside it, and this
            is load-bearing rather than tidy. The slot's width is the widest
            row it holds and the identity row it rides in wraps: a sibling span
            appearing next to the stack when the walk finished pushed that row
            over at 900px, which moved the toolbar and the whole document down
            a line, unprompted, a moment after every file opened. In the cell
            it costs nothing - the hidden reservations already set the height,
            and one short line is never the widest row.

            It belongs here on its own terms too. The answer to "what is in
            this document" is standing advice, exactly like the idle tip it
            takes the turn of, and once a tool is armed the hint overlay is
            drawing the same answer on the page itself.

            What it must not do is take the armed row's turn: that row carries
            the keep-on switch, which on a phone is the only way out of a
            locked tool. So this yields to an armed tool and to an override,
            and never leaves two rows visible in one cell.

            `role="status"`, unlike the hint overlay it reports on - that layer
            is correctly `aria-hidden`, being a pile of rectangles, so without
            this the detector's result reached the eye only. Rendered empty
            from the start rather than mounted when the walk finishes, because
            a live region that arrives already full is announced unreliably. */}
        {fieldSummary !== undefined && <FieldsRow summary={fieldSummary} shown={fieldsShown} />}
        {override ? (
          <div className={`${styles['help-row']} ${styles['help-shown']}`} data-help-row="armed" data-shown role="status">
            {override}
          </div>
        ) : copy && (
          <div className={`${styles['help-row']} ${styles['help-shown']}`} data-help-row="armed" data-shown role="status">
            {armedRow(copy, true)}
          </div>
        )}
        {reserveCopies.map((rowCopy) => (
          <div
            key={rowCopy.button + rowCopy.action}
            className={`${styles['help-row']} ${styles['help-spare']}`}
            data-help-row="reserve"
            aria-hidden="true"
          >
            {armedRow(rowCopy, false)}
          </div>
        ))}
      </div>
      {/* Outside the stack on purpose: the stack's job is picking one of
          several mutually-exclusive rows and reserving room for the tallest,
          and this is neither - it is a fixed-size control that sits beside
          whichever row the stack is showing, mounted only while `fieldNav` is
          given (see the prop doc above for exactly when that is). Sitting
          here, after the stack, means it never counts toward the stack's own
          reserved-row bookkeeping and is never duplicated into a reservation.
          `reserveFieldNav` (the `.help` className above) is what keeps
          this mount/unmount from moving the row - see its own prop doc. */}
      {fieldNav && <FieldNav {...fieldNav} />}
    </div>
  );
}

type FieldNavProps = NonNullable<Parameters<typeof EditorToolStatus>[0]['fieldNav']>;

/** The two spare-and-shown keep-on hints; both stay in the layout, CSS shows one. */
function StatusHint({ shownLocked, shownUnlocked, locked, unlocked }: { shownLocked: boolean; shownUnlocked: boolean; locked: string; unlocked: string }) {
  return (
    <span className={styles['status-hint']}>
      <span
        className={shownLocked ? styles['status-hint-shown'] : styles['status-hint-spare']}
        data-status-hint="locked"
        data-shown={shownLocked ? true : undefined}
      >
        {locked}
      </span>
      <span
        className={shownUnlocked ? styles['status-hint-shown'] : styles['status-hint-spare']}
        data-status-hint="unlocked"
        data-shown={shownUnlocked ? true : undefined}
      >
        {unlocked}
      </span>
    </span>
  );
}

/** Sign's Previous/Next across detected fields, beside whichever row the stack shows. */
function FieldNav({ hasNext, hasPrevious, onNext, onPrevious, nextLabel, previousLabel, direction }: FieldNavProps) {
  return (
    <div className={styles['field-nav']} data-field-nav dir={direction}>
      <button
        type="button"
        className={styles['field-nav-button']}
        onClick={onPrevious}
        disabled={!hasPrevious}
        aria-label={previousLabel}
        title={previousLabel}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <polyline points="15 18 9 12 15 6" />
        </svg>
      </button>
      <button
        type="button"
        className={styles['field-nav-button']}
        onClick={onNext}
        disabled={!hasNext}
        aria-label={nextLabel}
        title={nextLabel}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <polyline points="9 18 15 12 9 6" />
        </svg>
      </button>
    </div>
  );
}
