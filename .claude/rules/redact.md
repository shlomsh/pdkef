---
paths:
  - "src/tools/redact/**"
---

# Redact

Loaded with any Redact file, beside `editor.md`. It holds the two decisions every Redact change goes through (PDK-233).

- **What has been done about a place is decided in `lib/placeState.ts` and nowhere else.** The note beside a box, the
  count on Download, Find, the check of the copy and Fix it each say only which states they take as an answer; with a
  rule of their own they disagreed about the same words on one screen. Guard: `hooks/placeReaders.test.tsx`, every kind
  of cover against every reader; a new one is a new row or column there.
- **Where a save is, is `state.save`, one step of `lib/saveStep.ts`.** Never a flag or a ref beside it. The document's
  `status` stays `editing` through a save.
