/**
 * The made-up booklet the page tools open from their empty sheets, and the four views in it: one hill
 * seen through a day. `generate-practice-booklet.mjs` draws them; nothing else holds the words. A name and
 * a sky of its own on each page make it plain which page moved, turned or went, and no page carries a
 * number, which is for Add page numbers to do.
 */

/** A4 portrait, in points. */
export const PAGE_SIZE = [595, 842];
export const MARGIN = 52;

export const DOCUMENT_META = {
  title: 'A Day on Lantern Hill',
  author: 'Paper Lantern Bakery',
  subject: 'A made-up booklet for practising in PDkef',
};

/** The sky from top to horizon, the hills from far to near, and where the sun or moon stands (0 to 1). */
export const VIEWS = {
  morning: { sky: ['#a9cfe6', '#fbe3c4'], hills: ['#a8bfc4', '#7fa28f', '#4f7d63'], light: { x: 0.24, y: 0.5, r: 0.055, color: '#fff3d1' } },
  noon: { sky: ['#4f9fd6', '#cfe8f3'], hills: ['#86b3a6', '#5e9a6a', '#3d7a48'], light: { x: 0.56, y: 0.17, r: 0.05, color: '#fffbe6' } },
  evening: { sky: ['#5b5b8f', '#f4a261'], hills: ['#8a6f8e', '#5f5273', '#3a3a55'], light: { x: 0.76, y: 0.48, r: 0.07, color: '#ffe0a3' } },
  night: { sky: ['#10183a', '#3c4a78'], hills: ['#2f3c63', '#222d4f', '#161e39'], light: { x: 0.7, y: 0.2, r: 0.04, color: '#f3efda' }, stars: true },
};

export const PAGES = [
  {
    heading: DOCUMENT_META.title,
    view: 'evening',
    lines: ['Four views of the same hill, from the first bread of the morning', 'to the last lantern of the night.'],
  },
  {
    heading: 'Morning',
    view: 'morning',
    lines: ['The ovens are lit before the sun is up. By seven the path smells of', 'bread, and the first walkers stop for a bun on the way to the top.'],
  },
  {
    heading: 'Noon',
    view: 'noon',
    lines: ['The hill is at its greenest and the shade is under the pines.', 'Bring water, a hat and something to sit on.'],
  },
  {
    heading: 'Evening',
    view: 'evening',
    lines: ['The light goes gold, then violet. This is the hour for pictures,', 'and for the last warm loaf of the day.'],
  },
  {
    heading: 'Night',
    view: 'night',
    lines: ['Paper lanterns are hung along the path at dusk. Walk slowly,', 'look up, and count the stars you know.'],
  },
  {
    heading: 'Before you go',
    lines: [
      'Good shoes, for the last steep part of the path.',
      'A light jacket. The top is windy, even in summer.',
      'A bag for what you brought with you.',
      'A friend, if one is free.',
    ],
  },
];

export const FOOTER = 'A made-up booklet, for trying things on.';
