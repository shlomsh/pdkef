import { describe, expect, it } from 'vitest';
import { brushRoute, MOMENTS, redactStoryCss, storyTracks } from './redactStoryTimeline';

const M = MOMENTS;

describe('the Redact story, one thing at a time', () => {
  it('starts each move only after the one before it has finished', () => {
    const acts = [M.crest, ...M.taps, M.shades, M.pull, M.dim, M.back, M.look, M.fold, M.settle, M.box, M.size, M.paint];
    acts.slice(1).forEach(([start], i) => expect(start).toBeGreaterThanOrEqual(acts[i][1]));
  });

  it('lights every line in a pause, with nothing moving', () => {
    for (const cue of [M.works, M.ask, M.auto, M.keep]) {
      for (const [start, end] of [M.crest, ...M.taps, M.shades, M.pull, M.back, M.look, M.fold, M.settle, M.box, M.size, M.paint]) {
        expect(cue <= start || cue >= end).toBe(true);
      }
    }
    expect(M.end - M.keep).toBeGreaterThanOrEqual(4);
  });

  it('taps the switch and lets go: only the real connection turns it, or the Wi-Fi', () => {
    const tracks = storyTracks();
    const rest = 'translate: 0 0';
    for (const part of [tracks.knob, tracks.nudge]) expect([part[0][1], part.at(-1)![1]]).toEqual([rest, rest]);
    expect(Object.keys(tracks).filter((name) => /^(on|arc|w\d|slash)$/.test(name))).toEqual([]);
  });

  it('tells the brush the way the tool works: box, undo, Brush, size, paint, Auto', () => {
    const order = [M.box[1], M.undo, M.brush, M.size[0], M.paint[0], M.auto, M.keep];
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('takes presses on the switch only while the night is the scene, and leaves the tab order after it', () => {
    const { live } = storyTracks();
    const at = (tick: number) => live.filter(([start]) => start <= tick).at(-1)![1];
    expect(at(M.pull[0])).toContain('pointer-events: auto');
    expect(at(M.pull[1])).toContain('pointer-events: none');
    expect(at(M.pull[1])).toContain('visibility: visible');
    expect(at(M.play)).toContain('visibility: hidden');
  });

  it('looks down before the tray opens, so it opens in the middle of the window, not under its edge', () => {
    const { tilt } = storyTracks();
    const before = tilt.filter(([tick]) => tick <= M.fold[0]).at(-1)!;
    expect(before[1]).toContain('var(--look-y)');
    expect(tilt.filter(([tick]) => tick > M.fold[0] && tick < M.fold[1])).toEqual([]);
  });

  it('leaves the film running long enough to be watched', () => {
    expect(M.back[0] - M.play).toBeGreaterThanOrEqual(6);
  });
});

describe('the scroll-timed CSS', () => {
  const css = redactStoryCss();

  it('writes one keyframes rule per moving part, with stops in order inside the pin', () => {
    for (const [name, stops] of Object.entries(storyTracks())) {
      expect(css).toContain(`@keyframes rs-${name}{`);
      const at = stops.map(([tick]) => tick);
      expect([...at].sort((a, b) => a - b)).toEqual(at);
      expect(at[0]).toBeGreaterThanOrEqual(0);
      expect(at.at(-1)).toBeLessThanOrEqual(M.end);
    }
  });

  it('moves only where scroll timelines exist and motion is welcome', () => {
    const gate = css.indexOf('@supports (animation-timeline: view())');
    expect(gate).toBeGreaterThan(-1);
    expect(css.slice(0, gate)).not.toContain('animation-name');
  });

  it('ships no colour of its own and no line breaks', () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i);
    expect(css).not.toContain('\n');
  });
});

describe('the brush', () => {
  it('keeps one speed along the line, so the ring stays on the end of the stroke', () => {
    const route = brushRoute(12);
    const steps = route.slice(1).map(([x, y], i) => Math.hypot(x - route[i][0], y - route[i][1]));
    expect(Math.max(...steps) / Math.min(...steps)).toBeLessThan(1.05);
    expect(route[0]).toEqual([172, 233]);
    expect(route.at(-1)).toEqual([268, 171]);
  });
});
