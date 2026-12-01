---
id: "MEM-52"
title: "A tool description edit changes one file, not every page"
status: "open"
priority: "P2"
epic: "robustness"
horizon: "next"
depends_on: []
---

# MEM-52 · A tool description edit changes one file, not every page

*Filed 2026-12-02* from the nightly update-cost failure of 2026-12-01 (run 46743683340, deploys f9c788c to 5a575e1).

## Why

SEO-64 changed one sentence, the PDF to Image grid description. The nightly read 863,337 bytes (brotli q5)
against the 500,000 target: 57 pages changed and no hashed chunk. 47 of them changed only inside the WebMCP
tool list that `src/layouts/BaseLayout.astro` inlines into every page (`<script type="application/json"
id="pdkef-webmcp-tools">`, built from `listedTools` with each `gridDescription`). The other two changes (the home
grid card and the Hebrew PDF to Image FAQ) belong to the pages that show that text.

So any edit to any listed tool's name or grid description costs every returning visitor every page again.
Every nightly before this one was green; copy edits to `src/data/tools.js` were simply rare.

## What

The page stops carrying the list. `src/site-lib/webMcp.ts` gets it from one place shared by every page, so a
description edit changes that one file. Candidates, to settle in the ticket: a small generated module imported
by the WebMCP entry (one `/site/` chunk), or a static JSON file read only when `navigator.modelContext` exists
(no request otherwise, per the request budget). The lead picks one before work starts.

## Done when

- [ ] No page's HTML carries a tool's grid description outside the text that page shows.
- [ ] A unit or build test fails if the WebMCP list is inlined into a page again.
- [ ] `npm run measure:update-cost` on a build pair that differs only in one tool's `gridDescription` reads
      under 100,000 bytes; the figure goes here.
