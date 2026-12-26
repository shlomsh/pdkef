// The Redact page's scroll story (RedactStory.astro, docs/redact-story.md): when each
// thing happens. redactStory.css holds the shapes, colours and layout; this file holds
// the moments and writes the scroll-timed CSS from them, like theOTimeline.ts does for The O.
//
// Counted in ticks from the moment the stage pins: one notch of a mouse wheel, 12svh.
// Scroll is the only clock, and only one thing moves at a time, with a pause around
// every line of text. To slow something down, change its numbers here.
const TICK = 12;

type Span = readonly [number, number];

/** @testSeam */
export const MOMENTS = {
  // Night. The crest opens, his bill taps the switch twice, the shades drop. The switch and the
  // Wi-Fi are the visitor's own: only their connection turns them (redactStory.css).
  crest: [1, 6.5] as Span,
  taps: [[8, 9.8], [10.6, 12.4]] as readonly Span[],
  works: 13.5,
  shades: [16.5, 17.5] as Span,
  // The night turns out to be the film on the screen of the seat in front.
  pull: [19.5, 25.5] as Span,
  poster: 26,
  dim: [27.5, 29.5] as Span,
  play: 30,
  back: [37, 41] as Span,
  // We look down, and the tray swings open towards us with a document on it.
  // Looking down comes first: hung from the seat, the tray would open under the window's edge.
  look: [41.4, 43.2] as Span,
  fold: [43.8, 48] as Span,
  settle: [48.4, 50.4] as Span,
  ask: 50.8,
  // A box takes the boarding pass too, so it is undone.
  box: [52, 55] as Span,
  undo: 57,
  // Brush, its size, the stroke, and Auto, which matches the paper.
  brush: 58,
  size: [59.2, 61.2] as Span,
  paint: [62.4, 67.4] as Span,
  auto: 69.4,
  keep: 71,
  end: 76,
};

const M = MOMENTS;

/** One stop: the tick, what holds there, and how the move that leaves it is eased. */
type Stop = readonly [tick: number, css: string, ease?: string];

const SMOOTH = 'cubic-bezier(0.45, 0.05, 0.4, 1)';
const move = ([start, end]: Span, from: string, to: string, ease = SMOOTH): Stop[] => [[start, from, ease], [end, to]];
/** Things that switch rather than move take a third of a tick, so scrolling back undoes them the same way. */
const FADE = 0.35;
const appear = (at: number): Stop[] => [[at, 'opacity: 0'], [at + FADE, 'opacity: 1']];
const vanish = (at: number): Stop[] => [[at, 'opacity: 1'], [at + FADE, 'opacity: 0']];
const between = (on: number, off: number): Stop[] => [
  [on, 'opacity: 0'], [on + FADE, 'opacity: 1'], [off, 'opacity: 1'], [off + FADE, 'opacity: 0'],
];

// The crest: the logo's eight feathers, back to front, at these angles. Folded, they lie
// together along the back of the head; the front one leads and the rest follow like a hand fan.
const FEATHERS = [-79, -62.5, -46, -30, -7, 10, 29, 47];
const feather = (angle: number, i: number): Stop[] => {
  const lag = 0.32;
  const start = M.crest[0] + (7 - i) * lag;
  const length = M.crest[1] - M.crest[0] - 7 * lag;
  const folded = ((-86 - angle) * 0.94).toFixed(1);
  return [
    [start, `rotate: ${folded}deg`, SMOOTH],
    [start + length * 0.8, `rotate: ${i < 7 ? 3 : 2}deg`, SMOOTH],
    [start + length, 'rotate: 0deg'],
  ];
};

// The stroke over DRAFT, in the picture's own units (RedactStory.astro draws this curve).
export const BRUSH_LINE = [[172, 233], [202, 210], [228, 200], [268, 171]] as const;

/**
 * Points along the stroke at even distances: the stroke is drawn by length, so the ring must be too.
 * @testSeam
 */
export function brushRoute(steps = 8): [number, number][] {
  const [a, b, c, d] = BRUSH_LINE;
  const at = (t: number): [number, number] => {
    const axis = (k: 0 | 1) => (1 - t) ** 3 * a[k] + 3 * (1 - t) ** 2 * t * b[k] + 3 * (1 - t) * t * t * c[k] + t ** 3 * d[k];
    return [axis(0), axis(1)];
  };
  const fine = Array.from({ length: 401 }, (_, i) => at(i / 400));
  const run = [0];
  for (let i = 1; i < fine.length; i++) run.push(run[i - 1] + Math.hypot(fine[i][0] - fine[i - 1][0], fine[i][1] - fine[i - 1][1]));
  return Array.from({ length: steps + 1 }, (_, s) => {
    const i = run.findIndex((length) => length >= (run[400] * s) / steps - 1e-9);
    return [+fine[i][0].toFixed(2), +fine[i][1].toFixed(2)];
  });
}

