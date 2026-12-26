/**
 * The bundled practice documents, keyed by the tool each one opens in (PDK-189). The home page's
 * first screen offers the letter, with private details to cover; its closing card offers the form,
 * with fields to fill. `scripts/generate-practice-{letter,form}.mjs` draw both, and their pictures.
 */
export interface PracticeDocument {
  /** The name it is handed off under, and so the one every screen shows. */
  fileName: string;
  href: string;
  /** Its page as a picture, so the tile shows the document before anything has opened it. */
  preview: string;
}

export const PRACTICE_DOCUMENTS = {
  redact: {
    fileName: 'PDkef practice letter.pdf',
    href: '/images/redaction-guide/practice-letter.pdf',
    preview: '/images/redaction-guide/practice-letter-preview.svg',
  },
  sign: {
    fileName: 'PDkef practice form.pdf',
    href: '/images/redaction-guide/sample.pdf',
    preview: '/images/redaction-guide/sample-preview.svg',
  },
} satisfies Record<string, PracticeDocument>;

/** The paper Highlight's empty sheet offers. The home page does not, so it has no picture. */
export const PRACTICE_PAPER = {
  fileName: 'PDkef practice paper.pdf',
  href: '/images/paper-reader-guide/practice-paper.pdf',
} satisfies Omit<PracticeDocument, 'preview'>;

export type PracticeTool = keyof typeof PRACTICE_DOCUMENTS;
