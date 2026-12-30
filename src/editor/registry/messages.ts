/**
 * DEBT-04: the message shape the editor's registry (`NodeRenderContext.messages`
 * in `./types.ts`) and the Sign/Redact chrome (`tools/sign/components/FontPickerMenu.tsx`,
 * Sign's own toolbar and dialogs) render from. The English and Hebrew
 * values live beside it in `signMessages.ts`, so the editor core itself never
 * imports from `src/i18n/`.
 */

/**
 * LOC-09 stage 1: the Sign editor's always-visible toolbar row and its status
 * line only (docs/sign-tool-product-decisions.md's LOC-02 pilot decision kept
 * the editor English; this is the first crack in that, scoped deliberately
 * narrow). Popovers, dialogs, element controls and screen-reader announcements
 * are NOT covered by this catalogue yet and stay English - `toolActive`,
 * `signToolActive`, `toolLocked` and `toolUnlocked` are defined here so a
 * later stage has them ready, but useToolbarArming.ts's `setAnnouncement()` calls
 * do not read them yet.
 *
 * `lang`/`dir` let the toolbar's own bidi-isolation wrapper (added in
 * 5a1af03 as a hardcoded `dir="ltr" lang="en"`, back when the whole editor
 * was English) follow the catalogue instead: 'ltr'/'en' here, 'rtl'/'he' in
 * the Hebrew edition, since a Hebrew toolbar should not force its own English
 * bidi isolation on itself.
 */
