---
paths:
  - "src/styles/**"
  - "src/**/*.css"
  - "src/layouts/**"
  - "astro.config.mjs"
  - "public/manifest.webmanifest"
  - "scripts/check-class-resolution.js"
  - "scripts/check-dead-utilities.js"
  - "scripts/check-css-duplication.js"
  - "scripts/check-editor-global-css.js"
  - "scripts/check-page-weight.js"
  - "docs/archive/E2.*"
---


# Styling: tokens, Tailwind per page family, CSS Modules for the editor

Loaded when working on stylesheets, the theme, or the CSS guardrail scripts. The rules every agent gets
are in CLAUDE.md (declare a `@theme` token before a new utility; register a component in its page
family's entry sheet; colors only from tokens). This file is the mechanism, the boundary, and what the
CI ratchets measure.

## Theme / color palette

All color is CSS custom properties in `global.css`'s `:root`; never a hex/rgba literal in a component
or stylesheet. Current palette ("Mint and paper"): `--color-bg #faf7f1` (a warm off-white; mint as
the ground of every page read as one colour), `--color-surface #ffffff`, `--color-surface-sunken
#a5e9dd` (mint, where the work happens); `--color-text #0b4c4c`, `--color-muted #276460`,
`--color-muted-light #8fdccf` (decorative only, never readable text); `--color-paper #fff0e4` (edge
`#f0d8c4`), the one warm surface, used by the home page's dropzone tile, the trust chips, the plain dashed `.dropzone` (a tool's empty state is a white `--color-surface` sheet instead), Compress's note boxes, the home scroll story's cloud, Highlight's Full screen chip (READ-29), the rating notes, nothing else; `--color-clay #b97a50` (paper family, Merge file tags and that chip's corners, never text);
`--color-primary #007979` (hover `#006868`, active `#005a5a`, soft `#eef6f3`, tint `#c3f0e6`) for
buttons, focus rings and borders, with `--color-primary-text #006e6e` as the readable foreground form
for links and `currentColor` controls (never the surface token as text); `--color-success #5c7a3a`
(hover `#4a632f`, soft `#ebffd8`), `--color-danger #b84c58` (soft `#fcf1f3`), both retuned for the teal
base. `--color-citron #efffa6` (ink `--color-citron-ink #4f6c2d`) is the palette's one warm accent: a
stroke under a heading's lead phrase and the Redact tile's fill, never a ground and never a toolbar
button fill, where it read as too bold (QUAL-13). The home dock is `--color-primary` with
`--color-surface` labels: the first screen's bottom edge in the same ink as the On-device chip at its
top.

