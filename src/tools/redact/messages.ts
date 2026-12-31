/**
 * Redact's strings. English is the baseline; `getRedactMessages` picks a locale's table and
 * PdfRedactTool provides it to the island through state/redactMessagesContext.tsx.
 * `{name}`-style tokens are filled with formatMessage; a sentence that holds a link is split
 * around it and the component supplies the link.
 */
import type { LeaveReason } from './components/WhyLeave.tsx';
import type { DocumentationLocaleId } from '../../i18n/documentationLocales';
import type { NeedsUnlockKind, NeedsUnlockMessages } from '#shell/NeedsUnlock.tsx';
import type { DeletedMessages, LinkedMessages } from './lib/deletionMessages';
import { hebrewRedactMessages } from './lib/hebrew/messages.ts';
import { indonesianRedactMessages } from './lib/indonesian/messages.ts';
import { englishSavingMessages, type SavingMessages } from './lib/saving/messages.ts';

export interface RedactToolCopy {
  /** The status line while the tool is armed. */
  action: string;
  /** The same, on a touch screen. */
  actionTouch: string;
  /** The toolbar button. */
  button: string;
}

export interface RedactMessages {
  /* Toolbar. */
  toolCopy: Record<'delete' | 'blackout' | 'whiteout' | 'blur', RedactToolCopy>;
  brushCopy: Record<'blur' | 'whiteout', RedactToolCopy>;
  toolActive: string;
  toolStaysOn: string;
  toolBackToOne: string;
  undo: string;
  toolbarLabel: string;
  /** The empty state's line, before a file is chosen. */
  emptyMessage: string;
  /** Taking the open file out of this browser. */
  clearFile: {
    button: string;
    title: string;
    question: string;
    /** `{name}` is the file. */
    body: string;
    confirm: string;
    failed: string;
  };
  /** The card after everything was undone, or the file was cleared. */
  didYouKnow: {
    label: string;
    /** `succeeded`: they got a file out of PDkef before, so they may have shared it or put it on Drive themselves. */
    undone: Record<'never' | 'succeeded', { title: string; body: string }>;
    allClear: string;
    clearedTitle: string;
    clearedBody: Record<'never' | 'succeeded', string>;
    learnMore: string;
    close: string;
    /** Asked of someone who never got a file: ready answers, one tap, then `more` asks about that answer. */
    why: { question: string; early: string; reasons: Record<LeaveReason, string>; thanks: string; more: Record<LeaveReason, string> };
  };
  /** The page header's clear button. */
  clearPageTitle: string;
  /** The Download button's brief confirmation after a download. */
  downloadSaved: string;
  find: string;
  findTitle: string;
  peek: string;
  peekTitle: string;
  /** Not the shared editor's "repeat on all pages": this one means the same SPOT, the places note means the same TEXT. */
  sameSpotLabel: string;
  sameSpotTitle: string;
  /* The note under a fresh box: where else the covered words appear (lib/placesNote.ts). */
  places: PlacesMessages;
  /* Delete tool's hover titles. */
  deleteImage: string;
  deleteText: string;
  deleteMark: string;
  deleteTextFallback: string;
  /* Brush controls. */
  shapeBlur: string;
  shapeWhiteout: string;
  shapeGroup: string;
  modeBox: string;
  modeBrush: string;
  size: string;
  brushSize: string;
  whiteoutColour: string;
  colourWhite: string;
  colourPaperGrey: string;
  colourLightBlue: string;
  currentColour: string;
  moreColours: string;
  pickColour: string;
  /* Find bar. */
  findAndCover: string;
  clear: string;
  kindsOfDetail: string;
  kinds: string;
  previousMatch: string;
  nextMatch: string;
  coverWith: string;
  coverThis: string;
  coverAll: string;
  coverAllCount: string;
  closeFind: string;
  findReading: string;
  findFailed: string;
  findNoMatches: string;
  findNoneSpotted: string;
  findNoText: string;
  findNoMatchesOnePageNoText: string;
  findNoMatchesPagesNoText: string;
  /** PDK-201: after the count, once every match is covered. */
  findThenOnePageNoText: string;
  findThenPagesNoText: string;
  findPosition: string;
  findOnPages: string;
  findCovered: string;
  findReadingAfter: string;
  findThenCovering: string;
  presetLabels: Record<'email' | 'phone' | 'idNumber', string>;
  restoredNote: string;
  doneStripLabel: string;
  savingLabel: string;
  doneStripClose: string;
  /* Island: commands, announcements, errors. */
  /** The word that fills `{type}` in the box sentences, by element type: `boxTypeName`. */
  boxTypes: Record<string, string>;
  addedBox: string;
  movedBox: string;
  resizedBox: string;
  changedBoxColor: string;
  coveredOne: string;
  coveredMany: string;
  addedBoxAnnounce: string;
  strokeBlur: string;
  strokeWhiteout: string;
  paintedStroke: string;
  paintedStrokeAnnounce: string;
  removedBox: string;
  removedFromOnePage: string;
  removedFromPages: string;
  removedFromSearch: string;
  keepRepeated: string;
  clearEverything: string;
  undone: string;
  redone: string;
  drawFirst: string;
  downloadStarted: string;
  shared: string;
  shareCanceled: string;
  shareError: string;
  exportSuperseded: string;
  readyHandoff: string;
  readyShare: string;
  /** Announced as an export starts: boxes to burn in, or only deletions. */
  exportSaving: string;
  exportDeleting: string;
  savedStarted: string;
  downloadDeclined: string;
  pdfProtected: string;
  /** The protected-PDF state's strings, one set per kind. */
  needsUnlock: Record<NeedsUnlockKind, NeedsUnlockMessages>;
  downloadStopped: string;
  downloadStoppedDetail: string;
  exportUpdated: string;
  exportFailed: string;
  /** A PDF pdf-lib cannot parse: offered once, saved as pictures only if the person agrees. */
  picturesTitle: string;
  picturesBody: string;
  picturesConfirm: string;
  picturesCancel: string;
  /** A PDF pdf-lib cannot parse, found when it opens: said once, before any work. */
  picturesOnlyTitle: string;
  picturesOnlyBody: string;
  picturesOnlyContinue: string;
  picturesOnlyChoose: string;
  /** Where Details and Delete would show something, for such a file. */
  picturesOnlyUnavailable: string;
  didntOpen: string;
  loadErrorLead: string;
  loadErrorUnlock: string;
  loadErrorTail: string;
  /* Done and finish rows, saved-file check. */
  handoffFailed: string;
  handoffWaits: string;
  compressIt: string;
  signIt: string;
  /** RED-79: a picture result's hand-off to Image to PDF. */
  makeItPdf: string;
  emptyFinish: string;
  downloadTitle: string;
  shareTitleReady: string;
  shareTitlePrepare: string;
  /* Toolbar status and titles (the PDF wording the toolbar used to hold inline). */
  idleTip: string;
  toolbarDrawFirst: string;
  toolbarPrepareShare: string;
  /** RED-77: the lines a person sees while a picture is open. */
  picture: PictureMessages;
  checkLabel: string;
  /* The file session's announcements. */
  invalidPdf: string;
  invalidImage: string;
  pictureLoadedTemplate: string;
  needsPassword: string;
  ownerRestricted: string;
  /* Opening a PDF (editor/workspace/loadPdf.ts): too slow, too slow on a reopen, failed, restored, loaded. */
  pdfLoadFailed: string;
  pdfRestoredTemplate: string;
  pdfLoadedTemplate: string;
  /* The saved-file check (check/checkCopy.ts). */
  check: CheckMessages;
  /* The file's details: rows, summaries, survivors (details/describeDetails.ts, checkCopy.ts). */
  details: DetailsMessages;
  /* The finish area's status lines (finishState.ts). */
  saving: SavingMessages;
  finish: FinishMessages;
  /* PDK-179: a copy the check held back before it left the page. */
  hold: HoldMessages;
  /* PDK-186: the question before a save (saveAsk.ts). */
  ask: AskMessages;
  /* Deleted-object summaries and chips (deleteMarquee.ts, sameImage.ts, useDeleteTool.ts). */
  deleted: DeletedMessages;
  /* Box aria labels (boxKeys.ts). */
  boxLabels: Record<'blur' | 'blackout' | 'whiteout' | 'blurStroke' | 'whiteoutStroke' | 'fallback', string>;
  /* History descriptions for linked boxes (useLinkedBoxes.ts). */
  linked: LinkedMessages;
}