export interface SignMessages {
  toolbarLabel: string;
  textButton: string;
  dateButton: string;
  markButton: string;
  shapesButton: string;
  // SIGN-49: the More menu (Highlight, Comment, Shapes, Feedback) and its one-line descriptions.
  moreButton: string;
  moreTitle: string;
  highlightDescription: string;
  commentDescription: string;
  feedbackDescription: string;
  whiteoutButton: string;
  signButton: string;
  newSignatureButton: string;
  undoButton: string;
  undoTitle: string;
  redoButton: string;
  redoTitle: string;
  feedbackButton: string;
  feedbackTitle: string;
  shareButton: string;
  downloadButton: string;
  textAction: string;
  dateAction: string;
  markAction: string;
  signatureAction: string;
  whiteoutAction: string;
  ellipseAction: string;
  rectangleAction: string;
  highlightAction: string;
  highlightActionTouch: string;
  highlightLabel: string;
  /** Comments as their own element: the toolbar tool's name, the lowercase noun for history lines, and the tool's arm hints. */
  commentToolLabel: string;
  commentElementLabel: string;
  commentAction: string;
  commentActionTouch: string;
  highlightColorYellow: string;
  highlightColorOrange: string;
  highlightColorPink: string;
  highlightColorRed: string;
  highlightColorGreen: string;
  highlightColorBlue: string;
  /** READ-04: names for the default ink presets, so a swatch never announces a hex code. */
  colorBlack: string;
  colorRed: string;
  colorBlue: string;
  colorGreen: string;
  colorNavy: string;
  colorWhite: string;
  /** SIGN-44: the highlight toolbar's Comment button, the note field's placeholder, and a comment marker's numbered label ({number}). */
  highlightCommentLabel: string;
  highlightCommentPlaceholder: string;
  highlightCommentNumberLabel: string;
  /** SIGN-44 comments view: a card's Cancel button (Save reuses highlightCommentLabel), and the page header's count. */
  commentCancel: string;
  /** A comment card's group name, `{number}` the page; the anchored element's text, when it has one, follows in quotes. */
  commentOnPage: string;
  /** A card's More label and its Delete button. */
  commentDelete: string;
  commentEdit: string;
  /** READ-17: an open card's ⋯ button, and the primary button when a saved comment is being changed (a new one says highlightCommentLabel). */
  commentMore: string;
  commentSave: string;
  commentsCountOne: string;
  commentsCountOther: string;
  lineAction: string;
  /** Touch-only short forms of the eight actions above, shown on a coarse pointer in place of
   * them (EditorToolStatus.tsx's `ToolCopy.actionTouch`). "Tap" and "Tap and drag" rather than "Click" and "Click and drag",
   * and short enough for two lines beside the keep-on switch and the field arrows on a phone. */
  textActionTouch: string;
  dateActionTouch: string;
  markActionTouch: string;
  signatureActionTouch: string;
  whiteoutActionTouch: string;
  ellipseActionTouch: string;
  rectangleActionTouch: string;
  lineActionTouch: string;
  tipIdle: string;
  /** No leading space - EditorToolStatus's idle tip composes `${tipIdle} ${tipEditText}` itself. */
  tipEditText: string;
  /** The keyboard hint (PDK-122), added to the idle tip and Text's own sentence when a form's fields were found and there is a mouse. */
  tipNextField: string;
  tipTickBox: string;
  keepOn: string;
  keepOnShort: string;
  keepOnTitleOn: string;
  keepOnTitleOff: string;
  hintEsc: string;
  hintDoubleClick: string;
  armHint: string;
  /** The touch form of `armHint`, shown once per device (ArmHint.tsx, SIGN-31). */
  armHintTouch: string;
  /** EditorToolStatus's Next/Previous field control (MOBI-06) - aria-label and
   * title, an icon button with no visible text of its own. */
  nextFieldLabel: string;
  previousFieldLabel: string;
  /** MOBI-16: the "Aa" disclosure that opens (and folds back) the full
   * per-element formatting toolbar, shown in its place of Previous/Next/Aa
   * while typing a text box on a touch device (DraggableWrapper.tsx). Same
   * title in both directions - the button's own `aria-expanded` carries the
   * state, the same way FontPickerMenu's "Aa" trigger needs no dynamic label. */
  formattingOptionsTitle: string;
  /** FORM-11: the form-field detector's failure lines in the status slot. A
   * clean run says nothing; only a check that did not finish is worded. */
  fieldsCheckFailed: string;
  /** The check never loaded, which a stale cached shell can cause and a
   * person can clear - so this one says what to try, not where to report. */
  fieldsCheckUnavailable: string;
  /** The check never started: its inputs were not all there when it ran.
   * Nothing throws on that path, so this line is the only thing that exists. */
  fieldsCheckNotStarted: string;
  /** SIGN-49: the link a failed field check carries to the prefilled report. */
  fieldsCheckDetailsLink: string;
  /** Not yet wired into useToolbarArming.ts's setAnnouncement() calls - see this
   * catalogue's header comment. */
  toolActive: string;
  signToolActive: string;
  toolLocked: string;
  toolUnlocked: string;
  selectSignatureTitle: string;
  downloadTitle: string;
  shareTitleReady: string;
  shareTitleUnsaved: string;
  exportBlockedTitleOne: string;
  exportBlockedTitleOther: string;
  viewFullscreen: string;
  viewExitFullscreen: string;
  /** LOC-16 stage 2-5: the shapes menu's plain labels (SignToolbar.tsx) - not
   * to be confused with `ellipseAction` etc above, which describe the arm
   * hint ("Click and drag..."). Also reused by ElementToolbar.tsx's shape
   * switcher and by useWorkspaceGestures.ts/PdfWorkspace.tsx/PdfSignTool.tsx
   * wherever a history description or announcement needs a tool/element
   * type's display name (see `signElementTypeLabel` above) instead of its
   * raw id. */
  ellipseLabel: string;
  rectangleLabel: string;
  lineLabel: string;
  /** SignatureToolButton.tsx's saved-signatures popover. */
  savedSignatureAlt: string;
  deleteSignatureLabel: string;
  /** SignatureDialog.tsx, full string audit (LOC-16). */
  createSignatureTitle: string;
  closeDialogLabel: string;
  tabDraw: string;
  tabType: string;
  tabUpload: string;
  penColorTitle: string;
  thicknessLabel: string;
  clearDrawingLabel: string;
  typedNamePlaceholder: string;
  signaturePreviewPlaceholder: string;
  uploadDropHint: string;
  uploadFormatsHint: string;
  uploadSizeHint: string;
  /** Under the drop zone when the picked picture could not be opened. */
  uploadFailed: string;
  uploadedPreviewAlt: string;
  processingSignature: string;
  removeWhiteBackgroundLabel: string;
  changeImageLabel: string;
  dialogCancelLabel: string;
  saveSignatureLabel: string;
  /** Shared between EditorPageHeader.tsx and useElementActions.ts's clearPage
   * announcement/title. */
  pageLabel: string;
  clearPageLabel: string;
  clearPageTitle: string;
  /** SIGN-43: the page header's Rotate, its history entry and its announcement. */
  rotatePageLabel: string;
  rotatePageTitle: string;
  rotatedPageAnnouncementTemplate: string;
  /** PdfSignTool.tsx's "Delete signature?" ConfirmDialog. */
  deleteSignatureConfirmTitle: string;
  deleteSignatureConfirmBody: string;
  /** ElementToolbar.tsx, full string audit (LOC-16). */
  decreaseFontSizeTitle: string;
  increaseFontSizeTitle: string;
  boldLabel: string;
  boldUnavailableTemplate: string;
  italicLabel: string;
  italicUnavailableTemplate: string;
  rtlTextTitle: string;
  ltrTextTitle: string;
  directionRtlAria: string;
  directionLtrAria: string;
  /** The one align control's title/aria, by the box's current alignment. */
  alignLeftTitle: string;
  alignCenterTitle: string;
  alignRightTitle: string;
  oneBoxFewerTitle: string;
  boxesFixedTitle: string;
  boxesFollowingTitle: string;
  oneBoxMoreTitle: string;
  textColorTitle: string;
  /** ElementToolbar.tsx's date-format-cycling readout, shown once a text box
   * was placed by the 'date' tool. */
  dateFormatCycleTitleTemplate: string;
  checkMarkTitle: string;
  xMarkTitle: string;
  dotMarkTitle: string;
  checkboxColorTitle: string;
  lineThicknessTitle: string;
  lineThicknessItemTemplate: string;
  shapeColorTitle: string;
  signatureColorTitle: string;
  whiteoutColorGroupLabel: string;
  whiteoutAutoLabel: string;
  whiteoutAutoTitle: string;
  whiteoutPipetteLabel: string;
  /** Contains {color}. */
  whiteoutUseColorTemplate: string;
  whiteoutCustomColorLabel: string;
  blurStrengthTitle: string;
  blurStrengthLighter: string;
  blurStrengthStronger: string;
  duplicateElementTitle: string;
  deleteElementTitle: string;
  /** RED-03: RedactBoxToolbar.tsx's "repeat on every page" button. */
  repeatOnEveryPageTitle: string;
  repeatOnEveryPageLabel: string;
  /** RED-03: the linked set's menu, once a box is linked (repeatGroupSize
   * >= 2). `{n}` is the set's size. The title is the trigger's status; the
   * heading says where the box repeats, as "both" for a set of two (RED-65).
   * Every item is a command: what it does to the document. */
  repeatGroupTitleTemplate: string;
  repeatGroupHeadingTemplate: string;
  repeatGroupHeadingBoth: string;
  repeatGroupFill: string;
  /** RED-65: removes the set's copies on every other page. */
  repeatGroupKeepOnly: string;
  /** The copy stays but stops following the set's edits. */
  repeatGroupUnlink: string;
  /** RED-03: trash on a linked box asks which boxes to delete. */
  deleteThisPage: string;
  deleteAllPagesTemplate: string;
  /** RED-11: trash on a box from one Find action, unlinked, asks the same
   * way - "This box" instead of "This page" (there is no page scope without
   * a linked set), and "All {n} from this search" removes its find set. */
  deleteThisBox: string;
  deleteFindSetTemplate: string;
  /** FontPickerMenu.tsx. */
  searchFontsPlaceholder: string;
  fontsListAriaLabel: string;
  noFontsFound: string;
  fontTriggerTitleTemplate: string;
  fallbackFontNoteTemplate: string;
  doesntSupportText: string;
  /** ElementResizers.tsx. */
  dragToResizeTitle: string;
  dragToResizeFontSizeTitle: string;
  dragToSpanBoxesTitle: string;
  /** src/tools/sign/components/nodes/TextNode.tsx's two placeholders. */
  typeYourTextPlaceholder: string;
  doubleClickToEditPlaceholder: string;
  /** MOBI-21: the empty-box placeholder on a coarse pointer, where double-click does not exist. */
  tapToEditPlaceholder: string;
  /** src/tools/sign/components/ExportReadinessNotice.tsx. */
  exportReadinessBoldOne: string;
  exportReadinessBoldOther: string;
  exportReadinessSuffix: string;
  reviewFieldsLabel: string;
  /** src/tools/sign/components/FontSupportNotice.tsx. */
  textNeedsAttentionAria: string;
  textNeedsAttentionTitle: string;
  /** src/tools/sign/components/textMessages.ts's text-policy sentences. */
  unrepresentableSavingTemplate: string;
  unrepresentableTypingTemplate: string;
  wherePageOneTemplate: string;
  wherePagesManyTemplate: string;
  pageListAndWord: string;
  fallbackFontNotice: string;
  noFontForCharactersTemplate: string;
  noSingleFontTemplate: string;
  noSingleFontMoreClause: string;
  pieceInFontTemplate: string;
  /** PdfSignTool.tsx's setAnnouncement() calls and history descriptions. */
  fontNotReadyTemplate: string;
  defaultFontUnavailable: string;
  exportGenericFailure: string;
  /** The file itself stops the export, so a second try ends the same way. */
  exportFileFailure: string;
  editsChangedWhilePreparing: string;
  undidActionTemplate: string;
  redidActionTemplate: string;
  invalidPdfFile: string;
  placedSignatureOnPage: string;
  signaturePlacedNotSaved: string;
  removedElement: string;
  finishedEditingHint: string;
  copiedElement: string;
  pastedElement: string;
  writingSignaturesIntoPdf: string;
  signingStoppedLabel: string;
  /** ENC-07: the protected-file state (src/shell/NeedsUnlock.tsx) in place of the editor. */
  protectedNeedsPasswordTitle: string;
  protectedNeedsPasswordBody: string;
  protectedOwnerOnlyTitle: string;
  protectedOwnerOnlyBody: string;
  protectedUnlockIt: string;
  protectedHandoffFailed: string;
  signedPdfReadyToShare: string;
  pdfSignedDownloadStarted: string;
  /** The next-tool verbs under the finish pair, and the line when carrying the file on fails. */
  compressItHandoff: string;
  redactItHandoff: string;
  handoffFailed: string;
  downloadStarted: string;
  pdfSignedSuccessfully: string;
  sharingCanceledStillReady: string;
  shareOpenFailed: string;
  signatureDeleted: string;
  signatureDeletedNotSaved: string;
  addedSignatureDescription: string;
  deletedElementDescriptionTemplate: string;
  duplicatedElementDescriptionTemplate: string;
  /** UNDO-04: labels for the move/resize/text/style update entries `updateElement`
   * (useElementActions.ts) logs at its one choke point, via `signUpdateDescription`
   * in src/editor/registry/signMessages.ts. */
  movedElementDescriptionTemplate: string;
  resizedElementDescriptionTemplate: string;
  editedTextDescription: string;
  styledElementDescriptionTemplate: string;
  /** PdfWorkspace.tsx's own strings. */
  savingDocumentLayers: string;
  pdfDidntOpenTitle: string;
  pdfDidntOpenBody: string;
  reviewingFirstIssueAnnouncement: string;
  clearedPageAnnouncementTemplate: string;
  clearedPageDescriptionOne: string;
  clearedPageDescriptionOther: string;
  /** SIGN-43: the history label of a page turn; {number} is the 1-based page. */
  rotatePageDescription: string;
  /** src/tools/sign/hooks/useWorkspaceGestures.ts's announcements and history descriptions -
   * `addedShapeDescriptionTemplate`/`addedShapeAnnouncementTemplate` fix the
   * raw-tool-id interpolation bug this ticket calls out, via
   * `signElementTypeLabel` above. */
  removedMarkFromBoxAnnouncement: string;
  removedMarkFromBoxDescription: string;
  addedTextBoxDescription: string;
  addedTextBoxCombAnnouncementTemplate: string;
  addedTextBoxAnnouncement: string;
  /** useFieldNavigation.ts's Next/Previous move, when it lands on a field that
   * already has a box rather than creating one - see addedTextBoxAnnouncement
   * for the sibling case where the move creates a fresh box instead. */
  movedToNextFieldAnnouncement: string;
  movedToPreviousFieldAnnouncement: string;
  addedDateBoxDescription: string;
  addedDateBoxAnnouncement: string;
  addedMarkDescription: string;
  addedMarkInBoxAnnouncement: string;
  addedMarkAnnouncement: string;
  addedWhiteoutDescription: string;
  addedWhiteoutAnnouncement: string;
  addedShapeDescriptionTemplate: string;
  addedShapeAnnouncementTemplate: string;
  /** src/editor/workspace/loadPdf.ts is shared with Redact, so it takes its
   * own small locally-typed message param rather than this whole catalogue -
   * these four keys are only where Sign sources that param's overrides from. */
  pdfLoadFailedGeneric: string;
  /** MEM-44: the PDF engine could not be fetched and there is no connection. */
  pdfOfflineNotReady: string;
  pdfRestoredTemplate: string;
  pdfLoadedTemplate: string;
  /** A PDF only pdf.js can read: said once at open, before it is rebuilt as pictures. */
  picturesOnlyTitle: string;
  picturesOnlyBody: string;
  picturesOnlyContinue: string;
  picturesOnlyChoose: string;
  lang: string;
  dir: 'ltr' | 'rtl';
}
