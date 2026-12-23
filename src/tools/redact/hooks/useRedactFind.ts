import { useState } from 'preact/hooks';
import { uniqueId } from '#editor/model/ids.ts';
import { recordAction } from '#lib/telemetry/actionTrail.ts';
import { formatMessage } from '#lib/text/formatMessage.ts';
import type { RedactElement } from '../lib/redactElements.ts';
import type { FindMatch } from '../lib/find/types.ts';
import type { CoverStyle } from '../lib/checkHold.ts';
import { withBrushEnds } from '../lib/brushEnds.ts';
import { coverInUse, coverStyleFor, pickCover, type PickedCover } from '../lib/lastCover.ts';
import type { RedactState } from '../state/redactState.ts';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import useFind from './useFind.ts';
import type { RedactEditing } from './useRedactEditing.ts';

/**
 * RED-02: find and redact. Every box of every chosen match (one per line the
 * match covers) is added as one history entry, so one Undo takes back a whole
 * "Redact all".
 */
export default function useRedactFind({ state, setAnnouncement, commands, readText }: {
  state: RedactState;
  setAnnouncement: (message: string) => void;
  commands: RedactEditing['commands'];
  readText?: boolean;
}) {
  const { elements } = state.edits;
  const t = useRedactMessages();
  const { pdfDocument, numPages } = state.document;
  const { activeBlurStrength } = state.tool;
  const search = useFind(pdfDocument, numPages, elements, readText);
  const [picked, setPicked] = useState<PickedCover | null>(null);
  const find = {
    ...search,
    redactStyle: coverInUse(elements, picked),
    setRedactStyle: (type: CoverStyle['type']) => setPicked(pickCover(type, elements)),
  };

  // PDK-179: `styleOf` gives a match its own cover (Fix it copies the person's mark); otherwise the find bar's style.
  // `undoChip: false` is for a caller with an Undo of its own beside the box (PDK-227).
  const redactMatches = (matches: FindMatch[], styleOf?: (match: FindMatch) => CoverStyle | undefined, { undoChip = true } = {}): void => {
    if (matches.length === 0) return;
    const findBarStyle = coverStyleFor(find.redactStyle, elements, activeBlurStrength);
    const additions: RedactElement[] = matches.flatMap((match) => {
      const { brushed, ...look } = styleOf?.(match) ?? findBarStyle;
      const page = brushed && find.pages?.find(({ text }) => text.pageIndex === match.pageIndex);
      return match.boxes.map((box) => ({ id: uniqueId(), pageIndex: match.pageIndex, ...(brushed ? withBrushEnds(box, page) : box), ...look }) as RedactElement);
    });
    // RED-11: two or more boxes from this action share a findSetId, so they
    // can be removed together and share blur strength later; a single box
    // joins no set. "Redact this" on one match that wraps onto a second line
    // makes two boxes, and they do form a set: both halves hide one secret.
    if (additions.length >= 2) {
      const findSetId = uniqueId();
      additions.forEach((addition) => { addition.findSetId = findSetId; });
    }
    const nextId = find.nextOpenAfter(new Set(matches.map((match) => match.id)));
    // RED-37: never the matched text itself - the description is announced
    // and shown in the undo chip, and reading a secret aloud is what the box
    // was for.
    const description = matches.length === 1 ? t.coveredOne : formatMessage(t.coveredMany, { count: matches.length });
    commands.add(additions, { type: 'FIND_AND_REDACT', description, undoChip });
    recordAction('place_mark');
    setAnnouncement(`${description}.`);
    find.setCurrentId(nextId);
  };

  return { find, redactMatches };
}

export type RedactFind = ReturnType<typeof useRedactFind>;
