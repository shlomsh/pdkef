# CLAUDE.md

Guidance for Claude Code and any other coding agent in this repository. This file is deliberately
short: it holds what every agent needs in every session. Everything else is loaded on demand:

- **`.claude/rules/*.md`** - topic rules with `paths:` frontmatter, loaded automatically when you read a
  matching file. The table at the end says what each covers. From a prompt alone, open the relevant rule before editing.
- **[docs/troubleshooting.md](./docs/troubleshooting.md)** - read *before* debugging a silent island, a Playwright suite all red at once, or hydration dying on `'__H'`.
- **[docs/error-context.md](./docs/error-context.md)** - six questions to answer about **every** production error; read it *before* looking at one. [docs/error-triage.md](./docs/error-triage.md) is how to trace it, or a slow save.
- **Linear** (workspace PDkef, team `PDK`, through the Linear MCP connector) - every task. No task state in the repo.
- **[README.md](./README.md)** - for humans and the GitHub landing page, not agent guidance.
- **`docs/`** - design records for individual pieces of work, linked from the rule that needs them.
  [docs/sign-tool-product-decisions.md](./docs/sign-tool-product-decisions.md) is the confirmed Sign
  scope; consult it before reviving older proposals.

**Keeping this file thin is a rule, enforced by `npm run check:guidance` in CI.** A lesson earns one
line here only if every agent needs it every session; its narrative and evidence go in the topic rule
(or a `docs/` record the rule links). Never paste a post-mortem into this file.

## What this is

A 100% client-side, static web app: a suite of PDF tools (Merge, Split, Edit Pages, Compress, PDF to
Image, Image to PDF, Scan to PDF, Sign, Highlight, Redact, Unlock/Protect, plus Compress Image) that run in the browser and
rank for specific PDF keywords. **There is no PDF-processing server and files must never leave the
device.** Processing works offline once assets are provisioned. All twelve tools are implemented, indexed and registered in
`src/data/tools.js`. Runtime dependencies must use the permissive-license allowlist (MIT, Apache-2.0,
ISC, BSD-2/3, Zlib, 0BSD); `npm run test:licenses` enforces it.

## Commands

```bash
npm install
npm run dev       # local dev server (astro dev)
npm run build     # production build to dist/
npm run preview   # preview the production build (serves dist/ from disk)
npm run check:fast        # the loop (~10s): guards, units the diff reaches, tsc; CI runs the full suite
npm run check:push        # lead's pre-push gate (~30s): guards, types, build, sizes; no unit test
npm run check:e2e         # the diff's Playwright projects, chromium only (--perf adds perf); before landing rendering changes
npm test                  # whole unit suite (Vitest; jsdom only where vitest.config.js's DOM_TESTS says)
npm run test:e2e          # build + product e2e + font guards + export guards, each narrowed by scripts/affected-scope.mjs (~1.5 min)
npm run test:e2e:product  # the product specs on the current dist/ (~45s); test:e2e:fonts: the 25 font guards
```

- **Iterate with `check:fast`; run `check:push` once before a push**, not after every edit and not once
  per subagent. A subagent's brief names `check:fast -- --since <task start commit>` (or one spec). [test-tooling]
- E2E tests are sparse guardrails, roughly 1 e2e per 10 unit tests, only for what jsdom cannot prove
  (rendered rects, drag-time behaviour, page-edge behaviour, hydration/CSP flows). Playwright runs on
  4 workers (2 in CI, 3 for the product e2e jobs); a spec that asserts a wall-clock budget goes in `PERF_BUDGETS` in
  `playwright.config.js`, which always runs alone. [fonts-and-text] for the font guards.
- **One preview, on 4173, per worktree.** `astro preview` is a one-instance daemon and Playwright reuses
  whatever owns the port, so a second preview or a per-agent port silently tests another build.
- A fresh `git worktree` needs its own `npm install`; without it CSS Modules break silently (`styles.foo === undefined`).
- Deploy: push to `main`; Vercel builds at once and goes live when CI's `ci-green` job passes. [test-tooling]

## How we work

