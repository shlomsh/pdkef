# Fill mode: the contract (SNG-15)

Fill mode brings the model SNG-14 proved into the production Sign editor. Since SNG-19 it is Sign's
default; `?next=0` opens the old editor until SNG-06 retires it. Every
writing spot is a real, focusable input in reading order. The platform's own next and previous do the
hopping: the arrows above the iOS keyboard, the return key's "next", and Tab on desktop. Everything
else is production's own: signature, shapes, colour, thickness, text formatting, date formats, undo,
drafts and export. The types are in `src/tools/sign/lib/fill/fillTypes.ts`. That file and this page are the
contract; change them first, then the pieces.

## The model

- **A slot while empty, an element once filled.**
  - An empty detected field is a slot: a single-line `<input>` that never enters the editor model.
  - The first letter typed creates the text element through production's placement (`placeTextOnField`),
    and every letter after it updates that element (`useSlotTyping`, PDK-208). Autosave, Download, Share
    and the hand-offs read the document's elements, so text that waited for the field to be left was in
    none of them.
  - Until the slot is left, its own input stays on screen in the element's place (`LiveSlot`,
    `documentFillItems`): replacing it mid-typing would drop the iPhone keyboard. Leaving only ends the
    typing, so it adds nothing, however often the browser reports it, and it is not an edit: an edit would
    drop a file already prepared for Share. An Undo that takes the element away empties the input too.
  - In a document with no text size yet, the first letter also makes the field's size the document's.
    Emptying the field takes that back, and so does an Undo while it is still being typed in.
  - One field is one undo step: the typing folds into the step that added the element
    (`foldIntoPlacement`, by the element's id as `group`), and emptying the field removes both.
  - What the typing decides goes through `chooseStyle`, as in a text box: the direction of typed letters
    and a font the script needed stay with the document. Digits never set a direction.
  - A slot left empty leaves nothing behind. The free slot closes whenever it is left (`FieldSlot`'s
    `onLeave`).
  - A filled field is the text element production already renders (`TextNode` inside
    `DraggableWrapper`), made focusable and writable in fill mode.
  - Nothing hands focus from one input to another mid-typing.
- **Reading order is DOM order.**
  - Each page's overlay has one fill layer holding its slots and its text elements, sorted into reading
    order: page, then row, then the start edge, right to left on an RTL page.
  - Other elements (shapes, signatures, marks) render before it, in creation order.
  - A whiteout covers the text it was drawn over, as in the file, and text typed later shows over it
    (PDK-208). `paintLayers` gives that whiteout a higher `--element-layer`, which is only its `z-index`;
    the DOM never moves. The slot being typed in is above them all, and the selected element above that.
    A signature picture that kept its paper covers text the same way. Its pixels decide
    (`solidPicture.ts`: a solid block in it, thicker than any pen), not "Remove white background", and
    `useSolidPictures` measures each picture once on the page, so nothing is stored.
    Shapes, lines, marks and other signatures stay under the text, unless they were drawn on top of
    something that covers it: they hide nothing, and above it they would take its clicks and drop its
    field from the iPhone's arrows. Two texts that overlap keep the DOM order.
  - Slots take the remembered font (`lastFont`, `lastFontSize`), not the selected element's, so empty
    fields never re-layout as focus moves. A commit uses the same values, so nothing jumps.
  - iOS's arrows, Tab and VoiceOver all follow the same order.
- **Focus decides what is edited.**
  - When a text element's input gets focus, by an arrow, a tap or Tab, it becomes active and editing
    (`SET_ACTIVE_ELEMENT_ID`, then `SET_EDITING_ELEMENT_ID`).
  - When focus leaves every fill input for nowhere, a tick box or anything outside the editor's controls, editing ends. Once another stop has focus,
    `TextNode` never takes it back: two fields trading it froze the page (PDK-122). A text element left empty is deleted.
  - The reducer's invariant (editing is null or equals active) holds throughout.
- **Native focus, not quiet chrome.** On a touch screen a focused text element shows production's own
  element options bar and resize handles, exactly as production does - parity with production is the
  goal. The only difference fill mode makes is that a tap on its textarea is native focus, with no
  MOBI-21 synchronous-focus dance, and production's own field navigation (the desktop Tab handler,
  `.field-nav`, `.quick-field-nav`) stays off.
