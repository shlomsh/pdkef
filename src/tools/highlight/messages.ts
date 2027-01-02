import type { NeedsUnlockKind, NeedsUnlockMessages } from '#shell/NeedsUnlock.tsx';
import type { DocumentationLocaleId } from '../../i18n/documentationLocales';
import { hebrewHighlightMessages } from './lib/hebrew/messages.ts';
import type { CapsuleLabels } from './components/capsule/capsuleItems.ts';

/** What a way to print is called, and what comes out of the printer. */
interface PrintChoice { name: string; detail: string }
export interface PrintMessages {
  beside: PrintChoice;
  end: PrintChoice;
  plain: PrintChoice;
  /** In place of the margin layout's detail while the paper has no comment. */
  noComments: string;
}

/**
 * Highlight's strings, one table per locale. The island renders the table it is given, over the English one
 * (state/highlightMessagesContext.tsx); a localized edition follows the languages page.
 */
export interface HighlightMessages {
  emptyMessage: string;
  invalidPdf: string;
  needsPassword: string;
  ownerRestricted: string;
  didntOpen: string;
  /** The protected-PDF state's strings, one set per kind. */
  needsUnlock: Record<NeedsUnlockKind, NeedsUnlockMessages>;
  /** The heading over a Download that made nothing. */
  downloadFailedTitle: string;
  loadErrorLead: string;
  loadErrorUnlock: string;
  loadErrorTail: string;
  zoom: string;
  fitWidth: string;
  scanOffer: Record<'sideways' | 'spread' | 'lean' | 'bent', { title: string; detail: string }> & { straighten: string; keepAsIs: string; failed: string; unavailable: string };
  /** The card over page 1 for a file that is heavy for this device. Dismiss and the failed line are the scan offer's. */
  heavyOffer: {
    compress: { title: string; detail: string; onePageDetail: string; button: string };
    split: { title: string; detail: string; button: string };
    unavailable: Record<'compress' | 'split', string>;
  };
  fitText: string;
  fitPage: string;
  actualSize: string;
  zoomIn: string;
  zoomOut: string;
  /** "{mode} · {percent}%" */
  /** The toolbar that opens on a highlight at rest (R2 to R4). */
  /** The tile row's label outside full screen. */
  toolbarLabel: string;
  markToolbar: string;
  /** The mark panel's color choice, as a radio group. */
  markColor: string;
  markHighlight: string;
  markUnderline: string;
  markPencil: string;
  markDelete: string;
  /** R27: opens the highlight's comment. */
  markComment: string;
  markColorInput: string;
  /** The button that opens the colors beyond the top three. */
  moreColors: string;
  markThickness: string;
  /** "{n} pt" */
  thicknessItem: string;
  markOpacity: string;
  /** READ-11: the Clean | Sketch choice and its two words. */
  markStroke: string;
  /** The one button that holds a mark's kind, stroke and strength. */
  markLook: string;
  /** The kind inside Look: Highlight | Underline, as a radio group. */
  markKind: string;
  /** The chip after Delete, with its Undo (guidelines §6). */
  markRemoved: string;
  /** The corner card that asks for stars at a pause (PDK-310). */
  feedbackCardTitle: string;
  strokeClean: string;
  strokeSketch: string;
  /** R8: shown once, after the first mark. */
  restHint: string;
  tapHint: string;
  /** R19: the marker button, which shows the armed marker and opens its colors. */
  marker: string;
  /** The hint beside the file name while the marker is armed on touch. */
  armedAction: string;
  /** READ-06: the ways Print offers. */
  print: PrintMessages;
  /** The heading on the first sheet of notes at the end of a print. */
  printNotesHeading: string;
  /** The phone's bottom note pane. `count` is "{index} of {count}", `page` is "Page {number}". */
  notes: { region: string; previous: string; next: string; close: string; count: string; page: string; deleted: string; undo: string; notSaved: string };
  downloadDone: string;
  downloadDoneLabel: string;
  downloadDoneClose: string;
  /** Share's announcements (read aloud, not shown). */
  shared: string;
  shareCanceled: string;
  shareError: string;
  shareReady: string;
  /** Under Share in the menu, while the file is being made. */
  sharePreparing: string;
  /** The arrow beside Download, whose menu shares and prints. */
  saveMenu: string;
  capsule: CapsuleLabels;
  /** The button that opens full screen: its tooltip, and the word on it. */
  fullscreen: { label: string; short: string };
}

