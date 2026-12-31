import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import MoodLogo from './MoodLogo.tsx';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('MoodLogo', () => {
  const container = document.createElement('div');
  afterEach(() => act(() => render(null, container)));

  it("opens each feather to the logo's own angle", () => {
    const rules = Array.from(read('src/shell/MoodLogo.module.css').matchAll(/\.root (\[data-head\][^{]+) \{ --angle: (-?[\d.]+); \}/g));
    expect(rules).toHaveLength(8);
    act(() => render(<MoodLogo stars={3} />, container));
    for (const [, selector, angle] of rules) {
      expect(Array.from(container.querySelectorAll(selector), (g) => g.getAttribute('transform')), selector).toEqual([`rotate(${angle})`]);
    }
  });

  it('tilts everything but the coin, and carries the stars for its mood', () => {
    act(() => render(<MoodLogo stars={2} />, container));
    const head = container.querySelector('[data-head]')!;
    expect(head.querySelectorAll('[data-lid], [data-joy]')).toHaveLength(2);
    expect(head.querySelector(':scope > circle')!.getAttribute('r')).toBe('3.8');
    expect(head.previousElementSibling!.getAttribute('r')).toBe('66');
    expect(container.querySelectorAll('svg > g > [data-spark]')).toHaveLength(3);
    expect(container.querySelector('span')!.dataset.stars).toBe('2');
    act(() => render(<MoodLogo stars={null} />, container));
    expect(container.querySelector('span')!.hasAttribute('data-stars')).toBe(false);
  });
});
