---
id: "QUAL-61"
title: "Image to PDF tiles take their image's shape, so a landscape screenshot reads as landscape"
status: "in_progress"
priority: "P2"
epic: "polish"
horizon: "now"
order: 1
depends_on: []
---

# QUAL-61 · Image to PDF tiles take their image's shape, so a landscape screenshot reads as landscape

*Filed 2026-12-03 from Shlomi's screenshot.* A 2880 x 1800 screenshot showed as a tall card with a
small picture inside, so it read as a portrait page. The PDF was right: each page is exactly its
image's size (`src/lib/images/imagesToPdf.js`, `pageSize = 'fit'`). The tile was wrong: `.page`
had a fixed `aspect-ratio: 3 / 4` (`PdfImageToPdfTool.module.css`) with the image letterboxed by
`object-fit: contain`.

## Outcome

- Each tile takes its image's ratio once the thumbnail loads (`ImageTile.tsx` reads
  `naturalWidth` / `naturalHeight` into `--page-ratio`), 3 / 4 until then. The ratio is held
  between 0.4 and 3 so a long scrolling screenshot or a thin banner stays a readable tile.
- Grid rows align tiles to the top, so mixed shapes sit on one line.

## Acceptance

- Unit (written first, seen failing): a 2880 x 1800 image gives its tile `--page-ratio: 1.6`.
- Checked at desktop and phone widths in the dev server with one landscape and one portrait image.
