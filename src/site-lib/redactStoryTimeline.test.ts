import { describe, expect, it } from 'vitest';
import { brushRoute, MOMENTS, redactStoryCss, storyTracks } from './redactStoryTimeline';

const M = MOMENTS;

describe('the Redact story, one thing at a time', () => {
  it('starts each move only after the one before it has finished', () => {
    const acts = [M.crest, M.push, M.wifi, M.shades, M.pull, M.dim, M.back, M.fold, M.tilt, M.box, M.size, M.paint];
    acts.slice(1).forEach(([start], i) => expect(start).toBeGreaterThanOrEqual(acts[i][1]));
  });

  it('lights every line in a pause, with nothing moving', () => {
    for (const cue of [M.works, M.ask, M.auto, M.keep]) {
      for (const [start, end] of [M.crest, M.push, M.wifi, M.shades, M.pull, M.back, M.fold, M.tilt, M.box, M.size, M.paint]) {
        expect(cue <= start || cue >= end).toBe(true);
      }
    }
    expect(M.end - M.keep).toBeGreaterThanOrEqual(4);
  });

  it('tells the brush the way the tool works: box, undo, Brush, size, paint, Auto', () => {
    const order = [M.box[1], M.undo, M.brush, M.size[0], M.paint[0], M.auto, M.keep];
    expect([...order].sort((a, b) => a - b)).toEqual(order);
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