- **Team-lead mode.** For anything with independent pieces, delegate to Sonnet subagents instead of
  doing it all on the main thread; brief each one precisely and verify its report yourself — a
  subagent's summary describes intent, not necessarily what happened.
- **One subagent, one task, and small ones.** Research and exploration never happen on the main thread; inside the repo they go to the `researcher` agent.
  The lead makes the design call, then splits the work into narrow briefs (one change, one guard, one
  doc edit, one measurement) run in parallel; a brief names the concrete shape, not a goal to search
  for. Write the contract between the pieces first, give each agent disjoint files, and integrate and
  test each piece yourself as it lands. No fire-and-forget: read each agent's diff while it runs and stop
  one that drifts. A harder problem gets more subagents working in parallel, not more patience from one.
- **Mechanical edits go to the `implementer` agent** (`.claude/agents/implementer.md`): named files,
  one `check:fast`. Builds, previews and viewport sweeps run once in the lead or one verifier, starting
  from 3-4 viewports; wall time tracks brief size, at about 8s per tool call plus reasoning.
- **Review is a separate subagent with zero shared context** (the `reviewer` agent). Self-review confirms assumptions, it
  doesn't test them. The reviewer is spawned fresh, and every objection it raises must quote the exact line it applies to.
- **Simple wins.** Prefer the more elegant solution; three similar lines beat a premature abstraction.
- **Engineering is a core principle.** Isolation, DRY, and tests aren't optional extras. If a change is
  quietly causing tech debt (a slowing build, duplicated logic, missing isolation or coverage), open a
  Linear issue for it and spend the time on better engineering rather than pushing through.
- **The board reflects reality.** In Progress only while an agent works on it; else Blocked (time, data,
  others) or Needs Shlomi, saying what for. One lane project, one `Prefix` label. Comment, never rewrite
  a description. Split half-blocked issues. Pre-Linear tickets: `git log -- backlog/tasks/<ID>.md`.
