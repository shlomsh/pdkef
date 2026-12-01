---
id: "SEO-64"
title: "Tool-page SEO round: Unlock first, then every tool, from a Search Console read"
status: "in_progress"
priority: "P1"
epic: "search-and-languages"
horizon: "now"
depends_on: []
---

# SEO-64 · Tool-page SEO round, Unlock first

Filed 2026-12-01. A search for `unlock pdkef` showed no pdkef.com result at all: the AI Overview and the organic
results pointed at the GitHub repo. Shlomi asked for an SEO round driven by Search Console, Unlock end to end first,
then every other tool one at a time. The README half (link the live site) is a separate change.

Raw Search Console numbers stay out of the repo; they went to Shlomi with this round's report. This ticket keeps the
reasoning, the decisions and the changes.

## Unlock

### What Search Console and the live results say (2026-12-01)

- `/unlock/` is indexed, crawled 2026-11-27, Google keeps our canonical, and the review snippet is valid. There is
  no `/he/unlock/`, so no hreflang sibling to check. Nothing technical is wrong.
- In three months it earned no clicks. Its impressions came from **protect** queries ("password protect pdf free"
  and close variants), shown on page one for a few weeks, then stopped. The **unlock** queries ("unlock pdf",
  "remove password from pdf", "unprotect pdf") sat between page two and page nine all along. In the last 28 days
  the page had only stray impressions, far below page one, for either. This is the SEO-45 pattern: a page-one average that was a sample, not a ranking.
- Live US and UK results for "unlock pdf", "remove pdf password" and "password protect pdf free" are the large
  incumbents plus app stores. No title or snippet change wins those; that part is authority (SEO-03).
- "remove restrictions from pdf" is a weaker field: one small site, then Reddit, Superuser and vendor forums.
  The people in the unlock query list who type "unsecure pdf", "secured pdf to unsecured" and "unprotect pdf"
  mostly have this case.
- "unlock pdkef" shows no pdkef.com result, while "pdkef" puts the home page first and `site:pdkef.com unlock`
  lists `/unlock/` first under its current title. So the page is indexed and Google does not tie the brand to it
  for that query. Nothing on this page explains that; the README change (links to the site) is the candidate,
  unmeasured.

### Diagnosis

Intent and accuracy, not indexing. The page told the restrictions-only searcher the opposite of the truth: its FAQ
said "you must already know" the password, while the tool (`probeEncryption` classifies the file
`owner-restricted`, `PdfSecurityTool.tsx` unlocks it on load with an empty password, `security.test.js` checks
the output opens as unencrypted) takes print, copy and edit restrictions off with no password at all. The
description also lacked the word "unlock", against the keyword invariant.

### Change (commit on this branch)

- `seoDescription` leads with "Unlock a PDF free" and names the no-password case.
- `subhead` and step 2 say restrictions come off with nothing to type; the privacy sentence is unchanged.
- FAQ: "Do I need to know the password?" now answers "only if it asks for one to open", and keeps the wrong-password
  reassurance; a new "Why does my PDF open but not let me print or copy?" explains open versus permissions
  passwords; the add-password answer states AES-256 (checked on a real protected output: `/V 5 /R 6`, `AESV3`).
- Title, H1 and `h1Name` unchanged: SEO-45 is the reason not to move a title lead without a measured case, and
  the title already carries both intents.
- `tools.js` stays at its size-ratchet record: the strength fact folded into an existing answer instead of a new
  FAQ line.

### Re-measure

After the recrawl (Shlomi requests indexing for `/unlock/` once this is live): Search Console, `/unlock/`, query
filter "restriction", "unsecure", "unprotect" and "permission", against the three months to 2026-11-29.

## Every other tool (2026-12-01)

Each page was read three ways: its Search Console queries over three months and the last 28 days, its index state,
and every sentence of its copy checked against the code (three read-only audits, each contradiction re-checked by
hand before an edit). Three findings cover most pages:

- **Six tool pages have never been crawled.** `/image-to-pdf/`, `/pdf-to-image/`, `/extract-pdf-pages/`,
  `/organize-pdf/`, `/rotate-pdf/` and `/scan-to-pdf/` are "Discovered - currently not indexed" with no crawl date,
  alongside most content pages (SEO-06's state, unchanged). No copy on them can be measured until Google reads
  them, so they got accuracy fixes only. Indexing for `/image-to-pdf/` and `/pdf-to-image/` was requested on
  2026-11-30 (SEO-63); the other four need a request.
- **Head terms are an authority field.** For merge, split, sign, unlock and page numbers, live results are the
  large incumbents; our impressions on them were samples Google stopped running (SEO-45). On-page copy is not
  the lever there; SEO-03 is.
- **Accuracy is.** Four pages said things the code does not do. A page that tells a searcher the wrong thing loses
  them after the click even when it ranks.

| Page | Finding | Change |
| --- | --- | --- |
| `/redact/` | Carries most clicks, page one for the blur family. Frozen surface; no copy contradiction found. | None (frozen, SEO-51). |
| `/compress/` | Page-one boundary on the 100KB family; SEO-42 still open and SEO-63's star read due 2026-12-22. No contradiction. The island also takes JPG and PNG, which the copy never says. | None now, so the star read stays clean. Mention images after 12-22. |
| `/compress-image/` | Same 100KB boundary, photo queries. No contradiction. | None (SEO-63 read). |
| `/merge/`, `/split/` | Brand-only since 10-08; SEO-52 found no copy cause. No contradiction. | None (SEO-52). |
| `/he/merge/` | Page one for its main Hebrew query with 5.0 stars, under an AI Overview, few clicks. | None: reviewed Hebrew copy, and SEO-61/63 read its stars. Raised with Shlomi. |
| `/sign/` | Few impressions, all fill-and-sign at the edge of page one; incumbents own the field. No contradiction. | None. |
| `/unlock/` | See above. | Description, subhead, step 2, FAQ. |
| `/organize-pdf/` | Never crawled. FAQ said a protected PDF needs its password; the island sends restriction-only files to Unlock, which needs none (`unlockKinds` includes `owner-restricted`). | FAQ answer corrected. |
| `/pdf-to-image/` | Never crawled. "At full resolution" in the grid line and free note, and "no forced resolution downgrade", overstate the code: the resolution is the level you pick, and huge pages are capped at the canvas limit. "Ready as soon as you stop adjusting" is false above 30 pages (`AUTO_BUILD_PAGE_LIMIT`). Description lacked "PDF to image". | Those four sentences, and the description now leads with "Convert PDF to image". |
| `/image-to-pdf/` | Never crawled. Description lacked "image to PDF". "Each image becomes its own page" leaves out that an unreadable file is skipped and named. Phone photos come out upright (EXIF orientation), unmentioned. | Description, the formats answer, one sentence on upright photos. |
| `/scan-to-pdf/` | Never crawled. Step 3 and an FAQ promised a hand-off to Merge; Scan hands off to Sign, Highlight, Redact and Compress (`HANDOFF_TOOLS`). It also opens a PDF, unmentioned. | Step 3 and the FAQ name the real four; the camera FAQ mentions PDFs. |
| `/highlight-pdf/` | Indexed, far below page one. "A third click marks its sentence" is true on text pages only; on a scanned page it marks the line (`clickScope.ts`), and the page leads with scanned-page support. | Both sentences say so. |
| `/extract-pdf-pages/` | Never crawled. No contradiction. | None. |
| `/rotate-pdf/`, `/remove-pages/` | Indexed (remove-pages) or never crawled (rotate); no real query data. No contradiction. | None. |
| `/add-page-numbers-to-pdf/` | Indexed, page two for its exact phrase in a field of small sites and forums, the most winnable SERP in this round. No contradiction. Competitors offer position and format choices; ours numbers bottom centre only. | None on the page. Whether to offer number position is a product call, not a copy one. |

Titles and H1s are unchanged everywhere: no page in this round had a measured case for moving a title lead, and
the pages with real impressions are inside SEO-63's read.

## Left after landing

- Shlomi reads the two Hebrew edits (`he/pdf-to-image.yaml`, `he/image-to-pdf.yaml`, marked in `reviewNotes`).
- Indexing requests (Shlomi): `/unlock/`, `/organize-pdf/`, `/rotate-pdf/`, `/extract-pdf-pages/`, `/scan-to-pdf/`,
  `/highlight-pdf/`. `/image-to-pdf/` and `/pdf-to-image/` were requested on 2026-11-30: after landing, check URL
  Inspection; if either was crawled before this change went live, request it again so Google reads the new copy;
  if still queued, leave it.
- Read on 2026-12-22 together with SEO-63: URL Inspection for the eight pages above (crawled or not), and
  `/unlock/` queries for the restriction words, and a live search for "unlock pdkef".

## Done when

- `/unlock/` has a diagnosis from Search Console and live results, and its change is landed.
- Every other tool page has a written finding and either a change or a reason for none.
- Indexing is requested for each changed page (Shlomi), and the re-measure date is set.
