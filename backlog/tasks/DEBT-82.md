---
id: "DEBT-82"
title: "A page whose /Parent is broken or loops still opens in every pdf-lib tool"
status: "in_progress"
priority: "P1"
epic: "robustness"
horizon: "now"
depends_on: []
---

# DEBT-82 · A page whose /Parent is broken or loops still opens in every pdf-lib tool

*Filed 2026-11-30 from the daily error read.* Seven Redact reports on 2026-11-30, all Chrome 158, build
f9c788c (the live build), six at `list_objects` and one at `export`; the export one failed the run. Resolved
against f9c788c, frame #1 is pdf-lib's `PDFContext.js:77` (`throw new UnexpectedObjectTypeError`), reached
from `PDFPageLeaf.Parent()` -> `ascend()` -> `getInheritableAttribute(MediaBox)` -> `PDFPage.getSize()`. Three
RangeErrors repeat one frame of the same walk, which reads as a /Parent chain that loops (inferred). pdf.js
opened the file, so the person saw it and could not delete objects or download.

The page tree is walked down through /Kids, so the pages are found; only the walk back up through /Parent
fails. A valid file the library cannot read is reported, not filtered (tools-and-shell "Catching errors"),
so the fix is to read it, not to stop reporting it.

## Outcome

`openPdfDoc` repoints every node's /Parent at the node whose /Kids it was reached from whenever the
existing /Parent does not resolve to that node, so inherited attributes (MediaBox, Resources, Rotate)
resolve and a loop cannot recurse. Applies to every tool that opens a document with pdf-lib.

## Acceptance

- Unit tests built from pdf-lib documents: a page whose /Parent is a number, one whose /Parent is its own
  reference, and two Pages nodes whose /Parent point at each other. Each throws in `getSize()` on a plain
  `PDFDocument.load` (seen failing first) and reads its inherited MediaBox after `openPdfDoc`.
- A healthy file is left untouched: no object is rewritten.
- A registry entry in `docs/error-known-items.json`, listed ahead of ENC-02, with `fixedIn` the fix commit.