- **Worktrees are the default, and they get cleaned up.** Do non-trivial work in its own `git worktree`
  and branch. Land it on `main` with a direct push, no PR: confirm with the user first, and check
  `origin/main`'s tip right before. Then watch that commit's CI until green (if we broke it, fix it) and clean
  up without asking: dev servers, leftover files, worktree and branch. Never delete unpushed work.
  **In the cloud**, push only to `main`; push your branch only to stop with unlanded work or run CI on it
  (it can't delete one; `prune-branches.yml` does nightly).

## Architecture

**Astro, `output: 'static'`, islands.** Every page is prerendered to flat HTML at build time.

- The SEO surface (H1, how-it-works, FAQ, JSON-LD) is `.astro` / `src/data/*.js` /
  `src/content/content-pages/*.yaml`, rendered at build time with zero JS shipped.
- The tools are Preact islands (`Pdf*Tool.tsx`, `client:load`) over `src/shell/BasePdfTool.tsx`, one
  folder per tool under `src/tools/<tool>/` (island, components, single-consumer lib modules, unit
  tests, `e2e/`); `src/components/` holds only the `.astro` site components and `HeroDemo/`. Sign and
  Redact share the framework-free `src/editor/` core (model, geometry, gesture controller, per-type
  registry). Every tool shares one on-device IndexedDB memory space (`src/lib/drafts/draftStore.ts`):
  a PDF a tool has opened stays in recents, per-tool work attaches to it, and nothing is ever cleared
  by opening a different file.
- Shared tool logic lives in `src/lib/` and `src/editor/`, shared chrome in `src/shell/` and
  `src/editor-ui/`; the rules between them are `docs/module-boundaries.md`, enforced by
  `test:module-boundaries`. `pdfjs-dist`'s worker is bundled as a same-origin asset, never from a CDN.
- Two request-time exceptions to "no server", none ever sees a PDF byte: `middleware.ts` negotiates
  `Accept: text/markdown`; `api/report.ts` receives star ratings.
- Styling is a scoped hybrid: Tailwind utilities for the static `.astro` surface, CSS Modules for the
  editor, inline styles only for per-element runtime geometry. `global.css` holds tokens and element defaults only.

## Invariants every change must respect

Each fixed a shipped bug or protects the product's reason to exist; the rule in brackets carries the evidence.

- **No file bytes ever leave the device.** No `fetch`/XHR of PDF contents, no external `connect-src`,
  no cookies or accounts. Anonymous, allowlisted maintenance telemetry is permitted and must never block
  the tools. CSP `connect-src 'self'` is the backstop. One exception: `/drive/` alone signs in with
  Google (`drive.file`), keeps its short-lived token on the device, and moves only the files a person
  picks or saves, directly between their device and `www.googleapis.com`. Other pages only link to it
  and never touch Google, except the press-only video frame on `/` and `/redact/`. [csp-scripts-pwa]
- **Nothing stays behind a Blur, Blackout or Whiteout.** The page is saved as one flat picture, no text or layer.
  Blur only softens: numbers can be read back from it, so never promise more. [redact]
- **The SEO shell stays static HTML.** Marketing, how-to, FAQ and JSON-LD are never moved into an
  island or injected client-side. One `<h1>` per page; primary keyword in title, h1 and description;
  FAQ JSON-LD must match on-page content. Off the table: SSR, any external `connect-src`, any JS
  shipped to the SEO surface but the pinned-notes island (SEO-57). [content-and-copy]
- **CSP is invisible in `astro dev`.** Any change to scripts, styles, `astro.config.mjs` or
  `vercel.json` is verified only by `npm run build && npm run preview`. Never `is:inline` a script;
  never add `script-src`/`default-src` to the `vercel.json` header. [csp-scripts-pwa]
- **Gesture golden rule.** Drag, resize and create mutate the DOM during the gesture and commit state
  exactly once on release, through `src/lib/gestures/controller.ts`. Never route `pointermove`
  through state or a store. Statically enforced by `check-gesture-golden-rule.js`. [editor]
- **Sign's field detection and document memory are pure logic, apart from the UX.** Every setting a person
  chooses is remembered per document and also becomes the default for new documents, except the
  direction. Any Sign UX calls them and never re-derives them. [editor]
- **Tools are one-shot; selection and text editing are separate states.** An armed tool disarms after
  one placement; double-click locks it; the "Stop" chip is the only exit on touch. [editor]
- **Fonts render identically on screen and in the export.** Always resolve a family through
  `src/editor/text/fonts.js`; every script needs a `SCRIPT_FALLBACKS` row and a shaping guard; never rasterise
  text to fix a mismatch. [fonts-and-text]
- **Every canonical URL ends in a slash.** Internal links carry the slash; a new route needs its
  non-slash → slash redirect pair in `vercel.json` in the same change (`npm run test:redirects`). [routing-and-pages]
- **Colors come from `:root` tokens in `global.css`, never literals.** Tailwind's `@theme` skips the
  default scale, so an undeclared utility compiles to *nothing*; declare the token first. A component
  must be listed in its page family's entry sheet in `src/styles/` or its utilities are missing on that
  page (`npm run test:css` names the page). [styling]
- **The home page is one canonical DOM that CSS reshapes; nothing is re-parented after load**, and its
  first screen (hero, launcher, dock) is one composed unit that nothing gets inserted into. [home-page]
- **Never reveal with an IntersectionObserver what JS first hid**; derive reveal state from scroll
  position (`animation-timeline: view()`). [home-page]
- **Service worker: `skipWaiting()` only when every tab is idle (MEM-10), best-effort precache except `/`, self-uninstall on a 404 manifest.** [service-worker]
- **Astro stays on major 7, no lower than `7.0.3`**: older majors carry published advisories; anything needing
  `legacy-peer-deps` is re-audited first. [dependency-pinning]

## Voice (for any user-facing text)

Warm, modest, positive: a person sharing something useful, not a company selling a product. First person
is welcome. Say what it does; no "limits" or "honest caveats" sections, no self-deprecating disclaimers,
and never a claim that isn't verified against the code. Plain facts over intensifiers ("Runs on your device. Free. Open source."). Privacy at human
altitude, never security jargon. Explain, don't compete: no competitor names (one page excepted, [content-and-copy]), no us-vs-them. Free
because it should be, not as a funnel. **No em dashes** (use spaced hyphens, commas, or split the
sentence). Never frame PDkef around how little time it took to build. The full voice guide, origin
story and SEO rules are in [content-and-copy]; SEO work starts from
[docs/seo-competitive-findings.md](./docs/seo-competitive-findings.md).

**Localization is a programme, not a ticket.** Per-language stage, coverage, the measured evidence
behind every hold and the date it comes back live on the languages page
(https://claude.ai/code/artifact/0758819e-6104-460e-8cf0-05bc3ee84e78, source and data snapshot in
`docs/i18n-status/`). Read it before proposing, building or retiring a language; a decision changes
there first, then in its LOC ticket. [content-and-copy]

## CI guardrails (invariants are checks, not prose)

`ci.yml` runs, in order: `check:guidance`, `test`, `typecheck`,
`test:editor-dependency-directions` (also the single-owner box-resize check), `test:module-boundaries`,
`test:gesture-golden-rule`, `test:detection-purity`, `check-class-resolution`,
`test:fonts`, `test:licenses`, `test:dependency-governance`, then `build`, `test:csp`, `test:seo`,
`test:redirects`, `test:css`, `test:weight`, `test:lazy-modules`, `test:precache-budget`, and Playwright. Ratchets (CSS duplication, dead bytes,
editor selectors in `global.css`) only ever go down: **the fix is to narrow what a page carries, never
to raise a limit.** Page-weight budgets are budgets, not ratchets.

## Where the detail lives

| Rule file (`.claude/rules/`) | Loads when you read | Headline |
| --- | --- | --- |
| `editor.md`; `redact.md` for Redact | `src/editor/**`, `src/editor-ui/**`, `src/tools/sign/**`, `src/tools/redact/**` | design standard, arming/selection model, editor hazards |
| `editor-toolbar.md` | `SignToolbar.module.css`, the toolbar components, `e2e/tool-toolbars/**` | main toolbar row: touch targets, wrapping, label fit |
| `tools-and-shell.md` | `src/tools/**`, `src/shell/**`, `src/lib/**`, `docs/ux-design-guidelines.md` | draft persistence, other tools, cross-tool hand-offs, UX guideline |
| `tests.md` | `src/test/**`, any e2e spec, `vitest.config.js`, `playwright.config.js` | test-first, waiting on signals, DOM test scope, per-platform text width, cross-tool test folder |
| `test-tooling.md` | `scripts/affected-scope.mjs`, `unit-scope`, `check-fast`, `check-push`, `nx.json` | which tests a change runs, `check:fast`, `check:push`, flakes |
| `fonts-and-text.md` | `src/editor/text/**`, `public/fonts/**`, shaping guards | screening protocol, per-script guards, subsetting, the five text stages |
| `styling.md` | `src/styles/**`, any `.css`, CSS guard scripts | palette, per-family utility sheets, CSS Modules boundary, ratchets |
| `csp-scripts-pwa.md` | `astro.config.mjs`, `vercel.json`, layouts | CSP layers and incidents |
| `service-worker.md` | `public/sw.js`, the manifest, precache scripts, `src/lib/appUpdate/**` | service worker invariants, precache, the update flow |
| `dependency-pinning.md` | `package.json`, the lockfile, `patches/**` | version pinning, `legacy-peer-deps` |
| `routing-and-pages.md` | `src/pages/**`, `src/data/**`, `middleware.ts`, `vercel.json` | tool registry, redirects, trust pages, Markdown negotiation |
| `content-and-copy.md` | `src/content/**`, `src/data/**`, `.astro` components, SEO docs | content collection, full voice guide, SEO invariants and acquisition |
| `home-page.md` | `src/pages/index.astro`, `HeroDemo/**`, `FileDropzone*`, `e2e/home/**` | layout/CLS invariants, launcher vs demo, scroll-driven reveal |

Design records: [docs/E4-headless-editor-core-plan.md](./docs/E4-headless-editor-core-plan.md) (editor
core), [docs/wysiwyg-text-architecture.md](./docs/wysiwyg-text-architecture.md) (text pipeline, current),
[docs/shaping-guard-platform-calibration.md](./docs/shaping-guard-platform-calibration.md) (why a guard's
green means what it means).
