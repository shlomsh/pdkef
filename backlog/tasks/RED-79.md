---
id: "RED-79"
title: "Redact's finish offers the other format as a hand-off: Make it a PDF, or Save as images"
status: "in_progress"
priority: "P2"
epic: "redact"
horizon: "next"
order: 1
depends_on: ["RED-77", "RED-78"]
---

# RED-79 · Redact's finish offers the other format as a hand-off: Make it a PDF, or Save as images

*Filed 2026-12-03 with RED-77.* The default stays one click in the input's format (RED-77). The
other format is a hand-off to the tool whose job it is, chosen by the file in hand:

| Redact result | Hand-offs |
| --- | --- |
| image (PNG/JPG) | Compress it (Compress Image), Make it a PDF (Image to PDF) |
| PDF | Compress it, Sign it, Save as images (PDF to Image) |

Both finish surfaces show the same list: the strip under the toolbar (`RedactDoneStrip`) and the
row under the pages (`RedactFinish`, `RedactFinishRegion.tsx`), today hard-coded to Compress and
Sign in `RedactDone.tsx:33-35`. Share needs nothing new: on the converter's page Share works on
the converted file.

## Outcome

- The list comes from one pure function of the result's kind, unit-tested, not from per-surface
  copies. ENC-12 (one shared hand-off row) is the place to put it if it lands first.
- Every hand-off parks the redacted result, never the source file. This is the privacy line of
  the ticket and gets its own test.
- The converter labels read as quiet next steps with the target tool's icon, never in front of
  Download (`docs/ux-design-guidelines.md` §13).

## Acceptance

- Unit: the list for an image result and for a PDF result, in both surfaces.
- Unit: the parked bytes for each hand-off are the redacted output.
- The PDF case has three hand-offs where every other tool has two; Shlomi confirmed the third, or
  this ticket names which one gives way, before it closes.
  **Decided 2026-12-03:** Shlomi keeps all three for a PDF result (Compress it · Sign it · Save as
  images), on condition they fit one row at 375px; if they don't, that is reported, not squeezed.
  **Measured 2026-12-03 (dev server, 375 x 812, macOS system font):** they do not fit. The row is
  343px, so each third is 109px. "Save as images" needs 125px on one line, so its icon stacks over
  the label and the whole row grows from 44 to 55px. Equal thirds fit from a 423px viewport. Even
  "Compress it" only just fits a third (106px), and in Verdana, the local stand-in for CI's Linux
  font, it needs 110px. A shorter third label alone does not make three thirds safe at 375px.