- **The main toolbar stays visible while typing, on every pointer.** It no longer hides for a focused
  fill input.
- **A drag is not a tap** (PDK-208). Moving or resizing an element ends in a click or a `touchend` over
  the box it sits in, and must not toggle that box. A press that began on an element is followed until it
  is let go (`elementPress.ts`): a quick press may wobble and still be a tap, by 3 px with a mouse and by 8 px
  with a finger, the drag hook's own slop. Held for half a second, any movement is a nudge, and a mouse on
  a resize handle resizes from the first pixel. The farthest it got counts, so a drag that ends where it
  began is still a drag.
- **Taps** (`FillTapDecision`), in this order:
  1. On a fill input: native focus.
  2. On an existing element's own options bar (`[data-editor-actions]`, Delete, colour, font): its
     buttons always win, before the box-first rule below even runs - otherwise a detected box's own
     reach could swallow a tap meant for the bar of an element sitting near or over it. Resize handles
     (`[data-editor-resizer]`) deliberately stay out of this rule: a real resize is a drag, not a tap.
  3. Within reach of a detected tick box, with the mark tool armed or nothing armed: production's
     `handlePageClick` at the box's centre. On an existing element the box wins only when that
     element is a mark or the tap is inside the box itself (`boxClaims`): production's own rule
     (`useWorkspaceGestures.ts` `handlePageClick`, "a mark covers the very target that toggles it"),
     where a ✓ sits in its box or a selected mark's touch-sized resize handle sits over the next box.
     A signature beside a printed "☐ I agree" keeps its tap. With nothing armed and a typing session open or something selected, this also finishes that
     (`finishTyping`): otherwise the fill input the person was typing in keeps its focus while
     the reducer ends its editing state underneath it.
  4. On an existing editor element whose own fill input the tap landed on, even outside the
     element's rendered box (its hit overhang, `EditorElement.module.css`'s `inset: -4px`, common on
     short fields): focus that element's own input, not production's select path. This is what keeps a
     tap on one field's edge from selecting that field while another field's input still holds the
     keyboard - focus decides, not selection.
  5. On an existing editor element otherwise (not a fill input, its options bar, or a tap that landed
     on its own fill input): production's own path, except that a touch on an element not yet selected
     does not claim the gesture (SNG-04), so the page pans natively and a plain tap selects through the
     browser's synthesised mouse click.
  6. Within reach of the armed tool's target otherwise (nothing armed reaches no fill input): Text focuses it inside the touch handler
     (MOBI-24). Date goes to production's `handlePageClick` at the target's centre, so its snap lands
     where the droppable look promised. Reach is 22 px, the printed label just above a field counts,
     and between two rows the label's row wins.
  7. Away from every spot while text is being typed, whatever is armed: finish the typing only. With
     nothing armed, the same for something selected. A selection never holds up an armed tool: what was
     just placed is still selected, and a locked Date or Mark placed on every other tap (PDK-208).
  8. Text armed, nothing in reach: open a free slot there. With nothing armed (SIGN-45) a click makes
     no text: it falls through to step 9, which only selects or deselects.
  9. Everything else: production's `handlePageClick`.
  With nothing armed, a tap on a detected tick box toggles it through production's own mark path,
  even though no tool is armed.
- **What each tool reaches** (`fillReachTargets`): Text, every fill input; nothing armed ('none'), only
  the detected tick boxes (no fill input, so no text); Date, the empty detected slots; a mark, the detected tick boxes; any
  other tool, nothing. While a tool other than Text is armed, fill inputs don't take taps
  (`taps-go-to-tool`), so the tap reaches that tool; with nothing armed the empty slots don't take
  taps either (`taps-skip-slots`), while text already placed stays clickable. On a touch screen they do
  take taps while a field is being typed in (PDK-252): iOS works out its keyboard's Previous and Next
  arrows as a field takes focus and leaves out every field a tap would miss. A tap on one still only
  finishes the typing (`passedOverSlot`, `useFillTap.ts`). Keyboard Tab into a
  detected slot with nothing armed stays allowed (a keyboard user choosing to fill); that focused slot
  takes clicks (`.slot:not(:focus)`), so the caret moves instead of typing being dismissed. Text places
  once: committing a slot with Text armed disarms it (a double-click lock stays), and the Enter hop to
  the next field is keyboard focus, so it still works.
