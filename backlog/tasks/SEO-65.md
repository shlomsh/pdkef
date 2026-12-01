---
id: "SEO-65"
title: "Words sent after five stars without the share box ask once whether the site may show them"
status: "done"
priority: "P2"
epic: "search-and-languages"
depends_on: ["SEO-56", "SEO-62"]
---

# SEO-65 · Ask once before private words go out

Shlomi, 2026-12-01: a 5-star note from Texas ("Very satisfied. Will tell my friends about it.") arrived without the
share box ticked, so the site can never show it. 7 of the first 10 notes ticked the box; the rest most likely missed it.
A pre-ticked box was considered and rejected: it records people who did not notice, and in the EU a pre-ticked box is
not consent (Planet49, CJEU 2019).

## What changes

- After five stars, pressing Send with words and the box unticked does not send yet. The form asks once, in place of
  the Send button: "May PDkef show these words on the site, with your region and no name?" with two buttons,
  "Yes, show them" and "Keep them private". Either one sends the words once, with or without `share`.
- Ticking the box first sends at once, as before. The question never appears twice in one modal.
- Leaving at the question (Done, Escape, the backdrop) still sends the words, private, so nothing written is lost.
- The low-rating reason (1 to 4 stars) is unchanged: it is never shown on the site.
- English and Hebrew strings. No change on the wire or in the store: one comment record per note, as now.

## Done when

- Unit tests in `src/shell/RatingModal.test.tsx` cover: unticked Send asks and sends nothing; each answer sends once
  with the right `share`; ticked Send skips the question; leaving at the question sends private.
- Checked in the dev server in English (Merge, after a real download); the Hebrew strings are covered by a unit test.

## Review

A fresh reviewer found: a second send on leaving after a failed send, words editable while the question was open,
focus lost when the question opened, and Hebrew buttons that did not agree with "המילים". All fixed with tests first.
