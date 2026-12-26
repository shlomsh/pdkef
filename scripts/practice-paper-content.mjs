/**
 * Every word on the practice paper: the made-up study notes Highlight's empty sheet opens (PDK-271).
 * `generate-practice-paper.mjs` draws it; nothing else holds its text.
 *
 * It is set the way papers people mark up are: a full-width abstract over two columns, so a highlight
 * has a column to stop at, and sentences worth a mark or a question beside them.
 *
 * Lines are broken here, not by the generator, so what a line holds is plain to see;
 * `generate-practice-paper.test.mjs` holds each one to its column.
 */

/** A4 portrait, in points. */
export const PAGE_SIZE = [595, 842];
export const MARGIN = 52;
export const COLUMN_WIDTH = 232;

export const DOCUMENT_META = {
  title: 'Reading Slowly: A Sample Paper',
  author: 'A. Reader',
  subject: 'A made-up paper for practising in PDkef',
};

export const TITLE = DOCUMENT_META.title;
export const BYLINE = `${DOCUMENT_META.author} · Sample Course Notes`;

export const ABSTRACT = {
  heading: 'Abstract',
  lines: [
    'Active reading turns a page into a conversation. This paper describes a simple habit: mark the',
    'sentence that carries the main claim, write a short question beside it in the margin, and come back to',
    'both after a first pass through the whole text. The habit costs little, and it makes a second reading',
    'faster because the important parts are already waiting. We describe how to choose what to mark and',
    'how to keep notes short enough to be useful.',
  ],
};

export const SECTIONS = [
  {
    heading: '1 Introduction',
    paragraphs: [
      [
        'Most readers underline too much. When every',
        'line is marked, nothing stands out, and the page',
        'looks the same as before. A better rule is to mark',
        'one claim per paragraph and leave the rest alone.',
        'After the first pass, look only at the marks and',
        'ask whether they tell the story of the text. If they',
        'do, the reading was careful. If they do not, a',
        'second pass will show what was missed.',
      ],
      [
        'A margin question is more useful than a margin',
        'summary. A summary repeats what the text',
        'already says, while a question points at what you',
        'still need to find out. Short questions such as why',
        'this, or compared with what, are enough. They',
        'give the second reading a purpose and keep',
        'attention on the argument rather than on the',
        'words.',
      ],
    ],
  },
  {
    heading: '2 Method',
    paragraphs: [
      [
        'To try the habit, pick a short text and read it once',
        'without marking anything. On the second pass,',
        'mark a single sentence in each paragraph and',
        'give it a color: one for claims, one for evidence,',
        'one for terms you want to look up later. Keep the',
        'set of colors small so it stays easy to remember.',
      ],
      [
        'Write a note only where a question comes to',
        'mind. Notes that explain obvious points slow the',
        'reading down. When you finish, read the marked',
        'lines in order and the notes beside them. This',
        'short list is often the best summary of the text,',
        'and it is written in your own order of interest.',
      ],
    ],
  },
];

export const FOOTER = {
  disclaimer: 'A made-up paper, for trying things on.',
  source: 'PDkef practice paper',
};