- **Hints.** A slot shows a faint frame at rest only while the armed tool can land in it: Text or Date
  (SNG-25, `slotFramesShown`). With nothing armed, or Marks, Sign, Shapes, Whiteout or Highlight, the
  slots stay in reading order with no frame (`.slots-quiet` on the pages container), so a first look at
  an opened file is the clean page. While any fill input has focus every frame shows again, so a typing
  session that disarmed Text, or a keyboard Tab, still sees its fields. Tick box hints show only with
  Marks armed. The target a tap would reach for the armed tool
  (`FillTool`) gets a distinct "droppable" look (never with nothing armed: no text target is droppable then) while the mouse hovers or a finger is down near it.
  With nothing in reach there is no preview.
- **Keys** (PDK-122: a form can be filled without a mouse).
  - Tab and Shift+Tab stop at every fill input and every detected tick box, in reading order. Between two
    pages the browser's own Tab also passes the page header's buttons.
  - A tick box's stop (`TickBox.tsx`, `data-tick-box`) sits between the fill items in the DOM
    (`withTickBoxes`), which never changes the order of the fields themselves. It takes no pointer. Space
    clicks it, and the overlay runs that click as the same toggle a tap makes, leaving nothing selected
    and any armed tool armed.
    It is not a fill input, so Enter and the phone's Next go past it.
  - A filled text's options bar comes before its input in the DOM. So its Shift+Tab is ours
    (`focusPreviousStop`), Alt+F10 goes into the bar, and the invisible bar of an unselected text or tick
    is `inert`. Other elements' bars keep their place in the tab order: nothing else reaches them yet.
  - A stop reached by a key is scrolled clear of the sticky toolbar (`revealStop`, fine pointers only).
  - After the last stop Tab goes to Download and the buttons beside it (Chrome passes any later page's header buttons first). They carry an explicit `tabIndex`
    0: Safari's plain Tab passes over a button without one (Option+Tab, or its "Press Tab to highlight each
    item on a webpage" setting, reaches the rest).
  - Focus that lands past the editor's own controls (`endsFillSession`), by a key or a click, ends the
    session, so the options bar never stays behind over the page below.
  - The tip line says so: "Tab moves to the next field. Space ticks a box.", at rest and with Text armed,
    when fields were found and the pointer is fine.
  - `enterkeyhint` is "next" on every fill input but the last, where it is "done".
  - Enter, from a fill input or a tick box, moves to the next fill input and lets the platform scroll it into view (Chrome on iOS has
    no ∧ ∨, so this is its only hop), or on the last one ends typing.
  - Esc ends typing (production's global handler already does this).
- **Off in fill mode:** production's own field navigation (the desktop Tab handler, `.field-nav`,
  `.quick-field-nav`).
- **On a phone (SNG-17):** editing a text element still gets production's compact one-row bar (the
  Aa disclosure that expands the full formatting row), just without the Previous/Next pair, since fill
  mode's own keyboard Next/Previous already moves between fields.
- **On an iPad (PDK-122):** the font list opens beside the text, as on a desktop, and stays between the tool card
  and the keyboard. `usePhoneScreen` (touch, and narrow or short) decides who gets the phone's font sheet; an iPad
  app squeezed into a narrow column does. The same split decides the options bar: a phone gets the Aa row, an
  iPad the desktop's whole bar in one row. Word, Google Docs, Pages and Acrobat all do this: the desktop's
  layout and small floating panels on an iPad, bottom sheets on a phone (App Store pictures, 2026-12-25).
- **Zoom stays native in this slice.** The page layout is fit-width with no horizontal overflow, so iOS
  only ever zooms in on a small input. The app-owned camera (a locked scale, layout zoom, framing, a
  canvas re-render) is SNG-16.

## Modules and who owns them

All new files are in `src/tools/sign/{components,hooks,lib}/fill/`. They are single-consumer, so they live with the tool
(`docs/module-boundaries.md`).