/**
 * Every moving part, by the class it animates (`film` is `.rs-film`).
 * @testSeam
 */
export function storyTracks(): Record<string, Stop[]> {
  const route = brushRoute();
  const tap = (reach: string): Stop[] => M.taps.flatMap(([start, end]): Stop[] => [
    [start, 'translate: 0 0', SMOOTH], [start + (end - start) * 0.45, `translate: ${reach} 0`, SMOOTH], [end, 'translate: 0 0'],
  ]);
  const foldTurn = M.fold[0] + (M.fold[1] - M.fold[0]) * 0.3;
  const foldLand = M.fold[0] + (M.fold[1] - M.fold[0]) * 0.76;
  const [pullStart, pullEnd] = M.pull;
  return {
    ...Object.fromEntries(FEATHERS.map((angle, i) => [`f${i}`, feather(angle, i)])),
    nudge: tap('3.4px'),
    knob: tap('calc(var(--throw) * var(--way) * 0.2)'),
    // The switch and the button take presses while the night is the scene, and leave the tab order once it is gone.
    live: [
      [M.pull[0], 'visibility: visible; pointer-events: auto'],
      [M.pull[0] + 0.01, 'visibility: visible; pointer-events: none'],
      [M.poster + 0.8, 'visibility: visible; pointer-events: none'],
      [M.poster + 0.81, 'visibility: hidden; pointer-events: none'],
    ],
    shades: move(M.shades, 'rotate: -31deg; translate: 0 -1px', 'rotate: 0deg; translate: 0 0'),
    // The film shrinks onto the screen while the cabin around it shrinks from the same
    // enlargement, so the two stay one picture all the way.
    film: [
      [pullStart, 'translate: 0 0; scale: 1; opacity: 1', SMOOTH],
      [pullEnd, 'translate: 0 calc(var(--screen-y) - var(--film-y)); scale: var(--fit); opacity: 1'],
      [M.poster, 'translate: 0 calc(var(--screen-y) - var(--film-y)); scale: var(--fit); opacity: 1'],
      [M.poster + 0.8, 'translate: 0 calc(var(--screen-y) - var(--film-y)); scale: var(--fit); opacity: 0'],
    ],
    crop: move([pullStart, pullStart + (pullEnd - pullStart) * 0.4], 'clip-path: inset(0 0 0 0 round 0px)', 'clip-path: inset(var(--film-top) var(--film-side) var(--film-bottom) var(--film-side) round var(--film-round))'),
    cabin: [
      [pullStart, 'translate: 0 calc(var(--film-y) - var(--seat-screen-y)); scale: calc(var(--zoom) / var(--fit))', SMOOTH],
      [pullEnd, 'translate: 0 calc(var(--screen-y) - var(--seat-screen-y)); scale: var(--zoom)'],
      [M.back[0], 'translate: 0 calc(var(--screen-y) - var(--seat-screen-y)); scale: var(--zoom)', SMOOTH],
      [M.back[1], 'translate: 0 0; scale: 1'],
    ],
    dim: [[M.dim[0], 'opacity: 0'], [M.dim[1], 'opacity: 1'], [M.back[0], 'opacity: 1'], [M.back[1], 'opacity: 0']],
    // Kept off until the film covers it, or its edge shows as a hairline round the film.
    poster: [[pullEnd, 'opacity: 0'], [pullEnd + 0.01, 'opacity: 1']],
    // The night takes no presses for the button behind it; a keyboard still reaches it.
    watch: [[M.poster, 'pointer-events: none'], [M.poster + 0.01, 'pointer-events: auto']],
    clip: between(M.play, M.back[0]),
    bar: between(M.play, M.back[0]),
    // Edge-on, each is also hidden: Safari still draws a sliver of a panel turned exactly 90 degrees.
    flap: [
      [M.fold[0], 'transform: perspective(1800px) rotateX(0deg); opacity: 1', 'ease-in'],
      [foldTurn, 'transform: perspective(1800px) rotateX(-90deg); opacity: 1'],
      [foldTurn + 0.01, 'transform: perspective(1800px) rotateX(-90deg); opacity: 0'],
    ],
    tray: [
      [foldTurn - 0.01, 'transform: perspective(2600px) rotateX(90deg); opacity: 0'],
      [foldTurn, 'transform: perspective(2600px) rotateX(90deg); opacity: 1', 'cubic-bezier(0.3, 0.1, 0.7, 0.9)'],
      [foldLand, 'transform: perspective(2600px) rotateX(0deg); opacity: 1', 'ease-out'],
      [foldLand + (M.fold[1] - foldLand) * 0.45, 'transform: perspective(2600px) rotateX(9deg); opacity: 1', 'ease-in'],
      [M.fold[1], 'transform: perspective(2600px) rotateX(0deg); opacity: 1'],
    ],
    tilt: [
      [M.look[0], 'translate: 0 0', SMOOTH],
      [M.look[1], 'translate: 0 calc(var(--look-y) - var(--hinge))'],
      [M.settle[0], 'translate: 0 calc(var(--look-y) - var(--hinge))', SMOOTH],
      [M.settle[1], 'translate: 0 calc(var(--tray-y) - var(--hinge))'],
    ],
    // The play button lands on the picture once the cabin is dark.
    disc: [[M.dim[1] - 0.4, 'scale: 0', 'ease-out'], [M.dim[1] + 0.3, 'scale: 1.18', 'ease-in-out'], [M.dim[1] + 0.8, 'scale: 1']],
    box: move(M.box, 'scale: 0', 'scale: 1'),
    corner: move(M.box, 'translate: 0 0', 'translate: 132px 112px'),
    boxed: between(M.box[0], M.undo),
    'pick-box': vanish(M.brush),
    'pick-brush': appear(M.brush),
    'auto-box': between(M.box[0], M.undo),
    'size-row': between(M.brush, M.auto),
    'auto-brush': appear(M.auto),
    size: move(M.size, 'width: 26%', 'width: 95%'),
    ring: move(M.size, 'scale: 0.316', 'scale: 1'),
    brush: between(M.size[0] - 0.6, M.auto),
    hand: route.map(([x, y], i): Stop => [M.paint[0] + ((M.paint[1] - M.paint[0]) * i) / (route.length - 1), `translate: ${x}px ${y}px`]),
    stroke: [
      [M.paint[0] - 0.01, 'stroke-dashoffset: 1; stroke-opacity: 0; stroke: var(--color-surface)'],
      [M.paint[0], 'stroke-dashoffset: 1; stroke-opacity: 1; stroke: var(--color-surface)'],
      [M.paint[1], 'stroke-dashoffset: 0; stroke-opacity: 1; stroke: var(--color-surface)'],
      [M.auto, 'stroke-dashoffset: 0; stroke-opacity: 1; stroke: var(--color-surface)'],
      [M.auto + 0.8, 'stroke-dashoffset: 0; stroke-opacity: 1; stroke: var(--color-citron)'],
    ],
  };
}

