import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import OpeningLogo from './OpeningLogo.tsx';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('OpeningLogo', () => {
  const container = document.createElement('div');
  afterEach(() => act(() => render(null, container)));

  it("lands each feather on the logo's own angle", () => {
    const drawn = Array.from(read('src/assets/logo/logo.svg').matchAll(/<g transform="rotate\((-?[\d.]+)\)">/g), (m) => Number(m[1]));
    const landed = Array.from(read('src/shell/OpeningLogo.module.css').matchAll(/transform: rotate\((-?[\d.]+)deg\)/g), (m) => Number(m[1]));
    expect(drawn).toHaveLength(8);
    expect(landed).toEqual(drawn);
  });

  it('is hidden from assistive tech and adds no text', () => {
    act(() => render(<OpeningLogo />, container));
    const root = container.querySelector('[data-opening-logo]')!;
    expect(root.getAttribute('aria-hidden')).toBe('true');
    expect(root.querySelector('svg')).not.toBeNull();
    expect(root.querySelector('[role], [aria-label]')).toBeNull();
    expect(root.textContent).toBe('');
  });

  it('gives two birds their own clip ids', () => {
    act(() => render(<><OpeningLogo /><OpeningLogo /></>, container));
    const ids = Array.from(container.querySelectorAll('clipPath'), (c) => c.id);
    expect(new Set(ids).size).toBe(4);
    for (const used of container.querySelectorAll('[clip-path]')) {
      const id = used.getAttribute('clip-path')!.slice(5, -1);
      expect(used.closest('svg')!.querySelector(`[id="${id}"]`)).not.toBeNull();
    }
  });
});