| File | Kind | Owns |
| --- | --- | --- |
| `fillTypes.ts` | types | the contract (lead) |
| `fillMode.ts` | pure | `isFillMode(search)`: false only for `?next=0` |
| `fillOrder.ts` | pure | `fillOrder(items, boxOf, directionOfPage)` over `inReadingOrder` (shared with `orderTypableFields`), `enterKeyHint(index, count)` |
| `fillSlots.ts` | pure | `detectedSlots(order, textElements, placementFor)`, `freeSlot(at, placement)`, `slotKey(field)` |
| `slotElement.ts` | pure | `elementForSlot(slot, text, defaults)`: the `TextElement` a filled slot becomes |
| `fillReach.ts` | pure | `reachTarget(point, targets, pxPerPercent, options?)` |
| `fillTap.ts` | pure | `fillTapDecision(input)`, `fillToolOf(selectedTool)` |
| `elementPress.ts` | pure | `movedPress(press, x, y)`: how far a press on an element got; `pressWasDrag(press, now, holdLimitMs)`: whether it was a drag |
| `tickBoxes.ts` | pure | `markIsInCheckbox`, and what a press on a tick box's keyboard stop does |
| `fillTextKeys.ts` | pure | `handleFillTextKey`: Enter, Shift+Tab and Alt+F10 in a filled text |
| `paintLayers.ts` | pure | `paintLayers(elements, pageHeightPoints)`: which element paints over which |
| `fillWorkspace.ts` | pure | `documentFillItems(input)`, `fillReachTargets(tool, items, checkboxes, boxOf)`, `fillItemsByPage`, `boxOf`, `fillItemIndex` |
| `FieldSlot.tsx` | component | the slot input: placement style, `enterkeyhint`, Enter, every letter to `onType` |
| `FillLayer.tsx` | component | one page's fill items in order: `FieldSlot`, or a caller-supplied render for text |
| `TickBox.tsx` | component | a detected tick box's keyboard stop: Space, Enter, its focus line |
| `FocusProxy.tsx` | component | the hidden input a free-slot tap focuses first |
| `useFillFocus.ts` | hook | focus-driven editing |
| `useSlotTyping.ts` | hook | the text being typed into a slot, kept in the document |
| `useFillTap.ts` | hook | the overlay's taps and hover, adapted to `fillTapDecision` and `reachTarget` |
| `fill.module.css` | styles | the slot frame, the droppable look |

Existing files change only at their seams:
- `PdfSignTool.tsx`: the flag, mounting the hooks, and turning off the Tab navigation.
- `WorkspacePage.tsx`: splits text into `FillLayer`.
- `TextNode.tsx` and `DraggableWrapper.tsx`: read `TextFillContext`.
- `useWorkspaceGestures.ts`: `handlePageClick` takes an optional corrected point.
- `PdfWorkspace.tsx` also: a click on a fill input never deselects, and `deactivateAll` blurs a focused
  slot as it already blurs a textarea.
- `SignToolbar.tsx`: Text is pressed only while it is armed (SIGN-45).

## Rules for every piece

- Decisions live in pure functions with unit tests and no DOM. Hooks and components adapt them to
  events and elements; they don't decide.
- Reuse production: `orderTypableFields`, `elementIsOnField`, `placeTextOnField`, `startEdge`'s RTL rule,
  the reducer's actions, `TextNode`, `DraggableWrapper`, `FormFieldHints`. Don't re-implement any of
  them.
- Since SNG-19, fill mode is what runs when `next` is absent. `?next=0` still gets the old editor's
  unchanged behaviour.
- The gesture golden rule, the fonts invariant and the MOBI-24 synchronous focus all hold.
- No em dashes.

## Seams between the pieces

These are the only places the pieces meet. Each is written down in code: `fillTypes.ts`,
`FillContext.tsx` and `fillDom.ts`.

- **`FillContext`** (`FillContext.tsx`). `PdfSignTool` provides it; the workspace, the gestures and the
  toolbar read it. It holds:
  - the flag and the pointer kind;
  - the aimed key;
  - the one free slot's point (`freeAt`);
  - a pending focus key;
  - the focus proxy's ref.

  Only with `?next=0` is it `FILL_OFF`, and every consumer behaves as the old editor does.
