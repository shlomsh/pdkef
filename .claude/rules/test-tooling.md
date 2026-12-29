---
paths:
  - "scripts/unit-scope*"
  - "scripts/affected-scope*"
  - "scripts/change-scope*"
  - "scripts/check-fast*"
  - "scripts/check-push*"
  - "scripts/pushGate*"
  - ".githooks/**"
  - "scripts/import-graph*"
  - "scripts/test-only-scope*"
  - "scripts/e2e-shard-plan*"
  - "scripts/e2e-projects*"
  - "scripts/e2e-spec-seconds.json"
  - "scripts/flake-*"
  - "scripts/ios-gate/**"
  - "docs/nx-affected-ci.md"
  - "nx.json"
  - "**/project.json"
  - "playwright.config.js"
  - "vitest.config.js"
---

# Test selection and the check commands

Loaded when working on the scripts that decide which tests run (`unit-scope`, `affected-scope`, Nx
projects), on `check:fast`, `check:push` or the iOS gate. Writing or fixing a test needs `tests.md`,
not this file.

## Unit-by-impact selection (`scripts/unit-scope.mjs`, ARCH-28)

Unit tests are selected by Vitest's own module graph, not by which Nx project a changed file's folder
belongs to: `resolveUnitScope()` feeds the changed files to `vitest related <files> --run
--passWithNoTests`, so a change picks up exactly the test files that actually import it (or import
something that imports it), transitively. `WIDEN_RULES` is the one pure, exported, unit-tested table
for what that import graph cannot see - a file a test reads with `node:fs`/`readdirSync` instead of
`import` (PDF fixtures, font binaries, a handful of one-off text reads), a test that walks the whole
repository at run time (`pdfRender.test.js`, `noCamelCaseSvgAttrs.test.js`, the import-scan guard), or global config that changes what "related" even means
(`vitest.config.js`, `astro.config.mjs`, `tsconfig*.json`, `package*.json`) - each row backed by the
ARCH-28 blind-spot inventory. A test that enumerates files at run time (a walk helper, `git ls-files`, a
glob, `import.meta.glob`, `collectSourceFiles`/`repoFiles`/`buildReachGraph`) must be named in a row whose
`match` covers every file under what it walks, tests and non-source files included (`src-tree-guards` for
src/); `test:spec-file-reads` fails one that no row names unless `WALK_EXEMPT` gives a reason. On
2026-12-16 `pdfPrimitives.test.js` had no row, so a `src/lib/drafts` change broke `npm test` with CI green. A matching row either adds specific test files to the seed list (passing
a test file's own path as a `related` seed selects exactly that file - Vitest seeds its "affected" set
with the `related` list itself before walking import edges) or widens the whole push to the full suite.
Locally this never widens (QUAL-24): where CI's rules would run everything - an oracle file, a `WIDEN_RULES`
whole-suite row, an unpaired deletion (`vitest related` on a path that no longer exists silently selects
zero tests, and a git-grep fallback was rejected as unreliable), or no base - the local run prints "CI runs
the full suite" and keeps only the tests `vitest related` reaches; an empty diff runs no unit tests, and an
unusable `--since` fails instead of widening. A **core-folder** change (`src/lib/`, `src/editor/`,
`src/shell/`, `src/pages/`) does not force the whole suite for units; Nx's `CORE_PROJECTS` rule (below)
still forces `everything` for e2e, font and export scope, which is unrelated. CI narrows units on a push too: `scope` runs `unit-scope.mjs` in `ci` mode, and seeds run `vitest related`
across the 4 node/jsdom shards and the 2 browser shards run whole (none skips both); `check:fast` selects by impact on its own diff, and `check:push` runs no unit test.

**What runs where.** Local = the diff (guards, reachable units, `tsc`; `check:fast` runs no browser test). CI push =
units narrowed as above, `typecheck` as its own job, and e2e, fonts and export guards narrowed by scope. `plan` (beside
`scope`) sizes the chromium e2e matrix, one to six shards (`site-build`, also from time zero, builds `dist`; the e2e jobs poll for it with `scripts/ci-wait-for-artifact.mjs`, ARCH-138), and `scripts/e2e-shard-plan.mjs` splits the specs by
recorded time (`scripts/e2e-spec-seconds.json`; refresh with `node scripts/e2e-shard-plan.mjs --record <dir>`).
Full regression (`ci.yml`, every 12 hours) = every spec once, the backstop for whatever a narrowed push skipped; it re-runs when the last
*successful* one was at another sha. A push diffs from the last green `ci.yml` run on `main` that is an
ancestor of HEAD (`scripts/ci-base.mjs`; none means the full suite; PRs use their base; the schedule has none).

