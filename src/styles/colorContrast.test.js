import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const globalCss = readFileSync(resolve(process.cwd(), 'src/styles/global.css'), 'utf8');
// LOC-09: the home page's Sea Glass color tokens moved from index.astro into
// the shared home layout, and with ARCH-56 into its first-screen section,
// src/components/home/HomeHero.astro, along with the hero's markup/CSS.
const homePage = readFileSync(resolve(process.cwd(), 'src/components/home/HomeHero.astro'), 'utf8');

function token(source, name) {
  const match = source.match(new RegExp(`${name}:\\s*(#[0-9a-f]{6})`, 'i'));
  if (!match) throw new Error(`Missing literal colour token ${name}`);
  return match[1];
}

function luminance(hex) {
  const channels = hex.match(/[0-9a-f]{2}/gi).map((value) => Number.parseInt(value, 16) / 255);
  const linear = channels.map((value) =>
    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrast(foreground, background) {
  const first = luminance(foreground);
  const second = luminance(background);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

const root = (name) => token(globalCss, name);
const home = (name) => token(homePage, name);

describe('Mint and paper contrast contracts', () => {
  it.each([
    '--color-surface',
    '--color-bg',
    '--color-primary-soft',
    '--color-primary-tint',
    '--color-paper',
  ])(
    'keeps primary text AA-readable on %s',
    (background) => {
      expect(contrast(root('--color-primary-text'), root(background))).toBeGreaterThanOrEqual(4.5);
    },
  );

  it.each(['--color-primary', '--color-primary-hover', '--color-primary-active'])(
    'keeps white button labels AA-readable on %s',
    (background) => {
      expect(contrast(root('--color-surface'), root(background))).toBeGreaterThanOrEqual(4.5);
    },
  );

  it.each([
    '--color-surface',
    '--color-bg',
    '--color-surface-sunken',
    '--color-primary-soft',
    '--color-primary-tint',
    '--color-paper',
  ])('keeps the solid focus ring at non-text contrast on %s', (background) => {
    expect(contrast(root('--color-primary'), root(background))).toBeGreaterThanOrEqual(3);
    expect(globalCss).toMatch(/--shadow-focus:\s*[^;]*var\(--color-primary\)/);
  });

  it.each([
    '--color-surface',
    '--color-bg',
    '--color-surface-sunken',
    '--color-primary-soft',
    '--color-primary-tint',
    '--color-paper',
  ])(
    'keeps muted body text AA-readable on %s',
    (background) => {
      expect(contrast(root('--color-muted'), root(background))).toBeGreaterThanOrEqual(4.5);
    },
  );

  it('keeps the refreshed homepage foregrounds AA-readable on its aqua field', () => {
    const background = home('--home-workspace');
    expect(contrast(root('--color-primary-text'), background)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(root('--color-annotation'), background)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(home('--color-text'), background)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(home('--color-muted'), background)).toBeGreaterThanOrEqual(4.5);
  });

  // QUAL-13: the citron stroke's own contract, and the editor toolbar's
  // --color-primary-soft hover fill (SignToolbar.module.css). QUAL-15 moved
  // the stroke from the h1 (which used --color-primary-text as its own
  // foreground, still covered above) to the subhead, whose text keeps its
  // plain lead colour under the band: ToolHero's `<p data-hero-sub>` sets no
  // color of its own (`.type-lead` in global.css is size/weight/line-height
  // only), so it inherits `body`'s `--color-text`. That pair joins the set.
  it.each(['--color-primary-text', '--color-citron-ink', '--color-text'])(
    'keeps %s AA-readable on the citron stroke',
    (foreground) => {
      expect(contrast(root(foreground), root('--color-citron'))).toBeGreaterThanOrEqual(4.5);
    },
  );

  it('keeps body text AA-readable on the toolbar hover fill', () => {
    expect(contrast(root('--color-text'), root('--color-primary-soft'))).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps the tool hero icon at non-text contrast on the darker end of its tile', () => {
    expect(contrast(root('--color-text'), root('--color-border-strong'))).toBeGreaterThanOrEqual(3);
  });
});
