import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import SignVerb from './SignVerb.tsx';
import styles from './SignVerb.module.css';

let host: HTMLElement | null = null;

afterEach(() => {
  if (host) render(null, host);
  host?.remove();
  host = null;
  document.documentElement.removeAttribute('dir');
});

/** The name's clip and its line, on screen, part way through the typing and at its end. */
function typingFrames(dir: 'ltr' | 'rtl') {
  document.documentElement.dir = dir;
  host = document.createElement('div');
  document.body.append(host);
  act(() => render(<SignVerb />, host!));
  const clip = host.querySelector(`.${styles.clip}`)!;
  const line = host.querySelector(`.${styles.typed}`)!;
  const [typing] = clip.getAnimations();
  typing.pause();
  const at = (time: number) => {
    typing.currentTime = time;
    return { clip: clip.getBoundingClientRect(), line: line.getBoundingClientRect() };
  };
  return { part: at(800), end: at(1400) };
}

describe('SignVerb typing', () => {
  it.each([
    ['ltr', 'left'],
    ['rtl', 'right'],
  ] as const)('in %s the name holds still and is uncovered from its %s', (dir, start) => {
    const { part, end } = typingFrames(dir);
    expect(part.clip.width).toBeLessThan(end.clip.width);
    expect(part.clip[start]).toBeCloseTo(end.clip[start], 0);
    expect(part.line.left).toBeCloseTo(end.line.left, 0);
  });
});
