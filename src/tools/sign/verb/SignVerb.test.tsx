import { readFileSync } from 'node:fs';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import SignVerb from './SignVerb.tsx';
import styles from './SignVerb.module.css';

function mount() {
  const host = document.createElement('div');
  document.body.appendChild(host);
  act(() => render(<SignVerb />, host));
  return host;
}

describe('SignVerb', () => {
  it('draws the signature as a path with pathLength 1', () => {
    const host = mount();
    const sig = host.querySelector('path');
    expect(sig).not.toBeNull();
    expect(sig.getAttribute('pathLength')).toBe('1');
  });

  it('has the field and the caret', () => {
    const host = mount();
    expect(host.querySelectorAll('rect').length).toBeGreaterThan(0);
    expect(host.querySelectorAll('i').length).toBeGreaterThanOrEqual(4);
  });
});

describe('SignVerb words', () => {
  const sheet = document.createElement('style');
  // The module as the browser gets it: :global() unwrapped and every class under its built name.
  sheet.textContent = readFileSync('src/tools/sign/verb/SignVerb.module.css', 'utf8')
    .replace(/:global\(((?:[^()]|\([^()]*\))*)\)/g, '$1')
    .replace(/\.([a-z]+)\b/gi, (whole, name: string) => (styles[name] ? `.${styles[name]}` : whole));

  afterEach(() => {
    sheet.remove();
    document.documentElement.removeAttribute('dir');
  });

  function styleOf(dir: 'ltr' | 'rtl') {
    document.documentElement.dir = dir;
    document.head.append(sheet);
    const host = mount();
    host.style.textAlign = 'center'; // as the tool page's sheet does
    host.style.setProperty('--u', '1px'); // the stage's unit
    return (name: string) => getComputedStyle(host.querySelector(`.${styles[name]}`)!);
  }

  it.each(['ltr', 'rtl'] as const)('are upright and start at the edge of the field in %s', (dir) => {
    const style = styleOf(dir);
    for (const word of ['fl', 'typed', 'xg']) {
      expect([word, style(word).fontStyle, style(word).textAlign]).toEqual([word, 'normal', 'start']);
    }
  });

  // The box is mirrored in RTL, so its left is the line's start. A clip that read right to left would hold the
  // line by its end, and the last letters would show first.
  it('uncover a Hebrew name from its first letter', () => {
    const style = styleOf('rtl');
    expect(style('clip').direction).toBe('ltr');
    expect(style('typed').direction).toBe('rtl');
  });

  it('type a shorter way for the shorter Hebrew name, so the caret stays near it', () => {
    const typed = (dir: 'ltr' | 'rtl') => Number(styleOf(dir)('pg').getPropertyValue('--name').match(/[\d.]+/)?.[0]);
    expect(typed('rtl')).toBeGreaterThan(0);
    expect(typed('rtl')).toBeLessThan(typed('ltr') * 0.7);
  });
});