- **The text element's fill props** travel by context, not by renderer prop, so the editor core's
  renderer map learns nothing about fill mode.
  - `FillLayer` wraps each text element in `TextFillContext` (`FillContext.tsx`) with its
    `TextFillProps`. `TextNode` and `DraggableWrapper` read it with `useTextFill()`.
  - With it, the textarea is a fill input:
    - `tabIndex` 0, not read-only, not inert, pointer-events auto;
    - `data-fill-input` and `data-fill-key`;
    - `enterkeyhint`;
    - Enter (no Shift, not composing) calls `onEnter`.
  - Its focus no longer selects: `useFillFocus` does that.
  - `DraggableWrapper` renders its element options bar and `TextNode` its resize handles exactly as
    production does, whether or not `TextFillContext` is set - `.quick-field-nav` stays off in fill
    mode only because `fieldNav` is never supplied there (renderWorkspaceElement.tsx). The one thing
    `TextFillContext` on a coarse pointer (`useFill().coarse`) still changes is `DraggableWrapper`'s own
    `nativeFocus`: a tap on the textarea is left to native focus instead of MOBI-21's synchronous-focus
    dance, since fill mode's textarea is already focusable and writable.
- **The focus proxy.**
  - The workspace renders one hidden input for `proxyRef`:
    - fixed at the top left, one pixel, fully transparent, `tabIndex` -1, `aria-hidden`;
    - font size 16 px, so iOS never zooms for it.
  - A tap that opens a free slot:
    1. focuses the proxy inside the touch handler, which raises the keyboard (MOBI-24);
    2. opens the slot and sets the pending focus key.
  - The fill layer focuses that key's input once it renders, with the keyboard already up, and clears
    the key. This also closes MOBI-26's gap for fill mode.
- **The DOM adapter** (`fillDom.ts`):
  - `focusFillInput(key)` and `focusNextFillInput(fromKey)`: DOM order is reading order;
  - `boxKey(region)` for tick-box reach targets.
- **Gestures.** In fill mode the overlay's handlers go through `useFillTap`, which asks
  `fillTapDecision`. Touch decides on `touchend`. A `delegate` with a resolved point (e.g. a detected
  tick box's centre) runs right there at `touchend` and calls `preventDefault`, with no
  `stopPropagation`: the touch may have started on an existing editor element whose own `touchstart`
  handler (`DraggableWrapper`) already preventDefaulted to own a drag, which kills iOS's synthesized
  click, so waiting for it would mean the tap never runs - and the window still has to see this
  `touchend`, since the gesture controller (`src/lib/gestures/controller.ts`) finishes that same drag
  there. Production's own `handlePageClick` mirrors this: it skips its own `stopPropagation` on an
  event whose `type` is `'touchend'`, for the same reason, and `PdfWorkspace`'s blank-area deselect
  skips a `touchend` that is already `defaultPrevented`, so the mark it just placed stays selected.
  Only a box's or a Date field's centre is a resolved point; every other production tap is a plain
  `delegate`. Native and a plain `delegate` wait for the click iOS synthesizes afterward, and that
  click never decides again. The mouse
  reads "typing" and "selected" at `mousedown`, before the default blur, in the capture phase, because an
  element's own press stops there. The decisions:
  - `native`: leave the event alone;
  - `element`: the tap landed on an existing element's own options bar, not fill mode's tap at all -
    leave the event alone, so the bar's own button click fires. Distinct from `native`: `native`'s own
    handling of the click that follows a touch tap calls `stopPropagation`, which would swallow the
    bar's click before it ever reached the button;
  - `focus`: `focusFillInput(key)` synchronously;
  - `dismiss`: blur and deselect;
  - `freeSlot`: end any selection, then the proxy dance above. `openFreeSlot(at)` opens the slot and sets the pending focus
    key to its key, so the gesture only focuses the proxy and calls it;
  - `delegate`: production's `handlePageClick`, at the corrected point when one is given. A
    `finishTyping` delegate (nothing armed, a box toggle while typing) calls `dismiss()` first, so the
    fill input does not keep focus once the reducer ends its editing state.
- **The armed tool, as `FillTool`** (`fillToolOf`): no tool is `'none'` (SIGN-45: makes no text, reaching only
  the detected tick boxes, where a tap runs production's own mark toggle), Text is `'text'`, Date is `'date'`, the mark tool is `'mark'`,
  anything else is `'other'`.
- **The aim.** A mouse hovering with no button down (pointer events, so iOS's synthesized mouse events
  never count), or a finger down, sets the aimed key from `reachTarget`. It clears when the touch ends
  or is cancelled, and when the pointer leaves the page.
- **The toolbar.** `SignToolbar` shows Text as pressed only while it is armed; pressing it again disarms it. It stays
  visible while filling, on every pointer.