/** RED-77: the same lines as the PDF ones, worded for a picture. */
interface PictureMessages {
  idleTip: string;
  toolbarDrawFirst: string;
  toolbarPrepareShare: string;
  downloadTitle: string;
  shareTitleReady: string;
  shareTitlePrepare: string;
  drawFirst: string;
  emptyFinish: string;
  exportSaving: string;
  readyShare: string;
  shareCanceled: string;
  exportFailed: string;
}

export interface CheckMessages {
  failed: string;
  updated: string;
  /** "3 and 7": {head} is the comma-joined rest. */
  listAnd: string;
  place: Record<'field' | 'comment' | 'link' | 'bookmark' | 'title' | 'author' | 'subject' | 'keywords' | 'metadata' | 'attachment' | 'unused', string>;
  placeOnPage: Record<'field' | 'comment' | 'link', string>;
  fieldName: string;
  fieldNameOnPage: string;
  visibleInPicture: string;
  inText: string;
  removedBookmark: string;
  removedAttachment: string;
  removedField: string;
  removedComment: string;
  removedLink: string;
  removedTitle: string;
  removedAuthor: string;
  removedSubject: string;
  removedKeywords: string;
  removedMetadata: string;
  removedUnused: string;
  unsolidOne: string;
  unsolidMany: string;
  /** PDK-176: the saved file's shape (savedStructure.ts). */
  hiddenPage: string;
  notOnlyPictureOne: string;
  notOnlyPictureMany: string;
  /** PDK-178: a kept page whose resources list a part its content never draws. */
  undrawnPartsOne: string;
  undrawnPartsMany: string;
  /** PDK-180: the saved file's form holds a field no page shows, a font no field uses, or an XFA form. */
  unshownForm: string;
  unread: Record<'lead' | 'structure' | 'unused' | 'coveredOne' | 'coveredMany', string>; // PDK-251: what the check could not read
}

