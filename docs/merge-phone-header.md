# Merge's phone header (locked 2026-12-17)

Shlomi picked this design on 2026-12-17 after rejecting a fold-down file panel and a side drawer. The
grid is the main event, so the header stays small. Reordering files is a second job, done in the chips
like the desktop rail. Below 1024px the build follows these numbers. Change a number here first, then
in the CSS.

From the top of the card (375px phone, 12px card padding):

| Row | What | Sizes |
| --- | --- | --- |
| 1, sticky | The output name (tap to rename), then Download at the end | 44px line; name 17px, weight 600, one line with an ellipsis; no page count, no pencil; Download 44px tall (the touch target), 14px side padding, 1.5px primary border, radius 10, 14px label |
| 2 | File chips, two rows at most, then "+N more" and Add | pills 34px tall, 10px side padding, 6px gap in both directions, 13px text, 8px colour tag; the name ends in an ellipsis; no page count; the remove button (a 44px target) shows only on a lit chip (tap it), over the name's end; "+N more" on primary-soft, Add dashed |
| 3 | The touch hint | one line, 12px, muted |
| 4 | Tool row, under a 1px divider | 10px above it; Sort 40px tall; Undo and Redo as 40px arrow squares on the quiet border; Clear all, 14px muted text with a trash icon, at the end; Reset order on its own line when pages were moved |

Then the page grid.

- After a restore, "Picked up where you left off · Start fresh" sits above the chips for its 5 seconds, then
  leaves a silent line of the same height so nothing below moves (QUAL-10). It is never in the sticky header.
- "+N more" opens the rest in place, and the row folds again after a chip is dragged.
- The fold is `src/tools/merge/lib/chipFold.ts` (pure). `src/tools/merge/hooks/useChipFold.ts` measures.
- The layout is `headingFirst` on `PageWorkspace`. Only Merge opts in. Split, Edit pages and PDF to Image keep their phone bar.
