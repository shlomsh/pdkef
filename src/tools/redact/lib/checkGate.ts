/**
 * PDK-179: the seam between the export and the saved-file check. The export makes the file, then waits here: for
 * the check's verdict, and on a finding for the person's answer. The check lives with the details hook, which is
 * made after the export hook, so it plugs itself in through `check` rather than an argument.
 */
import type { HoldReason } from '#lib/telemetry/usageEventSchema.ts';
import type { SavedPlace } from './check/types.ts';
import type { SavedExport } from './saveStep.ts';

/** @testSeam clean: nothing found. found: something needs the person, and why; `clean` when file details are all of it, to take out without asking. unchecked: the check could not run, so it never blocks. */
export type CheckVerdict = 'clean' | 'unchecked' | { found: readonly HoldReason[]; clean?: readonly SavedPlace[]; undeleted?: true };

/** What asking for a copy ends in: the copy, 'stopped' when the person let a held one go, null when it was not made. */
export type ExportResult = SavedExport | 'stopped' | null;

/** What the person chose for a held file; stale when the document moved on before they chose. */
export type HeldDecision =
  | { kind: 'anyway' }
  | { kind: 'fix'; result: Promise<ExportResult> }
  | { kind: 'stale' };

export type CheckRun = (blob: Blob, onProgress: (fraction: number) => void) => Promise<CheckVerdict>;

export interface CheckGate {
  /** The saved-file check, plugged in by useSavedFileCheck; null until it is. */
  check: CheckRun | null;
  verify: CheckRun;
  /** Waits for the person's answer about a held file. A new hold lets the one before it go as stale. */
  hold(): Promise<HeldDecision>;
  /** Answers the hold in place, if any; later answers to the same hold do nothing. */
  decide(decision: HeldDecision): void;
}

export function createCheckGate(): CheckGate {
  let answer: ((decision: HeldDecision) => void) | null = null;
  const gate: CheckGate = {
    check: null,
    verify: (blob, onProgress) => (gate.check ? gate.check(blob, onProgress) : Promise.resolve('unchecked')),
    hold() {
      gate.decide({ kind: 'stale' });
      return new Promise((resolve) => { answer = resolve; });
    },
    decide(decision) {
      const resolve = answer;
      answer = null;
      resolve?.(decision);
    },
  };
  return gate;
}