export interface DetailsMessages {
  title: string;
  /** Screen-reader prefixes before a deleted or altered detail. */
  deletedPrefix: string;
  alteredPrefix: string;
  review: string;
  edit: string;
  delete: string;
  undo: string;
  done: string;
  close: string;
  implied: string;
  thumbs: string;
  survived: string;
  changedAnnouncement: string;
  survivedAnnouncement: string;
  /** Row labels; `madeWith` is the row, `app` the plain survivor label. */
  labels: Record<'title' | 'author' | 'subject' | 'keywords' | 'madeWith' | 'created' | 'changed' | 'attached' | 'scripts' | 'hidden' | 'app', string>;
  attachedOnPage: string;
  scriptsText: string;
  hiddenXmpHistory: string;
  hiddenXmp: string;
  hiddenNotes: string;
  attachedFileOne: string;
  attachedFileMany: string;
  summaryScripts: string;
  summaryHidden: string;
  /** The word for an app in the changes line, and the verb for each kind of change. */
  appName: string;
  verbs: Record<'deleted' | 'altered', string>;
  pagePictures: string;
  appData: string;
}

export interface FinishMessages {
  saved: string;
  savedPicture: string;
  /** The covered words were also in the file's own details, which are gone from the copy (cleanDetails.ts). */
  cleanedTitle: string;
  cleanedDetails: string;
  attachedFile: string;
  /** Once the file is saved. The check of the copy reads text only, so the person looks too. */
  lookOver: string;
  /** Over the question that follows a download. */
  savedToDevice: string;
  cancelled: string;
  pageOne: string;
  pageMany: string;
  boxOne: string;
  boxMany: string;
  deletionOne: string;
  deletionMany: string;
  savesWith: string;
  and: string;
  /** PDK-179: the check held the copy back. */
  held: string;
}

/** What the note says of places that are covered, or deleted. */
interface PlacesDoneMessages {
  position: string;
  both: string;
  all: string;
  /** Gone through, with some left as they are. */
  some: string;
}

interface PlacesMessages {
  groupLabel: string;
  onPage: string;
  onPages: string;
  inOnePlace: string;
  inPlaces: string;
  /** When the words sit at the same spot on every page, which one repeated box can hide. */
  everyPage: string;
  showMe: string;
  /** The same thing in both, or all, of the other places. `{tool}` is the toolbar's own name for it. */
  both: string;
  all: string;
  /** Where the person is while going through the places. */
  position: string;
  /** Met again after it was left as it is. */
  positionSkipped: string;
  /** Where deleting takes out more than the phrase: the longer line it is in. */
  positionInLine: string;
  skip: string;
  /** Lets go of every place still waiting; its tooltip under it. */
  skipAll: string;
  skipRestTitle: string;
  next: string;
  undo: string;
  covered: PlacesDoneMessages;
  deleted: PlacesDoneMessages;
  backToPage: string;
  /** On the Download button: how many places nobody has decided on (usePlacesLeft.ts). */
  left: string;
  leftOne: string;
  leftMany: string;
  close: string;
}