const share = (tick: number) => `${+((tick / M.end) * 100).toFixed(3)}%`;

/** Where the screen starts playing, as a share of the pin: the page's script plays the clip and moves focus there. */
export const FILM_SHARE = { from: M.play / M.end, to: M.back[0] / M.end };

function keyframes(name: string, stops: Stop[]): string {
  const body = stops.map(([tick, css, ease], i) => {
    const at = [i === 0 ? '0%' : '', share(tick), i === stops.length - 1 ? '100%' : ''].filter(Boolean).join(', ');
    return `${at} { ${css}${ease ? `; animation-timing-function: ${ease}` : ''} }`;
  });
  return `@keyframes rs-${name}{${body.join(' ')}}`;
}

/** The rules redactStory.css leaves out. It ships inline after that file, already compact. */
export function redactStoryCss(): string {
  const tracks = storyTracks();
  const names = Object.keys(tracks);
  const css = `
${names.map((name) => keyframes(name, tracks[name])).join('\n')}
@keyframes rs-cues { 0% { --rs-works: 0; --rs-ask: 0; --rs-keep: 0; } ${share(M.works)} { --rs-works: 1; } ${share(M.ask)} { --rs-ask: 1; } ${share(M.keep)} { --rs-keep: 1; } 100% { --rs-works: 1; --rs-ask: 1; --rs-keep: 1; } }
@supports (animation-timeline: view()) {
  @media (prefers-reduced-motion: no-preference) and (min-height: 540px) {
    .rs-track { height: calc(${M.end * TICK}svh + 100svh - var(--rs-nav)); }
    :is(.rs-stage, ${names.map((name) => `.rs-${name}`).join(', ')}) { animation-duration: auto; animation-timing-function: linear; animation-fill-mode: both; animation-timeline: --redact-story; animation-range: contain 0% contain 100%; }
    .rs-stage { animation-name: rs-cues; animation-timing-function: step-end; }
    ${names.map((name) => `.rs-${name} { animation-name: rs-${name}; }`).join(' ')}
  }
}`;
  return css.replace(/\n\s*/g, '');
}
