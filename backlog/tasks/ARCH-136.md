---
id: "ARCH-136"
title: "A push runs what it affects since the last green run; the nightly runs everything"
status: "in_progress"
priority: "P2"
epic: "unify-and-narrow"
horizon: "now"
---

# ARCH-136 · Push runs what it affects, the nightly runs the rest

*Filed 2026-12-03.* Shlomi: Nx exists to run only what a change reaches, and we already have a nightly
full run as the backstop, yet every push runs the whole unit suite and most pushes run every e2e spec.
This supersedes QUAL-24's "CI runs every unit test on every push".

## What we found (2026-12-03)

- CI never runs Nx tasks; Nx is only the affected-projects oracle inside `scripts/affected-scope.mjs`.
  Moving to per-project `nx affected -t test` with a cache would select *more* than today: Nx's
  edges are per project, and `editor`, `shell` and `lib` reach nearly every project, while
  `vitest related` follows file imports (a push that needs 12 unit files ran all 1088). So Nx stays
  the oracle; what changes is the policy.
- The nightly does run everything (run 47017467642: 180/180 specs, 1088/1088 unit files).
- Replay of 30 pushes: 17 ran the full e2e suite. About 9 of those widened only because
  `.oxlintrc.json` has no verdict in `scripts/unowned-verdicts.mjs`, which also turned font guards on.
- Six of the last eight red nightlies were `update-cost` (a real page-weight budget on the last two
  deploys, not a test), and a red nightly is never re-run when nothing lands after it.
- The nightly `--repeat-each=2` caught three flaky specs (10-27, 11-06) and nothing since.

## Scope

- **Base = last green run.** Every job diffs from the newest successful `ci.yml` run on `main` whose
  commit is an ancestor of HEAD (`scripts/ci-base.mjs`), not `github.event.before`, so a red push
  followed by a docs push still tests the red push's change. No green ancestor or an API error: no
  base, which already means the full suite.
- **Units narrowed on push.** CI uses `selectUnitTests` in `ci` mode (the `tests:'all'` rows for the
  lockfile, configs and `ci.yml` still run everything) and `vitest related`; one job instead of four
  shards when narrowed, none when nothing is selected. Same for the browser unit project.
- **`.oxlintrc.json`** gets an unowned verdict: no e2e, no font guards.
- **Nightly**: no `--repeat-each=2`; `nightly_unchanged` compares against the last *successful*
  nightly so a red night runs again; `update-cost` moves to its own workflow so a budget overrun no
  longer turns the test nightly red.

## Not in scope

Per-project Nx `test` targets, an Nx cache, and turning widen rules into Nx `inputs` (see above).

## Done when

- Unit tests for `ci-base.mjs` and the `.oxlintrc.json` verdict, seen failing first.
- `docs/nx-affected-ci.md` and `.claude/rules/test-tooling.md` describe the new policy.
- The landing run widens (it edits `ci.yml`); the first ordinary push after it shows narrowed units,
  recorded here with run ids and wall time against the ~295 s / ~157 s baselines.