interface HoldMessages {
  lead: string;
  /** Shown when part of what was found is not something Fix it can cover or remove. */
  cannotFix: string;
  fix: string;
  fixNote: string;
  /** The way on without fixing, named for what the person asked for. */
  anyway: Record<'download' | 'share' | 'handoff', string>;
  termLine: string;
  more: string;
  /** A Delete repeat inside a longer line, which Fix it leaves for the person: one page, or several. */
  pointAtOne: string;
  pointAtMany: string;
}

/** PDK-186: words the person covered or deleted are still somewhere else, said once before the file is saved. */
interface AskMessages {
  stillInOne: string;
  stillInMany: string;
  /** In plain sight on a page. */
  onPage: string;
  /** In a page's text, where nobody sees it. */
  inText: string;
  /** Outside the pages. */
  place: CheckMessages['place'];
  /** `{place}` is one of the lines above. */
  placeOnPage: string;
  removeIt: string;
  removeThem: string;
  coverIt: string;
  coverThem: string;
  /** For words the person deleted. */
  deleteIt: string;
  deleteThem: string;
}

export const englishRedactMessages: RedactMessages = {
  toolCopy: {
    delete: { action: 'Click text or an image to delete it, or drag across several.', actionTouch: 'Tap outlined text or an image to delete it.', button: 'Delete' },
    blackout: { action: 'Click and drag to draw a blackout box.', actionTouch: 'Drag to draw a blackout box.', button: 'Blackout' },
    whiteout: { action: 'Click and drag to draw a whiteout box.', actionTouch: 'Drag to draw a whiteout box.', button: 'Whiteout' },
    blur: { action: 'Click and drag to draw a blur box.', actionTouch: 'Drag to draw a blur box.', button: 'Blur' },
  },
  brushCopy: {
    blur: { action: 'Click and drag to paint a blur.', actionTouch: 'Drag to paint a blur.', button: 'Blur' },
    whiteout: { action: 'Click and drag to paint whiteout.', actionTouch: 'Drag to paint whiteout.', button: 'Whiteout' },
  },
  toolActive: '{tool} tool active. {action}',
  toolStaysOn: '{tool} stays on after each one. Switch it off, or press Escape, when you are done.',
  toolBackToOne: '{tool} is back to one at a time.',
  undo: 'Undo',
  toolbarLabel: 'PDF redaction',
  emptyMessage: 'Select or drop a PDF or picture to redact',
  clearFile: {
    button: 'Clear', title: 'Clear this file from this browser', question: 'Clear this file?',
    body: '{name} and your work on it will be gone from this browser. Copies you downloaded are not touched.',
    confirm: 'Clear', failed: "That didn't work. Please try again.",
  },
  didYouKnow: {
    label: 'Did you know?',
    undone: {
      never: { title: 'Your file was never sent anywhere', body: 'Not to a server, not to us, not to anyone. Turn off your Wi-Fi and Redact still works.' },
      succeeded: { title: 'We never saw your file', body: 'It was never sent to our servers. Turn off your Wi-Fi and Redact still works. The code is open, so anyone can check.' },
    },
    allClear: 'All clear',
    clearedTitle: 'This file is gone from this browser',
    clearedBody: {
      never: 'And it was never sent anywhere: not to a server, not to us, not to anyone.',
      succeeded: 'We never saw it, and it was never sent to our servers. Copies you saved or shared are still yours.',
    },
    learnMore: 'Learn more', close: 'Close',
    why: {
      question: 'What did you need?', early: "We're early and learning.",
      reasons: { privacy: "Proof it's private", find: 'Easier to find things', easier: 'Easier to mark', result: 'A cleaner result', another_job: 'To edit, sign, merge', trying: 'Just trying it out', other: 'Something else' },
      thanks: 'Thank you, that helps.', more: { privacy: 'What would convince you?', find: 'What were you looking for?', easier: 'What was hard to mark?', result: 'How should it look?', another_job: 'What did you need to do?', trying: 'What would bring you back?', other: 'What was it?' },
    },
  },
  clearPageTitle: 'Clear every box on this page',
  downloadSaved: 'Saved',
  find: 'Find',
  findTitle: 'Find text to redact',
  peek: 'Peek',
  peekTitle: 'See the page as it was. Press again to go back, or hold',
  sameSpotLabel: 'Same spot on all pages',
  sameSpotTitle: 'Put this box in the same spot on all pages, kept in sync',
  places: {
    groupLabel: 'The same elsewhere in the file',
    onPage: 'Also on page {page}',
    onPages: 'Also on pages {pages}',
    inOnePlace: 'Also in 1 other place',
    inPlaces: 'Also in {count} other places',
    everyPage: 'On every page, in the same spot',
    showMe: 'Show me',
    both: '{tool} both',
    all: '{tool} all {count}',
    position: '{n} of {total}',
    positionSkipped: '{n} of {total}, skipped',
    positionInLine: '{n} of {total}, takes the whole line',
    skip: 'Skip',
    skipAll: 'Skip all',
    skipRestTitle: 'Leave the rest as it is',
    next: 'Next',
    undo: 'Undo',
    covered: { position: '{n} of {total}, covered', both: 'Both covered', all: 'All {total} covered', some: '{n} of {total} covered' },
    deleted: { position: '{n} of {total}, deleted', both: 'Both deleted', all: 'All {total} deleted', some: '{n} of {total} deleted' },
    backToPage: 'Back to page {page}',
    left: '{count} left',
    leftOne: '1 other place has the same words',
    leftMany: '{count} other places have the same words',
    close: 'Close',
  },
  deleteImage: 'Click to delete this image',
  deleteText: 'Click to delete: "{preview}"',
  deleteMark: 'Click to delete this mark',
  deleteTextFallback: 'Click to delete this text',
  shapeBlur: 'Blur shape',
  shapeWhiteout: 'Whiteout shape',
  shapeGroup: 'Shape',
  modeBox: 'Box',
  modeBrush: 'Brush',
  size: 'Size',
  brushSize: 'Brush size',
  whiteoutColour: 'Whiteout colour',
  colourWhite: 'White',
  colourPaperGrey: 'Paper grey',
  colourLightBlue: 'Light blue',
  currentColour: 'Current colour',
  moreColours: 'More colours',
  pickColour: 'Pick a colour from the page',
  findAndCover: 'Find and cover',
  clear: 'Clear',
  kindsOfDetail: 'Kinds of detail',
  kinds: 'Kinds',
  previousMatch: 'Previous match',
  nextMatch: 'Next match',
  coverWith: 'Cover with',
  coverThis: 'Cover this',
  coverAll: 'Cover all',
  coverAllCount: 'Cover all {count}',
  closeFind: 'Close find',
  findReading: 'Reading page {done} of {of}',
  findFailed: "Could not read this file's text",
  findNoMatches: 'No matches',
  findNoneSpotted: 'None I could spot. Look it over by eye.',
  findNoText: 'No text to search in this file. Look it over by eye.',
  findNoMatchesOnePageNoText: 'No matches. 1 page has no text to search, so look it over by eye.',
  findNoMatchesPagesNoText: 'No matches. {count} pages have no text to search, so look them over by eye.',
  findThenOnePageNoText: '. 1 page has no text to search, so look it over by eye.',
  findThenPagesNoText: '. {count} pages have no text to search, so look them over by eye.',
  findPosition: '{position} of {total}',
  findOnPages: ' on {pages} pages',
  findCovered: ', {covered} covered',
  findReadingAfter: '. {reading}',
  findThenCovering: '. {reading}, then covering all',
  presetLabels: { email: 'Email addresses', phone: 'Phone numbers', idNumber: 'ID and card numbers' },
  restoredNote: 'Your changes from last time are back. Undo still works.',
  doneStripLabel: 'Your download',
  savingLabel: 'Saving your file',
  doneStripClose: 'Close',
  boxTypes: { blur: 'blur', blackout: 'blackout', whiteout: 'whiteout', blurStroke: 'blurStroke', whiteoutStroke: 'whiteoutStroke', delete: 'delete' },
  addedBox: 'Added {type} box',
  movedBox: 'Moved {type} box',
  resizedBox: 'Resized {type} box',
  changedBoxColor: 'Changed {type} box color',
  coveredOne: 'Covered 1 match',
  coveredMany: 'Covered {count} matches',
  addedBoxAnnounce: 'Added {type} box.',
  strokeBlur: 'blur',
  strokeWhiteout: 'whiteout',
  paintedStroke: 'Painted a {kind} stroke',
  paintedStrokeAnnounce: 'Painted a {kind} stroke.',
  removedBox: 'Removed the {type} box',
  removedFromOnePage: 'Removed the box from 1 page',
  removedFromPages: 'Removed the box from {count} pages',
  removedFromSearch: 'Removed {count} boxes from this search',
  keepRepeated: 'Keep the repeated boxes',
  clearEverything: 'Clear everything on this page',
  undone: 'Undid: {description}',
  redone: 'Redid: {description}',
  drawFirst: 'Draw a box or delete something first.',
  downloadStarted: 'Download started.',
  shared: 'Shared.',
  shareCanceled: 'Sharing canceled. Your redacted PDF is still ready to share.',
  shareError: 'Could not open the share sheet. Try again.',
  exportSuperseded: 'You changed something, so that download stopped. Download again when ready.',
  readyHandoff: 'Ready to hand off.',
  readyShare: 'Your redacted PDF is ready to share.',
  exportSaving: 'Saving the redacted PDF…',
  exportDeleting: 'Deleting what you chose…',
  savedStarted: 'Saved. Download started.',
  downloadDeclined: 'Nothing was saved. Download again when ready.',
  pdfProtected: 'This PDF is protected.',
  needsUnlock: {
    'needs-password': {
      title: 'This PDF has a password',
      body: 'Unlock opens it on your device, then you can redact it.',
      unlockIt: 'Unlock it',
      handoffFailed: "Couldn't open Unlock with this file. Open Unlock and choose it there.",
    },
    'owner-restricted': {
      title: 'This PDF is protected',
      body: "It opens without a password, but Redact can't change it as it is. Unlock takes the protection off on your device, then you can redact it.",
      unlockIt: 'Unlock it',
      handoffFailed: "Couldn't open Unlock with this file. Open Unlock and choose it there.",
    },
  },
  downloadStopped: 'The download stopped.',
  downloadStoppedDetail: 'The download stopped. {detail}',
  exportUpdated: 'PDkef was updated while this page was open. Reload the page to continue. Your edits are kept.',
  exportFailed: 'Could not export the PDF. Your edits are still here. Try again.',
  picturesTitle: "This PDF can't be saved with its text",
  picturesBody: "We can save your redacted pages as pictures instead. What you covered is gone for good, but the text can't be selected or searched.",
  picturesConfirm: 'Save as pictures',
  picturesCancel: 'Cancel',
  picturesOnlyTitle: 'This PDF can only be saved as pictures',
  picturesOnlyBody: "You can still cover what you need. What you cover is gone for good, but the text in the saved file can't be selected or searched.",
  picturesOnlyContinue: 'Continue',
  picturesOnlyChoose: 'Choose another file',
  picturesOnlyUnavailable: 'Not available for this file.',
  didntOpen: "This PDF didn't open.",
  loadErrorLead: 'It may be damaged, or locked with a password. A locked PDF opens in',
  loadErrorUnlock: 'Unlock',
  loadErrorTail: 'first.',
  handoffFailed: 'Could not hand this off. Download it instead and open it there.',
  handoffWaits: 'Your file is ready. Press “{action}” again to go on.',
  compressIt: 'Compress it',
  signIt: 'Sign it',
  makeItPdf: 'Make it a PDF',
  emptyFinish: 'Draw a box or delete something, then download it here.',
  downloadTitle: 'Download the redacted PDF',
  shareTitleReady: 'Share the redacted PDF',
  shareTitlePrepare: 'Prepare the redacted PDF for sharing',
  idleTip: 'Tip: pick a tool. A box covers what is under it; Delete takes text or an image out of the file.',
  toolbarDrawFirst: 'Draw a box or delete something first',
  toolbarPrepareShare: 'Apply redactions and prepare the PDF for sharing',
  picture: {
    idleTip: 'Tip: pick a tool. A box covers what is under it.',
    toolbarDrawFirst: 'Draw a box first',
    toolbarPrepareShare: 'Apply the boxes and prepare the picture for sharing',
    downloadTitle: 'Download the redacted picture',
    shareTitleReady: 'Share the redacted picture',
    shareTitlePrepare: 'Prepare the redacted picture for sharing',
    drawFirst: 'Draw a box first.',
    emptyFinish: 'Draw a box, then download it here.',
    exportSaving: 'Saving the redacted picture…',
    readyShare: 'Your redacted picture is ready to share.',
    shareCanceled: 'Sharing canceled. Your redacted picture is still ready to share.',
    exportFailed: 'Could not save the picture. Your edits are still here. Try again.',
  },
  checkLabel: 'Check of the saved file',
  invalidPdf: 'Choose a PDF file.',
  invalidImage: 'This picture could not be opened. A PNG or JPG works.',
  pictureLoadedTemplate: 'Opened the picture "{name}".',
  needsPassword: 'This PDF has a password. Unlock opens it.',
  ownerRestricted: 'This PDF is protected. Unlock takes the protection off.',
  pdfLoadFailed: 'Failed to load PDF file.',
  pdfRestoredTemplate: 'Restored your last draft of "{name}".',
  pdfLoadedTemplate: 'Loaded PDF "{name}" with {pages} pages.',
  check: {
    failed: "I couldn't check this copy, so it went ahead unchecked. Look it over yourself before you share it.",
    updated: 'PDkef was updated while this page was open, so this copy went ahead unchecked. Reload the page to check it. Your edits are kept.',
    listAnd: '{head} and {last}',
    place: {
      field: 'In a form field.',
      comment: 'In a comment.',
      link: 'In a link.',
      bookmark: 'In a bookmark.',
      title: "In the document's title.",
      author: 'In the author field.',
      subject: "In the document's subject.",
      keywords: "In the document's keywords.",
      metadata: "In the document's details.",
      attachment: "In an attached file's name.",
      unused: 'In a part of the file no page shows.',
    },
    placeOnPage: {
      field: 'In a form field on page {page}.',
      comment: 'In a comment on page {page}.',
      link: 'In a link on page {page}.',
    },
    fieldName: "In a form field's name.",
    fieldNameOnPage: "In a form field's name on page {page}.",
    visibleInPicture: 'Page {page}: still visible in the picture.',
    inText: "Page {page}: in the page's text.",
    removedBookmark: 'Removed the bookmark "{text}".',
    removedAttachment: 'Removed the attachment "{text}".',
    removedField: 'Cleared the field.',
    removedComment: 'Removed the comment.',
    removedLink: 'Removed the link.',
    removedTitle: 'Removed the title.',
    removedAuthor: 'Removed the author.',
    removedSubject: 'Removed the subject.',
    removedKeywords: 'Removed the keywords.',
    removedMetadata: 'Removed the document details.',
    removedUnused: 'Removed the parts of the file no page shows.',
    unsolidOne: "A box on page {pages} didn't come out solid in the saved file. Don't share this copy.",
    unsolidMany: "Boxes on pages {pages} didn't come out solid in the saved file. Don't share this copy.",
    hiddenPage: "The saved file holds a page no viewer shows. Don't share this copy.",
    notOnlyPictureOne: "Page {pages} in the saved file holds more than its picture. Don't share this copy.",
    notOnlyPictureMany: "Pages {pages} in the saved file hold more than their pictures. Don't share this copy.",
    undrawnPartsOne: "Page {pages} in the saved file carries a picture or part it never shows. Don't share this copy.",
    undrawnPartsMany: "Pages {pages} in the saved file carry pictures or parts they never show. Don't share this copy.",
    unshownForm: "The form in the saved file holds a field or part that no page shows. Don't share this copy.",
    unread: {
      lead: "I couldn't check all of this copy.",
      structure: "I didn't get to look for anything hidden behind its pages.",
      unused: "I didn't get to read the parts of the file no page shows.",
      coveredOne: "I couldn't read the words under your boxes on page {pages}, so I didn't look for them in the rest of the file.",
      coveredMany: "I couldn't read the words under your boxes on pages {pages}, so I didn't look for them in the rest of the file.",
    },
  },
  details: {
    title: 'Details',
    deletedPrefix: 'Deleted: ',
    alteredPrefix: 'Altered: ',
    review: 'Review',
    edit: 'Edit',
    delete: 'Delete',
    undo: 'Undo',
    done: 'Done',
    close: 'Done',
    implied: 'Goes with the changes above',
    thumbs: "Page pictures from before your marks go on their own, so a mark can't be seen through them.",
    survived: "Still in the saved copy: {labels}. Don't share it yet.",
    changedAnnouncement: 'Checked the saved copy. Details: {summary}.',
    survivedAnnouncement: 'Still in the saved copy: {labels}.',
    labels: {
      title: 'Title',
      author: 'Author',
      subject: 'Subject',
      keywords: 'Keywords',
      madeWith: 'Made with',
      created: 'Created',
      changed: 'Changed',
      attached: 'Attached',
      scripts: 'Scripts',
      hidden: 'Hidden',
      app: 'App',
    },
    attachedOnPage: 'Attached on page {page}',
    scriptsText: 'Run when the file opens',
    hiddenXmpHistory: 'a second copy of these details with its save history',
    hiddenXmp: 'a second copy of these details',
    hiddenNotes: "the app's own notes",
    attachedFileOne: '1 attached file',
    attachedFileMany: '{count} attached files',
    summaryScripts: 'scripts',
    summaryHidden: 'hidden details',
    appName: 'app',
    verbs: { deleted: 'deleted', altered: 'altered' },
    pagePictures: 'Page pictures',
    appData: 'App data',
  },
  saving: englishSavingMessages,
  finish: {
    saved: 'Saved {name} · {pages}',
    savedPicture: 'Saved {name}',
    cleanedTitle: "I also removed the file's title. It had the same words in it.",
    cleanedDetails: 'I also removed the file details that had the same words in them.',
    attachedFile: "This file has an attached file. I didn't look inside it.",
    lookOver: "Look it over before you share. I can't read words inside pictures.",
    savedToDevice: 'Saved to your device',
    cancelled: 'You changed something, so that download stopped. Download again when ready.',
    pageOne: '1 page',
    pageMany: '{count} pages',
    boxOne: '1 box',
    boxMany: '{count} boxes',
    deletionOne: '1 deletion',
    deletionMany: '{count} deletions',
    savesWith: 'Saves with {parts}',
    and: '{head} and {last}',
    held: 'I held {name} back. Something you meant to hide is still in it.',
  },
  hold: {
    lead: 'I held this copy back. Something you meant to hide is still in it:',
    cannotFix: "I can't fix this part for you. Change your boxes and save again, or use the copy as it is.",
    fix: 'Fix it',
    fixNote: 'Fix it covers or removes each one, then checks the new copy.',
    anyway: { download: 'Download anyway', share: 'Share anyway', handoff: 'Use it anyway' },
    termLine: '“{term}” · {finding}',
    more: 'And {count} more.',
    pointAtOne: '“{term}” on page {pages} is part of a longer line, so Fix it leaves it. Delete or cover it there yourself.',
    pointAtMany: '“{term}” on pages {pages} is part of a longer line, so Fix it leaves it. Delete or cover it there yourself.',
  },
  ask: {
    stillInOne: 'Still in 1 other place',
    stillInMany: 'Still in {count} other places',
    onPage: 'Still on page {page}',
    inText: 'Still in the text of page {page}',
    place: {
      field: 'Still in a form field',
      comment: 'Still in a comment',
      link: 'Still in a link',
      bookmark: 'Still in a bookmark',
      title: "Still in the file's title",
      author: 'Still in the author field',
      subject: "Still in the file's subject",
      keywords: "Still in the file's keywords",
      metadata: "Still in the file's details",
      attachment: "Still in an attached file's name",
      unused: 'Still in a part no page shows',
    },
    placeOnPage: '{place}, page {page}',
    removeIt: 'Remove it',
    removeThem: 'Remove them',
    coverIt: 'Cover it too',
    coverThem: 'Cover them too',
    deleteIt: 'Delete it too',
    deleteThem: 'Delete them too',
  },
  deleted: {
    summary: 'Deleted {what}',
    and: '{head} and {last}',
    textAlone: 'text',
    textOne: '1 piece of text',
    textMany: '{count} pieces of text',
    imageAlone: 'an image',
    imageOne: '1 image',
    imageMany: '{count} images',
    markAlone: 'a mark',
    markOne: '1 mark',
    markMany: '{count} marks',
    sharedImageOne: 'Deleted an image, also on 1 other page',
    sharedImageMany: 'Deleted an image, also on {count} other pages',
    everyPageMessage: 'Deleted the image on every page',
    everyPageLabel: 'Every page',
  },
  boxLabels: {
    blur: 'Blur box',
    blackout: 'Blackout box',
    whiteout: 'Whiteout box',
    blurStroke: 'Blur stroke',
    whiteoutStroke: 'Whiteout stroke',
    fallback: 'Box',
  },
  linked: {
    duplicated: 'Duplicated {type} box',
    duplicatedRepeat: 'Duplicated the box on {count} pages',
    unlinked: 'Unlinked the box on this page',
    removedOtherOne: 'Removed the box from 1 other page',
    removedOtherMany: 'Removed the box from {count} other pages',
    clearedOne: 'Cleared 1 box on page {page}',
    clearedMany: 'Cleared {count} boxes on page {page}',
    addedMoreOne: 'Added the box to 1 more page',
    addedMoreMany: 'Added the box to {count} more pages',
  },
};

const redactMessages: Partial<Record<DocumentationLocaleId, RedactMessages>> = {
  en: englishRedactMessages,
  he: hebrewRedactMessages,
  id: indonesianRedactMessages,
};

/** An element type as the language says it, so a translated sentence never carries the English id. */
export const boxTypeName = (type: string, { boxTypes }: RedactMessages): string => boxTypes[type] ?? type;

export function getRedactMessages(locale: DocumentationLocaleId): RedactMessages {
  return redactMessages[locale] ?? englishRedactMessages;
}