Renames are a special case: `changedFilesWithStatus()` (in `change-scope.mjs`, used only by
`unit-scope.mjs`) leaves git's rename detection on (`-M`), unlike `changedFiles()`'s own deliberate
`--no-renames` (kept there for Nx *ownership*, DEBT-03 - a rename must affect both its source and
destination folder). A real move reports only its destination (status `A`) since the same import edges
still exist there; only a genuine, unpaired deletion keeps status `D` and triggers the whole-suite
widen.

## The iteration loop (`check:fast`, ARCH-30)

`npm run check:fast -- --since <ref>` tests what changed since `<ref>` (working tree plus untracked),
not the whole branch: the lead passes each subagent the commit its task started from. Without
`--since` the base is the merge-base with `origin/main`; a ref that does not resolve or is not an
ancestor of HEAD fails with an error rather than widening. Its typecheck is always `tsc --noEmit` with an
incremental cache in `node_modules/.cache/` (5s cold, 2s warm), after `astro sync` when
`.astro/types.d.ts` is missing; `astro check` (18-21s) runs only in CI's own `typecheck` job. It ends with one
`check:fast PASS|FAIL ...` line with per-step seconds; read that instead of re-running or piping the
output through `tail`. check:push keeps the whole-branch base. Measured on
2026-09-26 (ARCH-30): the unit step has a floor near 9s for any Sign edit because
`PdfSignTool.test.tsx` alone takes 6s, and 3 parallel runs nearly double it, so one check per task
beats several.

**Pushing to main needs a pass (`scripts/pushGate.mjs`).** `check:push` on a clean tree records its verdict, and the
`.githooks/pre-push` hook refuses a push to main unless the last one passed on exactly that tree. Commit first, then
run it. `--no-verify` is only for a commit CI is already green on. Never set a limit from a guess: `test:precache-budget` refuses a
build without PostHog's chunk ids, which read about 600 bytes low on `/open/` (2026-12-25).

## Nx-decided scope (`scripts/affected-scope.mjs`, `docs/nx-affected-ci.md`) - e2e, fonts, export guards

