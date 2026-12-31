---
paths:
  - "src/tools/redact/**"
---

# Redact

Loaded with any Redact file, beside `editor.md`. It holds the decisions every Redact change goes through (PDK-233, PDK-188). A slow or stalled save:
[docs/error-triage.md](../../docs/error-triage.md), section 5.

- **What a covered page holds is saved as its picture and nothing else** (Shlomi, 2026-12-28: "mandatory and crucial"): no
  text, hidden layer, original image, comment or field of that page, wherever the box is. Kept: the file's own details
  (title, attached files), which the person is shown and can delete, and a form field that another page also shows. Guard: "leaves nothing behind"
  in `lib/redact.test.js`; a real saved file in Chromium and WebKit: `src/tools/redact/e2e/redact-saved-copy.spec.js`.
  This is not a promise that a blur can't be read: at the default strength a program worked 40 of 40 nine digit numbers
  in 16pt type out of the smudge (2026-12-28, one-off run on the export). The site says Blur only softens and points to
  Blackout; keep it so.
- **What has been done about a place is decided in `lib/placeState.ts` and nowhere else.** The note beside a box and the
  count on Download read it and say only which states they take as an answer. Find, the check of the copy and Fix it ask
  less, whether the words can still be read: `hiddenBy` in `lib/find/findMatches.ts`, which `placeState.ts` uses too (the
  check and Fix it also leave out what was skipped). Neither question gets a second rule: with their own, the parts
  disagreed about the same words on one screen. Guard: `hooks/placeReaders.test.tsx`, every kind of cover against the
  note, Download, Find and Fix it; a new one is a new row or column there.
- **Where a save is, is `state.save`, one step of `lib/saveStep.ts`.** Never a flag or a ref beside it. The document's
  `status` stays `editing` through a save.
- **A save shows one bar, from the press to the file** (2026-12-29): `lib/saveWork.ts` weighs each part (covering a page, a
  blur, the check) by the time it takes, so the bar moves steadily and never goes back (a copy made again without file details starts over); `SaveProgress.tsx` says the box and
  page it is on. Long work on the main thread pauses through `lib/breather.ts`, or the bar freezes. Measure again when a
  part gets much faster or slower. **Nothing moves while a file is open** (PDK-249).
- **A page's picture is reused only for the very same bytes and exactly the same marks** (PDK-301): `lib/pictureStore.ts`.
  `hooks/useDrawAhead.ts` fills it while the person marks, in quiet moments only; the save never trusts it and checks the marks again.
- **Predicted wait decides who gets pages drawn ahead** (Shlomi, 2026-12-30: most people never wait, so they never pay). Every
  number is in `lib/preWarmPolicy.ts`, none in `lib/predictedWait.ts`; it is scored against saves seen in production. Tuning:
  [docs/redact-predicted-wait.md](../../docs/redact-predicted-wait.md).
- **Redact selects the box a one-shot tool just drew** (PDK-188), so its strength and colour are one press away. Not with a
  tool kept on or a brush: the selected box's handles and pill would take the next box's press, which is also why arming a
  tool lets go of a selection. Such a box is `byDrawing`: the toolbar's Delete is still the tool then. It happens on
  `PLACES_OFFERED`, after the click that ends the drag, which clears selections.
- **With Blur, Blackout or Whiteout picked, a press on a box draws the next one over it** and never moves it: the move showed
  what the box hides. A plain click still selects it; its dots and toolbar stay its own. Guard: `redact-editor.spec.js`.
- **At rest the page looks like the saved file** (Shlomi, PDK-188): a whiteout or a deleted object leaves no mark. A thin
  line shows it under the mouse, dashes when selected, fine round dots in Peek (`PeekDots.tsx`): never a
  border and never in the export. Peek is a before and after: a short press switches it, a long one holds it.