export const englishHighlightMessages: HighlightMessages = {
  emptyMessage: 'Select or drop a PDF to highlight',
  invalidPdf: 'Choose a PDF file.',
  needsPassword: 'This PDF has a password. Unlock opens it.',
  ownerRestricted: 'This PDF is protected. Unlock takes the protection off.',
  didntOpen: "This PDF didn't open.",
  needsUnlock: {
    'needs-password': {
      title: 'This PDF has a password',
      body: 'Unlock opens it on your device, then you can highlight it.',
      unlockIt: 'Unlock it',
      handoffFailed: "Couldn't open Unlock with this file. Open Unlock and choose it there.",
    },
    'owner-restricted': {
      title: 'This PDF is protected',
      body: "It opens without a password, but Highlight PDF can't change it as it is. Unlock takes the protection off on your device, then you can highlight it.",
      unlockIt: 'Unlock it',
      handoffFailed: "Couldn't open Unlock with this file. Open Unlock and choose it there.",
    },
  },
  downloadFailedTitle: "That didn't work.",
  loadErrorLead: 'It may be damaged, or locked with a password. A locked PDF opens in',
  loadErrorUnlock: 'Unlock',
  loadErrorTail: 'first.',
  zoom: 'Zoom',
  fitWidth: 'Fit width',
  fitText: 'Fit text',
  fitPage: 'Fit page',
  actualSize: 'Actual size',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  toolbarLabel: 'Highlight tools',
  markToolbar: 'Change this highlight',
  markColor: 'Color',
  markHighlight: 'Highlight',
  markUnderline: 'Underline',
  markPencil: 'Pencil',
  markDelete: 'Delete',
  markComment: 'Comment',
  markColorInput: 'Custom color',
  moreColors: 'More colors',
  markThickness: 'Underline thickness',
  thicknessItem: '{n} pt',
  markOpacity: 'Opacity',
  markStroke: 'Stroke',
  markLook: 'Look',
  markKind: 'Kind',
  markRemoved: 'Highlight removed',
  feedbackCardTitle: "How's the highlighting going?",
  strokeClean: 'Clean',
  strokeSketch: 'Sketch',
  restHint: 'Click a highlight to change it',
  tapHint: 'Tap a highlight to change it',
  marker: 'Marker',
  armedAction: 'Swipe to highlight',
  print: {
    beside: { name: 'Notes in the margin', detail: 'Each comment prints beside its passage' },
    end: { name: 'Notes at the end', detail: 'Full-size pages, then a list of your comments' },
    plain: { name: 'Pages only', detail: 'Just your highlights' },
    noComments: 'Comment on a highlight, and it prints beside it',
  },
  printNotesHeading: 'Notes',
  notes: { region: 'Notes', previous: 'Previous note', next: 'Next note', close: 'Close notes', count: '{index} of {count}', page: 'Page {number}', deleted: 'Note deleted', undo: 'Undo', notSaved: 'Comment not saved' },
  downloadDone: 'Saved as {name}.',
  downloadDoneLabel: 'Your download',
  downloadDoneClose: 'Close',
  shared: 'Shared.',
  shareCanceled: 'Sharing canceled. Your highlighted PDF is still ready to share.',
  shareError: 'Could not open the share sheet. Try again.',
  shareReady: 'Your highlighted PDF is ready. Tap Share to send it.',
  sharePreparing: 'Getting your PDF ready...',
  saveMenu: 'Print and more',
  capsule: {
    toolbar: 'Full screen',
    exit: 'Exit full screen',
    undo: 'Undo',
    redo: 'Redo',
    print: 'Print with notes',
    download: 'Download',
    share: 'Share',
    more: 'More',
    page: 'Page {n} of {count}',
    jump: 'Go to page',
    go: 'Go',
  },
  fullscreen: { label: 'Read full screen', short: 'Full screen' },
  scanOffer: {
    sideways: { title: 'This scan is lying on its side.', detail: 'Scan can turn it upright before you start.' },
    spread: { title: 'Two pages on each sheet.', detail: 'Scan can split them into single pages before you start.' },
    lean: { title: 'This scan leans a little.', detail: 'Scan can square it up before you start.' },
    bent: { title: 'These pages curve toward the spine.', detail: 'Scan can flatten them before you start.' },
    straighten: 'Straighten',
    keepAsIs: 'Keep as is',
    failed: 'That did not open. Please try again.',
    unavailable: 'Scan is not saved on this device yet. Connect once and try again.',
  },
  heavyOffer: {
    compress: {
      title: 'This is a heavy scan for this device.',
      detail: 'A lighter copy will scroll more smoothly. Splitting it into smaller parts can help too.',
      onePageDetail: 'A lighter copy will scroll more smoothly.',
      button: 'Compress it',
    },
    split: { title: 'This is a heavy book for this device.', detail: 'Smaller parts will scroll more smoothly.', button: 'Split it' },
    unavailable: {
      compress: 'Compress is not saved on this device yet. Connect once and try again.',
      split: 'Split is not saved on this device yet. Connect once and try again.',
    },
  },
};

const highlightMessages: Partial<Record<DocumentationLocaleId, HighlightMessages>> = {
  en: englishHighlightMessages,
  he: hebrewHighlightMessages,
};

export function getHighlightMessages(locale: DocumentationLocaleId): HighlightMessages {
  return highlightMessages[locale] ?? englishHighlightMessages;
}
