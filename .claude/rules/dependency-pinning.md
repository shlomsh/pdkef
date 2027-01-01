---
paths:
  - "package.json"
  - "package-lock.json"
  - "patches/**"
  - "scripts/check-dependency-advisories.mjs"
  - "scripts/verify-dependency-governance.mjs"
  - "docs/dependency-governance.md"
  - ".github/dependabot.yml"
---

# Dependency pinning

Loaded when touching `package.json`, the lockfile, `patches/` or the dependency governance scripts.
The headline is in CLAUDE.md: Astro stays on major 7 (no lower than `7.0.3`), and anything needing `legacy-peer-deps` is
re-audited first. A dependency that ships or changes a script or style is a CSP change too: see
`csp-scripts-pwa.md`.

## Astro/Vercel version pinning - don't casually upgrade

Astro stays on major 7 (no lower than `7.0.3`), not the `@vite-pwa/astro`-certified `^5.x` line, **on purpose**: `npm audit` showed Astro's own published security advisories (XSS via `define:vars`, slot names, spread props; SSRF) cover every version through `7.0.0-beta`, including all of 5.x. Downgrading to satisfy some other package's peer range would mean shipping a known-vulnerable Astro. If a future dependency wants an older Astro, re-verify with `npm audit` before downgrading — don't assume an older major is safer just because more tooling has caught up to it.


- **`legacy-peer-deps` is a smell, not a fix.** Astro stays on major 7 on purpose (security
  advisories cover every version through 7.0-beta). Any tool that forces `legacy-peer-deps` to install
  must be re-audited against that pin before adoption.

### Astro stays on 7.4.x (2027-01-01, Dependabot #120)

`package.json` holds `astro` at `~7.4.14`. Astro 7.5.0 changed how client chunk CSS reaches a page
(withastro/astro#18767): a page now links a client chunk's whole CSS unless its server build already has
every CSS module in that chunk. Our shared bundles (`tools-common`, MEM-37) mix many tools' modules, so
each tool page linked about 94 KB more CSS and `check-css-duplication.js` read 0.51x against 0.36x (same
through 7.5.8). Keeping the CSS modules out of the bundle groups did not change the figure and broke
`test:lazy-modules` and `test:precache-budget`. Before widening the range, build on the newer version
and run `npm run test:css`.

### Preact stays on 10.x (2026-10-05, Dependabot #33)

`@astrojs/preact@6.0.5` peers on `preact@^10.6.5`, so a preact 11 bump fails `npm install` with
`ERESOLVE` and takes every CI job and the Vercel preview down with it. We did not reach for
`--legacy-peer-deps`. `.github/dependabot.yml` ignores preact major updates.

**Revisit when `@astrojs/preact` lists preact 11 in its peer range.** Check with
`npm view @astrojs/preact version peerDependencies`; the ticket that owns this is
DEBT-40 (in Linear). When the range admits 11, delete the `preact` entry under
`ignore:` in `dependabot.yml`, run the full CI chain on a branch, and close the ticket. Our code has no
reason to move earlier, so a preact 11 PR before that is noise, not a missed upgrade.
