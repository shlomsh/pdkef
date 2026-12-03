---
id: "RED-77"
title: "Redact takes a screenshot or photo and gives back the same kind of image"
status: "done"
priority: "P2"
epic: "redact"
depends_on: []
---

# RED-77 · Redact takes a screenshot or photo and gives back the same kind of image

*Filed 2026-12-03 from Shlomi's session.* A person with a PNG or JPG who wants it redacted has no
path today. Redact's intake is PDF only (`src/tools/redact/PdfRedactTool.tsx:62`,
`accept: '.pdf,application/pdf'`), its registry row accepts PDFs only (`src/lib/app/toolIds.ts:64`),
so the home chooser never offers it for an image, and every save is a PDF. Shlomi's own workaround
was Image to PDF first, then Redact on the PDF, then a PDF where he wanted an image.

Decided in the session: **the output keeps the input's format, with no format setting anywhere.**
A PNG in gives a PNG out; a JPG in gives a JPG out; a PDF in gives a PDF out, exactly as today. A
person who wants the other format takes the hand-off to the converter tool (RED-79). Format
switches on Download, Share or the file name were considered and dropped: four exits, one choice,
and a control every other tool would then want.

## Outcome

- **Intake.** Redact accepts one PNG or JPG: its `accept` list, its `toolIds.ts` row, so
  `routeFiles` offers Redact in the home chooser for a single image. HEIC stays out (nothing in
  `src/` decodes it). Several images at once stay out.
- **Opening.** The image opens as a one-page document at its own pixel size, through the existing
  `imagesToPdf` "fit" path (1 px = 1 pt), so the editor itself does not change. The page reads the
  same as the image: no letterbox, no page margin.
- **Tools that need text.** Whatever needs a PDF text layer (Delete, Find; check Peek) is hidden or
  says plainly that a picture has no text. Blur, Blackout and Whiteout work as on a PDF.
- **Saving.** Download, Share and Save to Google Drive give a file of the input's type at the
  image's own pixel size, named `redacted_<name>.png` / `.jpg`. Today a page with a box is saved as
  a JPEG at 2.5x (`src/tools/redact/lib/redact.js:98-100`, RED-46); an image needs its own export
  that draws the boxes onto the image at 1x and encodes PNG losslessly or JPG at a quality chosen
  in this ticket. The file name in the header shows the real extension (`OutputName`'s
  `extension` prop, default `.pdf`).
- **Memory.** An opened image sits in recents and restores its boxes like a PDF
  (`src/lib/drafts/draftStore.ts`), one memory space.
- **Finish row.** Image out offers "Compress it" (lands in Compress Image through the existing
  `compress` key and `handoffKinds.ts`). "Sign it" is not offered for an image. The converter
  hand-off is RED-79.

## Acceptance

- Unit: `routeFiles` offers Redact for one PNG and one JPG; Redact's intake takes both; the saved
  file's type, extension and pixel size match the input (a 2880 x 1800 PNG saves as 2880 x 1800
  PNG); the covered pixels are covered in the saved bytes.
- Unit: hand-offs from an image result carry the redacted image, never the original bytes.
- One Chromium e2e only if a rendered fact needs it (the page shows at the image's shape).
- `/redact/` copy and FAQ mention images only once this ships, in the voice guide's words; the
  FAQ JSON-LD matches.

## Result (2026-12-03)

- **Intake.** Redact takes one PNG or JPG: its `accept` list and its `toolIds.ts` row, so the home
  chooser lights Blur & Redact for a single picture (checked in the dev server).
- **Opening.** `useEditorFileSession` (`opensImages`, Redact only) turns the picture into a
  one-page PDF through `imagesToPdf` "fit" for pdf.js alone. The picture's own bytes stay the
  source: draft identity, autosave and recents. A 1440 x 900 screenshot shows as a 1.6 page, and
  an EXIF-6 phone photo shows upright. The line reads "Opened the picture ...".
- **Tools that need text.** Delete and Find are hidden for a picture; Peek stays.
- **Saving.** `redactImage` draws the picture at its own pixel size, paints the boxes with the PDF
  export's `paintBoxes`, and encodes PNG losslessly or JPG at `RASTER_JPEG_QUALITY` (0.95).
  Download, Share, Drive and the hand-offs all take that one blob. In the dev server a 1440 x 900
  PNG saved as `redacted_Screenshot 2026-12-03.png`, 1440 x 900, black under Blackout, blurred
  under Blur, untouched elsewhere.
- **Orientation.** The saved picture is the page that was shown. A JPEG's EXIF tag is cleared and
  the pixels turned once by the page's /Rotate angle; a PNG's eXIf chunk is dropped, since its
  page is never turned. Chrome 156 reads `imageOrientation: 'none'` as 'from-image' and follows a
  PNG's eXIf, so both were saved sideways before the fix; browser tests build their references
  instead of decoding them.
- **Wording.** The header meta is the size alone; the saved line is "Saved <name> · <size>" with no
  page count. A recent tile says "Open recent file" now that a recent can be a picture.
- **Memory.** A picture sits in recents with its own thumbnail and restores its boxes on reload; a
  picture the browser gave no type is stored as a picture, not as a PDF.
- **Finish row.** A picture offers Compress it only; it lands in Compress Image with the redacted
  picture (60.39 KB, 1440 x 900, checked in the dev server). The converter hand-off stays RED-79.
- **Page copy** (approved by Shlomi): the first step reads "Open your PDF or picture", and a new
  FAQ, "Can I blur or black out a screenshot or photo?", says a PNG stays a PNG and a JPG a JPG.
  The FAQ JSON-LD is built from the same list.
- No Chromium e2e was added: the page's shape comes from `imagesToPdf` "fit", which unit tests
  cover, and the dev-server check above measured it.
- **Phone dock** (Shlomi's pick, after the landing's CI caught it): a photo now lights three
  tools, Blur & Redact first in the dock and the two image tools eight cards later, so on a phone
  the image tools sat off-screen. While a file waits, the lit cards lead a scrolling dock (under
  940px) through CSS `order`, no DOM move, and `e2e/home/pick-a-tool.spec.js` holds all three in
  view at 375px.
- **Landing CI** (run 47100442051) also caught an `instanceof ArrayBuffer` byte check (now
  `toBytes`, per `pdfPrimitives.test.js`) and six new browser tests past the record of 156. The
  six `redactImage` tests became one that keeps every assertion, as did `canvasBlob`'s two, so
  the count stays 156. Neither guard runs in `check:fast` or `check:push` for this diff; the full
  unit suite and `check:e2e` ran before the fix was pushed.
