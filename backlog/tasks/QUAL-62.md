---
id: "QUAL-62"
title: "Redact's Google Drive arrow sits level with Download instead of 1px above it"
status: "done"
priority: "P2"
epic: "polish"
depends_on: []
---

# QUAL-62 · Redact's Google Drive arrow sits level with Download instead of 1px above it

*Filed 2026-12-03 from Shlomi's screenshot ("not pixel perfect").* Measured in the dev server at
1500px with Drive connected: Download's top is at 202.7px and the arrow's at 201.7px, both 42px
tall. The strip toolbar row is 44px. Download is centred in it, while the arrow keeps
`align-self: stretch` from `src/shell/DriveSaveMenu.module.css` and so starts at the top of the
row. The joined pair shows a 1px step on its top and bottom edges.

The guard missed it twice: `e2e/tool-toolbars/toolbar-finish-groups.spec.js` ("the Drive arrow
joins Download at its full height") allowed a 1px difference, and its stand-in arrow had no
`DriveSaveMenu` class, so it never got the `align-self` that causes the step.

## Outcome

- The arrow is centred in the strip row like Download (`SignToolbar.module.css`, the
  `[data-finish="strip"] > [data-drive-arrow]` rule), so the two halves meet edge to edge.
- The quiet 1px divider between the halves stays as designed (the rule's own comment).
- Highlight's tile finish, which uses the same pair, is checked for the same step.

## Acceptance

- The e2e guard uses the real arrow class and holds top, bottom and the gap within 0.5px. It is
  run before the fix and seen failing, then passing.

## Result (2026-12-03)

- Before the fix the guard failed at 1280px with `{"top":1,"bottom":1,"gap":0}`. After it, the guard
  and the rest of `toolbar-finish-groups.spec.js` and `toolbar-tile-finish.spec.js` pass (21 tests).
- In the dev server with Drive connected, Redact's real arrow measures top 0, bottom 0, gap 0,
  both halves 42px.
- Highlight's tile finish has no step: the real arrow class beside its Download measures 0 / 0 / 0
  at 44px, so it needed no change.
