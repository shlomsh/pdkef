# Merge's phone header (locked 2026-12-17)

Shlomi picked this design on 2026-12-17 after rejecting a fold-down file panel and a side drawer. The
grid is the main event, so the header stays small. Reordering files is a second job, done in the chips
like the desktop rail. Below 1024px the build follows these numbers. Change a number here first, then
in the CSS.

From the top of the card (375px phone, 12px card padding):

| Row | What | Sizes |
| --- | --- | --- |
| 1, pinned | The output name (tap to rename), then Download at the end | 44px line; name 17px, weight 600, one line with an ellipsis; no pencil; under it, 12px and muted, the page count and the draft status (Shlomi, 2027-01-02), inside Download's height; Download 44px tall (the touch target), 14px side padding, 1.5px primary border, radius 10, 14px label |
| 2, pinned | File chips wrapping like a page, two rows in view; more files scroll up into the two rows | pills 34px tall, 10px side padding, 6px gap in both directions, 13px text, 8px colour tag; the name ends in an ellipsis; no page count; the remove button (a 44px target) shows only on a lit chip (tap it), over the name's end; the window's foot fades while rows wait below; a held chip scrolls the window at 5px a frame |
| 3 | The touch hint, or the restore sentence for its 5 seconds | one line, 12px, muted; 28px tall after a restore |
| 4 | Tool row, under a 1px divider | 10px above it; Sort 40px tall; Undo and Redo as 40px arrow squares on the quiet border; Add files as a 40px file-plus square beside them; Clear all, 14px muted text with a trash icon, at the end (its word drops on a row under 340px, so the row stays one line from 375px); once pages are mixed across files Sort reads "Custom order" and offers to group them, and where the row runs out its words are cut (2027-01-02) |

Then the page grid.

- Scrolling the pages: rows 1 and 2 stay pinned under the app bar (about 140px with two chip rows); the
  hint and the tool row scroll away with the pages. On a screen under 560px tall (a phone on its side)
  only row 1 pins.
- A tap on a chip lights the file and scrolls its first page up under the pinned rows, its file caption
  in view. A page already in full view stays put.
- After a restore, "Picked up where you left off · Start fresh" takes the hint's line for its 5 seconds;
  the line keeps its height after, so nothing below moves (QUAL-10). It never pins.
- The chip rows scroll up and down, never sideways (Shlomi, on his iPhone: sideways in two rows felt
  strange). `src/tools/merge/hooks/useMoreBelow.ts` keeps the fade; the tap's scroll is
  `src/tools/merge/lib/revealPage.ts`.
- The layout is `headingFirst` on `PageWorkspace`. Merge and Organize PDF opt in. Compress, Compress
  Image and Image to PDF have the same first row through `PhoneHeadRow`; below 1024px their name is there
  and not over the preview. Split and PDF to Image keep their phone bar, which holds the mode control.
