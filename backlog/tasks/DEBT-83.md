---
id: "DEBT-83"
title: "errors:read: every known item's fix commit is on main, and a missing one is a warning"
status: "in_progress"
priority: "P1"
epic: "robustness"
horizon: "now"
depends_on: []
---

# DEBT-83 · errors:read: every known item's fix commit is on main, and a missing one is a warning

*Filed 2026-11-30 from the daily error read.* 15 of the 17 `fixedIn` commits in `docs/error-known-items.json`
are not ancestors of `origin/main` (main's history was rewritten after they were recorded; for example ENC-02
names bb156a5b, a merge on a docs branch, while main carries the fix as 7d0a27ff2). `classify` in
`scripts/errors-known.mjs` asks `git merge-base --is-ancestor <fixedIn> <build>`, which answers "no" for any
build, so every report on the live build read as an old tab. Seven Redact reports on f9c788c were hidden
that way on 2026-11-30 (DEBT-82).

## Outcome

- Every `fixedIn` names the commit on main that carries the fix.
- `errors:read` prints a `WARNING` line for any `fixedIn` that is not an ancestor of `origin/main`, naming
  the entry, so a rewritten history can never again silently turn regressions into old tabs.

## Acceptance

- A unit test for the reachability check with an injected `run`, seen failing first.
- `npm run errors:read -- --days 2` prints no such warning after the hashes are fixed.
