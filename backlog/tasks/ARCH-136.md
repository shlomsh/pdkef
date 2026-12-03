---
id: "ARCH-136"
title: "A push runs what it affects since the last green run; the nightly runs everything"
status: "done"
priority: "P2"
epic: "unify-and-narrow"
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

## Result (2026-12-03)

- Landed as e9e074f87; the follow-up 7308bed8b fixed the font and export guards' cached `.deb`
  restore (one `dpkg -i` took the files in name order and stopped on libasound2's Breaks rule).
- Both landing runs went wide as expected and held the base at the last green commit (f5af33c) while
  RED-77 was red, so a red push was never followed by a narrowed green one.
- First ordinary push, run 47119593948 (1c17a5854, RED-78/79), against the full run 47114209516:

| | narrowed | full |
| --- | --- | --- |
| base | 7308bed, last green | f5af33c |
| unit files | 295 of 1052 | 1052 |
| unit test steps, summed | 199 s | 329 s |
| browser test steps, summed | 74 s (25 of 45 files) | 49 s |
| e2e specs | 180 of 180 | 180 of 180 |
| wall | 304 s | 299 s |

- Units save about 40% of their runner time; `vitest related` builds the whole import graph first,
  so the saving is smaller than the file count. Narrowed browser tests were slower than the whole
  project, so the browser shards now always run whole when any unit test is reached.
- Wall time is unchanged on a push like this one: it touched `src/lib/`, which every tool reaches, so
  e2e ran everything, and e2e is the long pole. Shortening a typical push needs e2e selection by the
  pages a change reaches, which this ticket did not take on.
