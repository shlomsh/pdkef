---
paths:
  - "src/tools/redact/**"
---

# Redact

Loaded with any Redact file, beside `editor.md`. It holds the decisions every Redact change goes through (PDK-233, PDK-188). A slow or stalled save:
[docs/error-triage.md](../../docs/error-triage.md), section 5.

- **A blur is never made from what it covers** (`lib/madeUpBlur.ts`). The spot is emptied, filled from the page around it and
  given made-up marks, and that is blurred. A blur of the real words can be computed backwards at any strength: our own files
  at the default gave back 40 of 40 ID numbers, out of a smudge nobody could read ([docs/blur-made-up.md](../../docs/blur-made-up.md)).
  Never read a pixel under a cover, not even its average colour, on screen or in the file. Guard:
  `lib/coverHidesAll.browser.test.ts`, where two pages that differ only under a cover save to the same bytes; a new cover,
  shape or strength gets a row there. The site promises this, so a change that breaks it breaks a promise.
- **What has been done about a place is decided in `lib/placeState.ts` and nowhere else.** The note beside a box and the
  count on Download read it and say only which states they take as an answer. Find, the check of the copy and Fix it ask
  less, whether the words can still be read: `hiddenBy` in `lib/find/findMatches.ts`, which `placeState.ts` uses too (the
  check and Fix it also leave out what was skipped). Neither question gets a second rule: with their own, the parts
  disagreed about the same words on one screen. Guard: `hooks/placeReaders.test.tsx`, every kind of cover against the
  note, Download, Find and Fix it; a new one is a new row or column there.
- **Where a save is, is `state.save`, one step of `lib/saveStep.ts`.** Never a flag or a ref beside it. The document's
  `status` stays `editing` through a save.
- **Redact selects the box a one-shot tool just drew** (PDK-188), so its strength and colour are one press away. Not with a
  tool kept on or a brush: the selected box's handles and pill would take the next box's press, which is also why arming a
  tool lets go of a selection. Such a box is `byDrawing`: the toolbar's Delete is still the tool then. It happens on
  `PLACES_OFFERED`, after the click that ends the drag, which clears selections.
- **At rest the page looks like the saved file** (Shlomi, PDK-188): a whiteout or a deleted object leaves no mark. A thin
  line shows it under the mouse, dashes when selected, fine round dots in Peek (`PeekDots.tsx`): never a
  border and never in the export. Peek is a before and after: a short press switches it, a long one holds it.