Every tool page carries the home hero's gradient on `.tool-stage` (`ToolPageLayout.astro`): all eleven
tool pages carry `data-layout='hero'`, and on the page-grid first screen the gradient is height-relative and
follows the stage's own height. Sign and Redact (`data-editor`) keep pixel stops on phones and in their
loaded and restoring states, tuned so the fade finishes by where the tool card begins and stays
mint below it. The citron stroke
sits in the subhead, never the h1: it marks the locale's `heroAccent` phrase ("on your device" in
English, `documentationMessages.ts`) inside `ToolHero.astro`'s subhead when it occurs there, because a
highlighter on "Free" reads as a price sticker and the H1's own query words are not the thing to point
at (QUAL-15, superseding QUAL-13's h1 stroke).

`node scripts/check-color-literals.mjs` (ARCH-88) fails any hex/rgb()/hsl() literal in a `.css` under `src/` outside `:root`, or in a JSX `style=` prop of a `.tsx` (ARCH-125); exceptions go in `scripts/color-literal-allowlist.json` with a reason.

Changing the theme: edit `:root`, then `grep -rn "rgba(0\|#[0-9a-f]\{6\}"` across `src/` and `public/`
for escaped literals (button/dropzone shadows and the body glow have been hardcoded before), and update
`theme-color` in `BaseLayout.astro`, `theme_color`/`background_color` in
`public/manifest.webmanifest`, the colors in `public/sitemap.css`, and the hand-coloured
`public/images/redaction-guide/flatten.svg` (mint strokes, primary teal) and `hero-letter.svg` beside it, none of which are CSS. A color-only change needs only a dev-server check.

## The styling boundary (scoped hybrid, landed 2026-07)

- **Tailwind** for the static `.astro` surface only (pages, heroes, cards, footer, dropzones, static
  buttons): no runtime state, no cascades.
- **CSS Modules**, colocated per component, for the editor (`SignTool/*`, `RedactTool`,
  `ElementToolbar`, resizers, element nodes). Keep semantic class names so descendant-state cascades
  (`.sign-element.active .sign-element-actions`) survive as real CSS inside module scope. Prefer them
  over `@apply`, which scatters editor styling back into a global file. `global.css` has zero editor
  selectors (`check-editor-global-css.js`).
- **Inline styles / custom properties** for per-element runtime geometry (`top/left/width/height/
  fontSize` percentages): continuous floats the JIT cannot emit classes for.
- The editor's stateful appearance is never inline conditional utility strings: state lives once as a
  class on the parent and CSS fans it out. Never delete a `.sign-*` cascade without checking every
  state (active, RTL, dark, mobile, whiteout) in a running editor.
- **An Astro `<style>` only reaches elements its own component renders.** Every compound selector
  outside `:global()` gets that component's `data-astro-cid-*` appended, so a rule written in a layout
  against a child component's element (`.tool-stage .tool-hero` in `ToolPageLayout.astro`, where the
  hero is `ToolHero.astro`'s) compiles to a selector nothing matches and fails silently. Wrap the whole
  selector in `:global(...)`, or put the rule in the component that owns the element, and verify a
  cross-component rule in the built CSS (`dist/`) rather than by reading the source. QUAL-10 measured
  a 32px hero drop at 900px from exactly this.

## Tailwind mechanics

- `global.css`'s `@theme` deliberately skips Tailwind's default theme, so a utility whose scale step is
  not declared (`font-bold`, `rounded-2xl`) compiles to **no CSS**, silently. Declare the token first.
  `@theme` is `static` because the editor's CSS Modules read `--shadow-sm`, `--ease-out`,
  `--radius-md` and the `--font-weight-*` steps, which Tailwind cannot see; tree-shaking them would make
  their presence depend on an unrelated `.astro` file using the same utility (580 bytes a page).
- **`transition-[...]` sets `transition-property` only, never the shorthand.** A comma list of
  properties is fine (`transition-[width,opacity] duration-[180ms]`); one with a duration baked in
  (`transition-[opacity_150ms]`) compiles to an invalid property list and the browser drops the whole
  declaration, so the home tiles did not animate for two epics with no error. Check the compiled CSS,
  not the class string.
- **Utilities are compiled per page family (ARCH-13).** Five entry sheets in `src/styles/` (`homePage`,
  `toolPage`, `contentPage`, `licensesPage`, `notFoundPage`) each import `global.css`, then
  `tailwindcss/utilities.css` with `source(none)`, then an explicit `@source` list of the markup that
  family renders (shared shell in `sharedSources.css`). Every page imports exactly one. `global.css` is
  tokens, element defaults and the `.type-*`/`.space-*` roles only, paid for on every page, so a rule
  belongs there only if every page needs it. **Adding a component to a family means adding it to that
  family's entry sheet**; `check-dead-utilities.js` checks each page against its own stylesheet and
  names the page and the class. `source(none)` also retires the old hazard of prose (`docs/`, root
  `.md`, plugin data files) being scanned for utility candidates.
- Emission order: the page stylesheet now comes **before** the CSS Modules. The only observable delta
  is that `:focus-visible { border-radius: 4px }` in `global.css` no longer beats module radii, so a
  focused editor card keeps its 16px shape; no element loses a focus ring. Kept on purpose: the old
  precedence was an accident of order.
- **The E2.2 CSS-Modules branch was re-implemented on `main`, not merged (`a825e33`).** `main` had
  restructured `PdfRedactTool` so far that a trial merge in a throwaway worktree kept both versions of
  the success block and orphaned download UI. Only the `.module.css` files and `global.css` deletions
  were reused; the class swaps were redone on top of `main`. A long-lived styling branch that touches
  every island is rebuilt that way, not merged.

## `build.inlineStylesheets: 'auto'` is a measured decision

Small sheets inline, larger ones are linked from `/shared/` under names that change only when the set
of CSS modules in them does (MEM-26). Measured on both axes for MEM-27 (2026-10-29): `'always'`
re-downloaded all 21 tool pages after any style edit (about 785 KB brotli per deploy for a returning
visitor), `'auto'` downloads only the changed sheet (about 35 KB). The price is about one round trip
before a cold first paint: +180 to +196 ms FCP on slow 4G, a few tens of ms on fast 4G and broadband.
`'never'` costs more on first paint for no update gain. A page's CSS is its inline `<style>` blocks
plus the sheets it links; every CSS guard reads both through `scripts/pageCss.mjs`, and
`check-page-weight.js` counts linked sheets in the first-load budget. Full numbers in the comment on
`inlineStylesheets` in `astro.config.mjs`.

## CI guardrails for CSS

- **Class resolution** (`check-class-resolution.js`, runs first in `test:css`): reads `src/**/*.jsx`
  and fails on a class string with no rule anywhere, a raw string whose rule is CSS-Modules-hashed, or a
  `styles['key']` lookup missing from its module (renders `class="undefined"`). Exists because the
  built-HTML guard only sees an island's initial markup: `UndoHistoryModal` (the change-history
  dialog, since removed) shipped unstyled against a module nothing imported, and `.hint-message` was deleted from `global.css` and never re-homed. **Before
  allowlisting a class in either script, check for a rule in some `.module.css`; if one exists, the bug
  is a missing import.**
