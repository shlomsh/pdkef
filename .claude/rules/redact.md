---
paths:
  - "src/tools/redact/**"
---

# Redact

Loaded with any Redact file, beside `editor.md`. It holds the two decisions every Redact change goes through (PDK-233). A slow or stalled save:
[docs/error-triage.md](../../docs/error-triage.md), section 5.

- **What has been done about a place is decided in `lib/placeState.ts` and nowhere else.** The note beside a box and the
  count on Download read it and say only which states they take as an answer. Find, the check of the copy and Fix it ask
  less, whether the words can still be read: `hiddenBy` in `lib/find/findMatches.ts`, which `placeState.ts` uses too (the
  check and Fix it also leave out what was skipped). Neither question gets a second rule: with their own, the parts
  disagreed about the same words on one screen. Guard: `hooks/placeReaders.test.tsx`, every kind of cover against the
  note, Download, Find and Fix it; a new one is a new row or column there.
- **Where a save is, is `state.save`, one step of `lib/saveStep.ts`.** Never a flag or a ref beside it. The document's
  `status` stays `editing` through a save.