`scripts/affected-scope.mjs`'s own `deriveScope()`/`unit_paths` computation below is unchanged and
still backs `e2e_paths` narrowing (a tool project's own root) - it is simply no longer read to decide
which unit test files run; see the section above for that.

- The Nx project graph is the oracle: `affected-scope.mjs` asks `nx show projects --affected` for the
  changed files, then CI runs one narrowed `playwright test` per shard (and, historically, the now-
  retired `vitest run <unit_paths>` line - see above for what replaced it).
- `CORE_PROJECTS` (`site`, `shell`, `editor`, `lib`, and since ARCH-34 the two folders carved out of `site`:
  `data`, `site-lib`) widen e2e, font and export scope to everything unless
  import reachability (ARCH-32) can name the tools: Nx cannot (it connects `editor` to 18 of 19
  projects), so `narrowByReachability()` walks "who imports me" from every changed `src/` file
  (graph from `scripts/import-graph.mjs`, the scan `check-module-boundaries.mjs` shares) and every
  walk must end at a tool file, a tool's own page or an `e2e/` file under the always-run site-wide specs
  (tool specs also visit the home page and `/he/merge/`, so reaching any other page or spec goes wide). Then only those tools' `e2e/` run, plus the site-wide specs
  and the export guards; the summary line names the file that reaches each tool. It fails open to
  everything, with the reason, for CSS, content or any file the scan never saw, a module nothing
  live imports (`middleware.ts`, `api/`, `content.config.ts`, a file only a build script or a path
  string loads) and a diff with no `src/` file. ARCH-34: a CSS file with an importer is walked through
  that importer; `src/content/**` goes wide with its own reason (the layouts every page renders read
  the collections); `ANALYTICS.md` is docs-only; `public/.well-known/**` runs no spec (owned by
  `publicOwnerOf()` rather than an Nx `project.json`, which `public/` would publish); `public/images/**`
  stays unowned and widens (tool specs open `redaction-guide/sample.pdf`, `FileDropzone` fetches it,
  tool pages render `scan-guide/*`), as do `public/sw.js` and the other loose public files.
- The site-wide specs are split by directory into Nx projects tagged `site-e2e` (`e2e/<dir>/project.json`,
  root specs stay in `site-e2e`). A directory lists in `implicitDependencies` the `tool-<t>` projects whose
  pages its specs visit; a narrowed core verdict runs a directory only when it owns a changed or
  reached spec or declares a reached tool, and falls back to every site-wide path whenever it cannot
  tell (no tool reached, a changed file outside `src/`). `scripts/e2e-projects.test.mjs` fails when a
  spec visits a tool route its directory does not declare, so a new spec directory needs a
  `project.json` carrying the tag. Unit tests and `src/test/` support never count as
  reaching a tool. `scripts/import-graph.mjs` is an oracle file: a change to it runs everything.
- An affected `tool-<name>` project narrows e2e paths to that tool's own `src/tools/<name>/e2e/`.
- The 25 font screening guards (`fonts` Playwright project, `e2e/sign/`) run per-push only when a
  font-registry file, a guard spec/fixture, or the toolchain around them changed - a hand-written
  file-glob rule in `affected-scope.mjs` (`matchesFontsGlob`, ARCH-23), not whether Nx's `fonts`
  project is affected: that project's own `editor`/`lib`/`tool-sign` dependency edges produced only
  false positives (a Sign toolbar or tooltip change ran all 27, formerly, for zero coverage benefit -
  see ARCH-23 in git history). The two export-pipeline guards (the real `signPdf`, rasterised
  against a baseline, and language acceptance) moved to their own `export-guards` project
  (`e2e/export/`) in the same change: they keep a coarse whole-project Nx dependency on
  `editor`/`lib`/`tool-sign`, which is correct for them (only two cheap specs, and they exercise the
  export pipeline for real) and decided the normal way, by whether `export-guards` is affected.
- Any changed file no Nx project owns (`scripts/`, root config, `package*.json`, and the like) widens
  to everything, fail-open: ambiguous scope always widens, never narrows.

## `npm run check:push` (`scripts/check-push.mjs`, ARCH-29)

**Two commands, split by who runs them.** `check:push` is the lead's pre-push gate and has no
Playwright: guards, typecheck, build and the dist guards, with independent steps run
concurrently (guards + typecheck + build in one stage, dist guards after the build; output
shown only for a failure, the first failure kills the stage). `npm run check:e2e` is the build plus
the Playwright projects the diff selects, chromium only (webkit is CI's); `-- --perf` adds the
wall-clock perf project. Subagents run neither, only `check:fast`. CI still runs the whole unit suite.
It runs **no unit test**: `check:fast` runs those the diff reaches and CI runs them again, and they were 157s of a 182s gate (2026-12-25). So run `check:fast` on the final code before a push.
After adding a browser test, `node scripts/check-browser-test-count.mjs --collect <file>` says whether CI will refuse it: move a case to jsdom, never raise the record.

The local pre-push command: computes the same scope as CI, once, then runs only the steps that scope
needs, stopping at the first failure. It never re-derives the scope itself - it calls
`affected-scope.mjs`'s own exported `resolveScope`/`runE2eProduct`/`runE2ePerf`/`runFonts`/
`runExportGuards` against one base (the
merge-base of `origin/main` and `HEAD`) and one file list (the working tree against that base,
uncommitted and untracked files included, so it works before a commit too). The one question it adds
that the oracle doesn't answer is whether the diff reaches `dist/` at
all - `fileCannotReachDist()`'s allowlist (docs, `.github/`, `*.test.*`, `src/test/`, `e2e/`
specs, and `scripts/` other than the handful `npm run build` itself invokes) gates the build and its
dist guards; anything not on that allowlist defaults to "reaches dist," same fail-open direction as
every rule above. A diff that only needs Playwright still triggers a build even when it doesn't reach
`dist/` on its own - Playwright cannot run against a stale one. QUAL-36: the scripts a dist guard runs, their relative imports, and any `scripts/*.json` (guard data) count as reaching dist. A docs-only diff runs only
`check:guidance`, as CI does; an empty diff, or no resolvable base, runs the guards and `tsc` only.

ARCH-31 (measured 2026-09-26: a `merge.test.js`-only push ran 67s of Playwright, and 50 of the last
79 pushes ran every spec) narrows three things. A diff of only `*.test.*`/`*.spec.js` files (plus
docs) runs no Playwright for a unit test and only the changed specs otherwise, with the font and
export guards only when one of their own specs changed (`narrowTestOnlyChange()`, in `scripts/test-only-scope.mjs`; since QUAL-35 CI applies it too, through `resolveScope`'s `finishScope`); a spec helper or
fixture keeps the Nx verdict. The local typecheck is always `tsc`; CI's `typecheck` job runs `astro check`. When the diff has an `.astro` file, check:push also runs `astro check` over the `.astro` files alone (`tsconfig.astro.json`, 6s). Port 4173 is machine-wide
and Playwright reuses whatever holds it locally, so check:push refuses to start when another
worktree's process (or one whose directory it cannot read) holds it.

## Production waits for `ci-green` (PDK-184)

`ci-green` is `ci.yml`'s last job: it passes only when every gating job passed or was skipped on purpose.
A Vercel Deployment Check holds the production domains until it passes, matched by the job's name.
Only a push reports as `ci-green`: a full regression skipped as unchanged would pass on a commit whose push run failed.
A commit whose CI a newer push cancelled never goes live; the newer one does, docs-only too: Vercel skips a build only
when all is docs since the commit it is serving (`scripts/live-commit.mjs`).
A flaky failure is released by re-running the failed jobs, but only on the newest commit: a re-run cancels a newer run.
The emergency way out is Force Promote on the deployment's page in Vercel.
A deploy by hand (`npm run deploy:prod`) carries no GitHub commit, so its `ci-green` stays "running" for good: once CI
is green on that commit, promote it. A push that `vercel ls` does not list was never built; the next push carries it.

## Flakes: read CI, then fix the cause (`npm run flakes`)

`npm run flakes` (`scripts/flake-sweep.mjs`, about 30 s, needs `gh`) lists every test CI failed in the last 8 days,
unit, browser and Playwright, as `flake` (the same commit passed), `suspect` (went away with nothing near it changed)
or `change`. The full-regression flake report reads only Playwright's JSON. A scheduled task runs it weekly. For each flake:
force the bad order (CPU throttling, a held read or response) until the test fails every time, then fix what that shows,
in the product when a person on a slow device would see it too. Never a retry, a longer timeout or a looser bound; with
no proven cause, make the next failure say more and leave the ticket open.

## `npm run gate:ios`: Sign fill mode in the iOS Simulator (SNG-07)

Real iOS Safari behaviour that Playwright's WebKit can't reproduce: native taps, the software keyboard,
iOS's zoom on focus. `scripts/ios-gate/` drives a booted iPhone simulator through Appium's XCUITest
driver and prints PASS / FAIL per scenario: tap a field (focus, keyboard up, no zoom out),
type, the keyboard's Next, tap outside, and pinch then Next (zoom kept). Screenshots go to
`$TMPDIR/pdkef-ios-gate/`.
- Needs Node 22.22.2+ or 24.15+ (Appium 4's own range), Xcode, a booted iPhone simulator,
  the preview on 4173 (`npm run build && npm run preview`), and
  the driver once: `node scripts/ios-gate/install-driver.mjs` (it installs xcuitest into `node_modules/.cache/appium`
  and pins that cache's `shell-quote` to a patched release; the cache sits outside the lockfile, so the repo's
  override and `npm audit` do not cover it).
- Run it by hand before a release and after a Sign mobile change. It is not in `check:push` or CI.
- The pinch scenario drives Appium's `mobile: pinch` and passes or fails on the app (SNG-20): a pinch
  does not dismiss the keyboard, and Next holds the zoom. It starts from the tap outside, with no reload.
  Toolbar and font sheet focus stay in
  Playwright's WebKit project (`fill-mode-phone-regressions.spec.js`).
- Appium's tap in the strip beside the page is not a finger's: iOS often makes no click from it, so "tap
  outside" taps blank page (PDK-231). Before calling a gate failure a Sign bug, repeat the tap by hand.
- `astro preview` here binds to Astro's default port unless told: use
  `npm run preview -- --host ::1 --port 4173` (the gate reaches it over `[::1]`), and stop it after.