- **Dead utilities** (`check-dead-utilities.js`): per page, against that page's own inline stylesheet.
- **Editor CSS ratchet** (`check-editor-global-css.js`): zero `sign-`/`sig-`/`redact-`/`editor-`/`el-`
  selectors in `global.css`.
- **CSS duplication** (`check-css-duplication.js`): hard ratchets that only go down. Limits as of
  2026-09-15 (41 pages; they now live in `scripts/ratchet-limits.json` under `css`, and `npm run test:ratchet-raises` fails a raise): **0.65x** duplication (measured 0.64x), **7,600**
  worst-page dead bytes (7,155 on the tool pages with no guides, 2026-11-07, after `toolPage.css` stopped generating utilities from words in comments), **148** single-page utilities (32). Duplication is
  the heaviest page family's mean shipped bytes per page over the site's distinct CSS (families are
  pages sharing an entry sheet, grouped by hashing each page's largest CSS block, inline or linked, not a
  hand-maintained map) - `MAX_FAMILY_DUPLICATION`, DEBT-12 - so a new page never moves it. **The fix is to narrow what a
  page carries, never to raise a limit.**
  **Read the numbers off the script, not off this line.** It said 7.00x/5.79x/7,567/144 until
  2026-09-12, having missed three re-bases (7.75x, 9.00x, 9.78x) as LOC-02/03/05/09 published the
  Hebrew edition - a stale figure in guidance is worse than no figure, because it reads as a budget
  someone has already blown. `node scripts/check-css-duplication.js` prints every limit beside its
  measured value, and the comments beside the constants in that file carry the dated re-base history. Date any correction
  here, or leave the numbers out.
  **A component few pages of a shared route render is the first place to narrow.** Astro attaches a
  component's scoped `<style>` to every page whose module graph imports it, rendered or not, and it
  follows dynamic imports too, so a conditional import changes nothing. `CompareFigure.astro` (LOC-15,
  2026-09-13) keeps its CSS as a string (`compareFigure.css?inline`, which the build minifies; `?raw` would ship
  the source comments), emits it as `<style is:inline>`
  where it renders, and the route that owns the `<head>` registers the hash (`components/inlineStyles.ts`;
  a component cannot, see [csp-scripts-pwa]) so `test:csp` passes; that took the factor 9.94x to 9.76x at 40 pages. `CompareTable.astro` is the
  same shape and the next candidate.
- **Page weight** (`check-page-weight.js`): two budgets per page, not ratchets: document plus
  eagerly-referenced JS (brotli), and eagerly-referenced images (as served: SVGs brotli, the rest raw). Runtime `import()` chunks are
  uncounted, so one going eager shows as a jump. Images count the largest `srcset` candidate, skip
  `loading="lazy"`, favicons and manifest icons; CSS `url()` images are invisible. Exists because the
  brand logo shipped for months as a 512x512, 153,946-byte PNG painted at 24px on 18 of 21 pages.
