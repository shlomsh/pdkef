---
id: "RED-78"
title: "Image to PDF can receive a picture handed off from another tool"
status: "done"
priority: "P2"
epic: "redact"
depends_on: []
---

# RED-78 · Image to PDF can receive a picture handed off from another tool

*Filed 2026-12-03 with RED-77.* The converter hand-off in RED-79 needs both converters as
targets. Today neither has `handoffTarget: true` in `src/lib/app/toolIds.ts` (lines 66-67), so
`HandoffTargetId` (`toolIds.ts:121`) excludes them. Image to PDF already collects parked files
through `useHandoffFilesIntake` (its Scan hand-off goes the other way,
`PdfImageToPdfTool.tsx:260`); PDF to Image's intake has not been checked.

## Outcome

- Both rows are hand-off targets; a file parked with `sendHandoff` for either opens there on
  arrival, as Compress and Sign do.
- `handoffKinds.ts` keeps each page to its kind: an image parked for Image to PDF never opens on
  PDF to Image, and a PDF never opens on Image to PDF.
- Image to PDF builds at once on arrival (its normal first-pick behaviour), so the person's next
  tap is Download or Share.

## Acceptance

- Unit: a parked image opens on Image to PDF and a parked PDF on PDF to Image; a wrong-kind record
  is left for its own page; both pass the existing hand-off intake tests.
- No behaviour change on either page for a person who arrives without a hand-off.

## Result (2026-12-03)

- **Scope narrowed to Image to PDF.** RED-79 dropped Save as images (it did not fit one row at
  375px, Shlomi's call), so nothing sends a file to PDF to Image. That row stays as it was, not a
  hand-off target.
- **Image to PDF is a hand-off target** (`handoffTarget: true` in `src/lib/app/toolIds.ts`), and
  `handoffKindsForPage` (`src/lib/handoff/handoffKinds.ts`) has its page collect pictures only, so a
  PDF parked under its key stays parked. Unit tests cover both, and a recent tile on Image to PDF
  still opens its picture.
- **Builds at once on arrival:** in the dev server, Redact's Make it a PDF opened Image to PDF with
  the redacted picture, and the PDF was built, ready to Download, with no further tap.
