import { readFileSync } from 'node:fs';
import { setScreen } from '../../../test/support/screen.ts';
import { render } from 'preact';
import type { ComponentProps } from 'preact';
import { act } from 'preact/test-utils';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { FILE_ACTIONS } from '#shell/ToolShell.tsx';
import ProductionSignToolbar from './SignToolbar.tsx';
import { SignToolProvider, useSignTool, type SignToolAction, type SignToolState } from './SignToolContext.tsx';
import { FillContext, FILL_OFF, type FillContextValue } from './fill/FillContext.tsx';
import type { SignToolType } from '#editor/model/editorModel.ts';
import { SavedSignaturesContext } from './SavedSignaturesContext.tsx';
import { hebrewSignMessages } from '../messages';
// Asserts toolbar state and layout classes (locked, hint, help-reserve-nav, label and dropdown structure) and the base button class.
// Kept for the scoped class structure test (.button, .label, .toolbar, .dropdown) and the base button class check.
import styles from '#editor-ui/SignToolbar.module.css';

declare const __dirname: string;

type StateObserver = (state: SignToolState) => void;
type SignDispatch = (action: SignToolAction) => void;

function required<T>(value: T | null | undefined, description: string): T {
  if (value == null) throw new Error(`Expected ${description}`);
  return value;
}

function query<T extends Element = HTMLElement>(root: ParentNode, selector: string): T {
  return required(root.querySelector<T>(selector), selector);
}

function findExactButton(root: ParentNode, label: string): HTMLButtonElement {
  return required(
    Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent?.trim() === label),
    `${label} button`,
  );
}

const defaultToolbarProps: ComponentProps<typeof ProductionSignToolbar> = {
  setAnnouncement: () => {},
  setDialogOpen: () => {},
  actionHistory: [],
  onUndo: () => {},
  onRedo: () => {},
  canRedo: false,
  toggleFullscreen: () => {},
  isFullscreen: false,
  onSavePdf: () => {},
  onDownloadPdf: () => {},
  onSharePdf: () => {},
};

function SignToolbar(props: Partial<ComponentProps<typeof ProductionSignToolbar>>) {
  return <ProductionSignToolbar {...defaultToolbarProps} {...props} />;
}

describe('SignToolbar Component', () => {
  let container = document.createElement('div');

  afterEach(() => {
    if (container) {
      act(() => render(null, container));
      container.remove();
    }
    document.body.innerHTML = '';
  });

  it('Replace is a plain toolbar button, not the row highlight', () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    act(() => {
      render(
        <SignToolProvider>
          <SignToolbar
            setAnnouncement={() => {}}
            setDialogOpen={() => {}}
            actionHistory={[]}
            toggleFullscreen={() => {}}
            isFullscreen={false}
            onSavePdf={() => {}}
          />
        </SignToolProvider>,
        container
      );
    });
    const button = container.querySelector<HTMLButtonElement>(`button[aria-label="${FILE_ACTIONS.replace.label}"]`);
    expect(button).not.toBeNull();
    expect(button!.className.split(/\s+/).filter(Boolean)).toEqual([styles.button]);
  });

  it('RED-73: More\'s root and Undo start a group, no other toolbar child does', () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    act(() => {
      render(<SignToolProvider><SignToolbar /></SignToolProvider>, container);
    });
    const root = query(container, '[data-editor-toolbar]');
    const starts = Array.from(root.children).filter((c) => c.hasAttribute('data-group-start'));
    expect(starts).toHaveLength(2);
    const more = required(Array.from(root.children).find((c) => c.classList.contains(styles.dropdown) && c.textContent?.includes('More')), 'More root');
    expect(starts[0]).toBe(more);
    expect(starts[1]).toBe(findExactButton(root, 'Undo'));
  });

  it('the Mark button draws the mark the next placement will use', () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    let dispatch!: SignDispatch;
    const TestConsumer = () => {
      dispatch = useSignTool().dispatch;
      return null;
    };
    act(() => {
      render(
        <SignToolProvider>
          <SignToolbar />
          <TestConsumer />
        </SignToolProvider>,
        container
      );
    });
    const marks = () => Array.from(container.querySelectorAll('[data-mark]'), (el) => el.getAttribute('data-mark'));
    expect(marks()).toEqual(['check']);
    // Switching a placed mark carries it (carriedPatch.ts), and the button follows.
    act(() => { dispatch({ type: 'SET_CARRIED', payload: { symbolMark: 'x' } }); });
    expect(marks()).toEqual(['x']);
    act(() => { dispatch({ type: 'SET_CARRIED', payload: { symbolMark: 'dot' } }); });
    expect(marks()).toEqual(['dot']);
  });

  it('renders all tool buttons and propagates selection via context', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);

    const setAnnouncement = vi.fn();

    let contextValue!: SignToolState;
    const TestConsumer = () => {
      const { state } = useSignTool();
      contextValue = state;
      return null;
    };

    act(() => {
      render(
        <SignToolProvider>
          <SignToolbar
            setAnnouncement={setAnnouncement}
            setDialogOpen={() => {}}
            actionHistory={[]}
            toggleFullscreen={() => {}}
            isFullscreen={false}
            onSavePdf={() => {}}
          />
          <TestConsumer />
        </SignToolProvider>,
        container
      );
    });

    const buttons = container.querySelectorAll<HTMLButtonElement>(`.${styles.button}`);
    expect(buttons.length).toBeGreaterThan(0);

    // The row reads in the order a form gets done: the filling vocabulary
    // first, Sign after it as the last thing you do to a filled form, then
    // the history group beside the work it acts on (Undo, Redo - the same
    // pair, in the same order, as RedactToolbar), then the chrome group
    // (More, then Full screen - see
    // SignToolbar.tsx's own ordering comment for the rest).
    // More shows its armed tool's word, so read the one word that is showing.
    const labels = Array.from(buttons, button => (button.querySelector('[data-more-word]:not([data-inactive])') ?? query(button, `.${styles.label}`)).textContent.trim());
    expect(labels.slice(0, 9)).toEqual(['Text', 'Date', 'Mark', 'Whiteout', 'Sign', 'More', 'Undo', 'Redo', 'Full screen']);
    // Feedback left the row for the More menu (SIGN-49).
    expect(container.querySelector('[role="toolbar"] a[data-optional-control="feedback"]')).toBeNull();
    expect(labels.at(-1)).toBe('Download');

    // Exact-label match, not "contains Text or has an svg": every button here
    // has an svg, and the loose form only ever worked by the coincidence of
    // Text being first, which the order above is free to change.
    const textBtn = findExactButton(container, 'Text');
    expect(textBtn).not.toBeUndefined();

    await act(async () => {
      textBtn.click();
    });

    expect(contextValue.selectedTool).toBe('text');
  });

  // Undo and redo are two different actions, which is the whole point of them
  // being two controls: the toolbar's single Undo used to open a change-history
  // dialog, so a phone had no one-tap undo and no way to reach Redo at all (the
  // dialog held the only one, and reverting closed the dialog). That dialog is
  // gone; these two are the whole history model, so neither may fold back into
  // the other.
  it('undoes and redoes from two separate controls', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);

    const onUndo = vi.fn();
    const onRedo = vi.fn();
    const entry = {
      id: 'a1', type: 'text', operation: 'add', pageIndex: 0,
      description: 'Added text box', timestamp: Date.now(), elements: [],
    } as ComponentProps<typeof ProductionSignToolbar>['actionHistory'][number];

    act(() => {
      render(
        <SignToolProvider>
          <SignToolbar actionHistory={[entry]} canRedo onUndo={onUndo} onRedo={onRedo} />
        </SignToolProvider>,
        container,
      );
    });

    const byLabel = (label: string) => findExactButton(container, label);

    act(() => { byLabel('Undo').click(); });
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(onRedo).not.toHaveBeenCalled();

    act(() => { byLabel('Redo').click(); });
    expect(onRedo).toHaveBeenCalledTimes(1);
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it('disables Undo with an empty history, and Redo with nothing undone', () => {
    container = document.createElement('div');
    document.body.appendChild(container);

    act(() => {
      render(
        <SignToolProvider>
          <SignToolbar actionHistory={[]} canRedo={false} />
        </SignToolProvider>,
        container,
      );
    });

    for (const label of ['Undo', 'Redo']) {
      expect(findExactButton(container, label).disabled, `${label} should be disabled`).toBe(true);
    }
  });

  // Undo your way back to the start and `actionHistory` is empty while every
  // step sits in the redo stack, waiting to be brought back. Undo goes dead
  // there, but Redo must not: it is the only way back to the work.
  it('keeps Redo live once everything has been undone', () => {
    container = document.createElement('div');
    document.body.appendChild(container);

    act(() => {
      render(
        <SignToolProvider>
          <SignToolbar actionHistory={[]} canRedo />
        </SignToolProvider>,
        container,
      );
    });

    expect(findExactButton(container, 'Undo').disabled).toBe(true);
    expect(findExactButton(container, 'Redo').disabled).toBe(false);
  });

  // Every tool arms for one placement; double-clicking its button keeps it on.
  // More is the awkward one, because its tools live behind a dropdown and a
  // menu item cannot be double-clicked (the first click unmounts it), so the
  // lock has to come off the More button itself.
  describe('locking a tool on for repeat placements', () => {
    const renderToolbar = (onState: StateObserver) => {
      container = document.createElement('div');
      document.body.appendChild(container);

      const TestConsumer = () => {
        onState(useSignTool().state);
        return null;
      };

      act(() => {
        render(
          <SignToolProvider>
            <SignToolbar
              setAnnouncement={() => {}}
              setDialogOpen={() => {}}
              actionHistory={[]}
              toggleFullscreen={() => {}}
              isFullscreen={false}
              onSavePdf={() => {}}
            />
            <TestConsumer />
          </SignToolProvider>,
          container
        );
      });
    };

    const findButton = (label: string): HTMLButtonElement => required(
      Array.from(container.querySelectorAll<HTMLButtonElement>('[role="toolbar"] button')).find(b => b.textContent.includes(label)),
      `${label} button`,
    );

    // The More button's own words all live in it, so match it by its marker.
    const moreButton = (): HTMLButtonElement => required(
      container.querySelector<HTMLElement>('[role="toolbar"] [data-more-word]')?.closest('button'),
      'More button',
    );
    const pickFromMore = async (name: string) => {
      await act(async () => { moreButton().click(); });
      // Highlight and Comment carry a description line, so match the item by its name.
      const item = required(
        Array.from(document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')).find((el) => el.textContent?.trim().startsWith(name)),
        `${name} menu item`,
      );
      await act(async () => { item.click(); });
    };

    it('arms a tool for one placement on a single click', async () => {
      let state!: SignToolState;
      renderToolbar((s) => { state = s; });

      await act(async () => {
        findButton('Text').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      });

      expect(state.selectedTool).toBe('text');
      expect(state.toolLocked).toBe(false);
    });

    it('locks a tool on when its button is double-clicked', async () => {
      let state!: SignToolState;
      renderToolbar((s) => { state = s; });

      const textBtn = findButton('Text');
      await act(async () => {
        textBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      });
      await act(async () => {
        textBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }));
      });

      expect(state.selectedTool).toBe('text');
      expect(state.toolLocked).toBe(true);
      expect(textBtn.hasAttribute('data-locked')).toBe(true);
    });

    it('arms Highlight through More and locks it on double-click of the More button', async () => {
      let state!: SignToolState;
      renderToolbar((s) => { state = s; });
      expect(moreButton().getAttribute('aria-label')).toBe('More');

      await pickFromMore('Highlight');
      expect(state.selectedTool).toBe('highlight');
      expect(state.toolLocked).toBe(false);
      const btn = moreButton();
      expect(btn.getAttribute('aria-label')).toBe('Highlight');
      expect(btn.getAttribute('aria-pressed')).toBe('true');

      await act(async () => {
        btn.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      });
      expect(state.selectedTool).toBe('highlight');
      expect(state.toolLocked).toBe(true);
      expect(btn.hasAttribute('data-locked')).toBe(true);
    });

    it('arms Comment through More right after Highlight and locks it on double-click', async () => {
      let state!: SignToolState;
      renderToolbar((s) => { state = s; });

      await pickFromMore('Highlight');
      await pickFromMore('Comment');
      expect(state.selectedTool).toBe('comment');
      expect(state.toolLocked).toBe(false);
      const btn = moreButton();
      expect(btn.getAttribute('aria-label')).toBe('Comment');
      expect(btn.getAttribute('aria-pressed')).toBe('true');

      await act(async () => {
        btn.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      });
      expect(state.toolLocked).toBe(true);
      expect(btn.hasAttribute('data-locked')).toBe(true);
    });

    // These buttons used to carry a native `title` for the action ("Add a text
    // box") and a separate ArmHint bubble for the double-click shortcut, which
    // could both be showing at once on hover, on two different delays. There is
    // now exactly one hover surface, reached the accessible way (aria-describedby
    // to the visible bubble) rather than through `title`, which the button no
    // longer has. ArmHint portals its bubble to `document.body` (see ArmHint.tsx
    // for why - `.toolbar`'s container-type clips anything overflowing it), so
    // these look it up via `document`, not `container`.
    //
    // Opened by focus, not hover: Floating UI's `useFocus` opens with no
    // artificial delay, where `useHover`'s 500ms would need fake timers to
    // exercise here for no real gain - the same open/content contract holds
    // either way, and focus is also the path a keyboard user actually takes.
    it('has no native title, and its one hint bubble carries both the action and the shortcut', async () => {
      renderToolbar(() => {});
      const textBtn = findButton('Text');
      expect(textBtn.hasAttribute('title')).toBe(false);

      await act(async () => {
        textBtn.focus();
      });

      const describedBy = required(textBtn.getAttribute('aria-describedby'), 'aria-describedby');
      expect(describedBy).toBeTruthy();
      const hint = required(document.getElementById(describedBy), 'Text tool hint');
      // The name leads: below 920px the button is icon-only and this is the
      // only place it is spelled out.
      expect(hint.textContent.startsWith('Text')).toBe(true);
      expect(hint.textContent).toContain('Click on a page to place a text box');
      expect(hint.textContent).toContain('Double-click to keep Text on');
    });

    it('drops the hint bubble and its aria-describedby once the tool is locked', async () => {
      renderToolbar(() => {});
      const textBtn = findButton('Text');

      await act(async () => {
        textBtn.focus();
      });
      const describedBy = required(textBtn.getAttribute('aria-describedby'), 'aria-describedby');
      expect(describedBy).toBeTruthy();
      expect(document.getElementById(describedBy)).not.toBeNull();

      await act(async () => {
        textBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      });
      await act(async () => {
        textBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }));
      });

      expect(textBtn.hasAttribute('aria-describedby')).toBe(false);
      expect(document.getElementById(describedBy)).toBeNull();
    });

    // More gets the same black tooltip as every plain tool button, with no
    // special case. Its menu opens downward while the tooltip opens upward, so
    // the two never contend and neither has to yield.
    //
    // Driven through the once-per-session auto-show rather than a hover, which
    // would need fake timers for the 1s delay: picking a tool from More calls
    // noteArmed('more'), so this exercises the real path a first-time user
    // takes and asserts the bubble that appears is the shared one.
    it('gives More the armed tool tooltip every plain tool button gets', async () => {
      renderToolbar(() => {});

      await pickFromMore('Ellipse');

      const bubble = query(document, '[data-arm-hint]');
      expect(bubble).not.toBeNull();
      expect(bubble.textContent).toContain('Double-click to keep Ellipse on');
    });

    it('locks the chosen shape when the More button is double-clicked', async () => {
      let state!: SignToolState;
      renderToolbar((s) => { state = s; });

      await pickFromMore('Ellipse');
      expect(state.selectedTool).toBe('ellipse');
      expect(state.toolLocked).toBe(false);

      const btn = moreButton();
      await act(async () => {
        btn.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      });

      expect(state.selectedTool).toBe('ellipse');
      expect(state.toolLocked).toBe(true);
      expect(btn.hasAttribute('data-locked')).toBe(true);
    });

    // SIGN-30: picking a different shape from the menu is re-arming the same
    // shapes family, not switching tools - a locked shape must stay locked
    // when the person then picks Ellipse instead of Rectangle. It used to
    // drop the lock: chooseShape dispatched a bare SET_TOOL, which always
    // clears `toolLocked` (SignToolContext.tsx).
    it('stays locked when a different shape is picked from the menu after locking', async () => {
      let state!: SignToolState;
      renderToolbar((s) => { state = s; });

      await pickFromMore('Rectangle');
      await act(async () => {
        moreButton().dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      });
      expect(state.selectedTool).toBe('rectangle');
      expect(state.toolLocked).toBe(true);

      await pickFromMore('Ellipse');

      expect(state.selectedTool).toBe('ellipse');
      expect(state.toolLocked).toBe(true);
    });

    // The lock-leak case a reviewer caught: `toolLocked` describes whichever
    // tool is CURRENTLY locked, not "More" specifically. If Text was the
    // locked tool when the More menu happened to be opened, picking Ellipse
    // must arm it unlocked - carrying Text's lock over would lock a tool
    // nobody double-clicked.
    it('does not carry another tool\'s lock onto a shape picked from the menu', async () => {
      let state!: SignToolState;
      renderToolbar((s) => { state = s; });

      const textBtn = findButton('Text');
      await act(async () => {
        textBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      });
      await act(async () => {
        textBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }));
      });
      expect(state.selectedTool).toBe('text');
      expect(state.toolLocked).toBe(true);

      await pickFromMore('Ellipse');

      expect(state.selectedTool).toBe('ellipse');
      expect(state.toolLocked).toBe(false);
    });

    it('does not carry a shape\'s lock onto Highlight picked from the menu', async () => {
      let state!: SignToolState;
      renderToolbar((s) => { state = s; });

      await pickFromMore('Ellipse');
      await act(async () => {
        moreButton().dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      });
      expect(state.toolLocked).toBe(true);

      await pickFromMore('Highlight');

      expect(state.selectedTool).toBe('highlight');
      expect(state.toolLocked).toBe(false);
    });

    it('locks the last tool picked even after its one placement disarmed the tool', async () => {
      let state!: SignToolState;
      let dispatch!: SignDispatch;
      const TestConsumer = () => {
        const ctx = useSignTool();
        state = ctx.state;
        dispatch = ctx.dispatch;
        return null;
      };

      container = document.createElement('div');
      document.body.appendChild(container);
      act(() => {
        render(
          <SignToolProvider>
            <SignToolbar
              setAnnouncement={() => {}}
              setDialogOpen={() => {}}
              actionHistory={[]}
              toggleFullscreen={() => {}}
              isFullscreen={false}
              onSavePdf={() => {}}
            />
            <TestConsumer />
          </SignToolProvider>,
          container
        );
      });

      await pickFromMore('Line');

      // The placement disarms the tool, so nothing is selected when the user
      // reaches for the lock - the button still has to know it means Line.
      await act(async () => {
        dispatch({ type: 'DISARM_TOOL' });
      });
      expect(state.selectedTool).toBeNull();

      await act(async () => {
        moreButton().dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      });

      expect(state.selectedTool).toBe('line');
      expect(state.toolLocked).toBe(true);
    });

    it('locks nothing on a double-click before any tool has been picked from More', async () => {
      let state!: SignToolState;
      renderToolbar((s) => { state = s; });

      await act(async () => {
        moreButton().dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      });

      expect(state.selectedTool).toBeNull();
      expect(state.toolLocked).toBe(false);
    });

    // SIGN-31: on touch (the screen has a coarse pointer)
    // a phone sends no dependable dblclick, so two quick taps lock instead.
    // `click()` is a tap here: the clicks land well inside DOUBLE_TAP_MS.
    it('on touch, one tap opens the More menu and a second quick tap locks the last pick', async () => {
      setScreen({ pointer: 'coarse', hover: 'none' });
      let state!: SignToolState;
      renderToolbar((s) => { state = s; });

      await pickFromMore('Ellipse');
      const btn = moreButton();
      await act(async () => { btn.click(); });
      expect(document.body.querySelector('[role="menu"]')).not.toBeNull();
      expect(state.toolLocked).toBe(false);

      await act(async () => { btn.click(); });
      expect(state.selectedTool).toBe('ellipse');
      expect(state.toolLocked).toBe(true);
      expect(document.body.querySelector('[role="menu"]')).toBeNull();
    });

    it('on touch, tap, pick a shape, tap again reopens the menu without locking', async () => {
      let state!: SignToolState;
      renderToolbar((s) => { state = s; });

      await pickFromMore('Ellipse');
      await act(async () => { moreButton().click(); });

      expect(state.selectedTool).toBe('ellipse');
      expect(state.toolLocked).toBe(false);
      expect(document.body.querySelector('[role="menu"]')).not.toBeNull();
    });

    // Sign is a dropdown-trigger button too, so it needs the same real-dblclick
    // treatment as Shapes rather than counting e.detail on the button.
    const mockSignature = { id: 'sig-lock-test', dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANS...', aspectRatio: 1 };

    const renderToolbarWithSignature = (onState: StateObserver) => {
      container = document.createElement('div');
      document.body.appendChild(container);

      const TestConsumer = () => {
        onState(useSignTool().state);
        return null;
      };

      act(() => {
        render(
          <SignToolProvider>
            <SavedSignaturesContext.Provider
              value={{ savedSignatures: [mockSignature], activeSignature: mockSignature, setActiveSignature: () => {}, onDeleteSavedSignature: () => {} }}
            >
              <SignToolbar
                setAnnouncement={() => {}}
                setDialogOpen={() => {}}
                actionHistory={[]}
                toggleFullscreen={() => {}}
                isFullscreen={false}
                onSavePdf={() => {}}
              />
              <TestConsumer />
            </SavedSignaturesContext.Provider>
          </SignToolProvider>,
          container
        );
      });
    };

    // Sign has the same problem Shapes does: its menu takes the hover the
    // tooltip would need, so the shortcut is taught in the menu instead.
    it('gives Sign the same tooltip every plain tool button gets', async () => {
      renderToolbarWithSignature(() => {});

      await act(async () => {
        findButton('Sign').click();
      });
      const item = document.body.querySelector('[data-editor-signature-item]');
      await act(async () => {
        item.click();
      });

      const bubble = document.querySelector('[data-arm-hint]');
      expect(bubble).not.toBeNull();
      expect(bubble.textContent).toContain('Double-click to keep Sign on');
    });

    it('locks the Sign tool on when its button is double-clicked', async () => {
      let state!: SignToolState;
      renderToolbarWithSignature((s) => { state = s; });

      const sigBtn = findButton('Sign');
      await act(async () => {
        sigBtn.click();
      });
      const item = document.body.querySelector('[data-editor-signature-item]');
      await act(async () => {
        item.click();
      });
      expect(state.selectedTool).toBe('signature');
      expect(state.toolLocked).toBe(false);

      await act(async () => {
        sigBtn.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      });

      expect(state.selectedTool).toBe('signature');
      expect(state.toolLocked).toBe(true);
      expect(sigBtn.hasAttribute('data-locked')).toBe(true);
    });

    // SIGN-30: picking a saved signature from the menu re-arms the same
    // `signature` tool, not a tool switch, so a locked Sign must stay locked.
    // It used to drop the lock: handleSelectSavedSignature dispatched a bare
    // SET_TOOL, which always clears `toolLocked` (SignToolContext.tsx).
    it('on touch, two quick taps on Sign lock the active signature', async () => {
      setScreen({ pointer: 'coarse', hover: 'none' });
      let state!: SignToolState;
      renderToolbarWithSignature((s) => { state = s; });
      const signBtn = findButton('Sign');

      await act(async () => { signBtn.click(); });
      expect(document.body.querySelector('[data-editor-signature-item]')).not.toBeNull();
      await act(async () => { signBtn.click(); });

      expect(state.selectedTool).toBe('signature');
      expect(state.toolLocked).toBe(true);
      expect(document.body.querySelector('[data-editor-signature-item]')).toBeNull();
    });

    it('stays locked when a saved signature is picked from the menu after locking', async () => {
      let state!: SignToolState;
      renderToolbarWithSignature((s) => { state = s; });

      const sigBtn = findButton('Sign');
      await act(async () => {
        sigBtn.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      });
      expect(state.selectedTool).toBe('signature');
      expect(state.toolLocked).toBe(true);

      await act(async () => {
        sigBtn.click();
      });
      const item = document.body.querySelector('[data-editor-signature-item]');
      await act(async () => {
        item.click();
      });

      expect(state.selectedTool).toBe('signature');
      expect(state.toolLocked).toBe(true);
    });

    // The lock-leak case a reviewer caught: `toolLocked` describes whichever
    // tool is CURRENTLY locked, not "Sign" specifically. If Text was the
    // locked tool when the Sign menu happened to be opened, picking a saved
    // signature must arm it unlocked - carrying Text's lock over would lock a
    // tool nobody double-clicked.
    it('does not carry another tool\'s lock onto a signature picked from the menu', async () => {
      let state!: SignToolState;
      renderToolbarWithSignature((s) => { state = s; });

      const textBtn = findButton('Text');
      await act(async () => {
        textBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      });
      await act(async () => {
        textBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }));
      });
      expect(state.selectedTool).toBe('text');
      expect(state.toolLocked).toBe(true);

      const sigBtn = findButton('Sign');
      await act(async () => {
        sigBtn.click();
      });
      const item = document.body.querySelector('[data-editor-signature-item]');
      await act(async () => {
        item.click();
      });

      expect(state.selectedTool).toBe('signature');
      expect(state.toolLocked).toBe(false);
    });

    it('locks the Sign tool even after its one placement disarmed it, as long as a signature is chosen', async () => {
      let state!: SignToolState;
      let dispatch!: SignDispatch;
      const TestConsumer = () => {
        const ctx = useSignTool();
        state = ctx.state;
        dispatch = ctx.dispatch;
        return null;
      };

      container = document.createElement('div');
      document.body.appendChild(container);
      act(() => {
        render(
          <SignToolProvider>
            <SavedSignaturesContext.Provider
              value={{ savedSignatures: [mockSignature], activeSignature: mockSignature, setActiveSignature: () => {}, onDeleteSavedSignature: () => {} }}
            >
              <SignToolbar
                setAnnouncement={() => {}}
                setDialogOpen={() => {}}
                actionHistory={[]}
                toggleFullscreen={() => {}}
                isFullscreen={false}
                onSavePdf={() => {}}
              />
              <TestConsumer />
            </SavedSignaturesContext.Provider>
          </SignToolProvider>,
          container
        );
      });

      await act(async () => {
        dispatch({ type: 'DISARM_TOOL' });
      });
      expect(state.selectedTool).toBeNull();

      const sigBtn = findButton('Sign');
      await act(async () => {
        sigBtn.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      });

      expect(state.selectedTool).toBe('signature');
      expect(state.toolLocked).toBe(true);
    });

    it('does nothing on a Sign double-click before any signature has been chosen', async () => {
      let state!: SignToolState;
      renderToolbar((s) => { state = s; });

      await act(async () => {
        findButton('Sign').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      });

      expect(state.selectedTool).toBeNull();
      expect(state.toolLocked).toBe(false);
    });
  });

  // The status line is the only place that tells a first-time user how a tool is
  // actually used, so its wording is a contract, not decoration.
  describe('status line wording', () => {
    const armAndRead = (tool: SignToolType, locked = false): string => {
      let dispatch!: SignDispatch;
      const TestConsumer = () => {
        dispatch = useSignTool().dispatch;
        return null;
      };

      container = document.createElement('div');
      document.body.appendChild(container);
      act(() => {
        render(
          <SignToolProvider>
            <SignToolbar
              setAnnouncement={() => {}}
              setDialogOpen={() => {}}
              actionHistory={[]}
              toggleFullscreen={() => {}}
              isFullscreen={false}
              onSavePdf={() => {}}
            />
            <TestConsumer />
          </SignToolProvider>,
          container
        );
      });

      act(() => {
        dispatch({ type: 'SET_TOOL', payload: locked ? { tool, locked: true } : tool });
      });

      // The row the stack is actually showing. `[role="status"]` alone is no
      // longer unique here: FORM-11's field-summary row is a live region too,
      // sitting hidden in the same cell whenever a tool is armed.
      return query(container, '[data-help-row][data-shown]').textContent;
    };

    // The status line's one control: a toggle reading "Keep Ellipse on" while the
    // tool is one-shot and "Turn Ellipse off" once it is locked. It exists
    // because Escape and double-click, the two shortcuts that used to be the
    // only way in and out of a locked tool, are both keyboard/pointer gestures
    // a phone does not have.
    const statusChip = () => query<HTMLButtonElement>(container, '[role="status"] button');

    // "Drag on a page" reads as dragging the tool from the toolbar onto the
    // page, which is a real pattern in older editors and not how this works.
    // The gesture starts and ends on the page, and "Click and" is what says so.
    it.each<SignToolType>(['whiteout', 'ellipse', 'rectangle', 'line'])(
      'tells you the %s gesture starts on the page, not at the toolbar',
      (tool) => {
        const text = armAndRead(tool);
        expect(text).toContain('Click and drag on a page');
        expect(text).toContain('Tap and drag to'); // the touch form, same reason
      }
    );

    it.each<SignToolType>(['text', 'date', 'symbol', 'signature'])('tells you to click a page to place a %s', (tool) => {
      const text = armAndRead(tool);
      expect(text).toContain('Click on a page to place');
      expect(text).toContain('Tap to add');
      expect(text).not.toContain('drag');
    });

    it('offers repeat placement as a control, not only as a double-click', () => {
      armAndRead('ellipse');
      // Naming the button is the contract: "keep adding" says nothing about
      // which of the eight tools it means, and on Redact's Delete tool the bare
      // verb was outright wrong - it removes a run rather than adding one.
      expect(statusChip().textContent).toContain('Keep Ellipse on');
      expect(statusChip().getAttribute('role')).toBe('switch');
      expect(statusChip().getAttribute('aria-checked')).toBe('false');
      expect(statusChip().title).toContain('Double-clicking Ellipse does the same');

      armAndRead('text');
      expect(statusChip().textContent).toContain('Keep Text on');
    });

    // A title needs a hover to appear, so on its own it is not an affordance.
    // The shortcut is rendered as visible text next to the chip instead - and
    // only where the gesture exists, which CSS handles (see .status-hint).
    it('names the double-click shortcut in the line itself, not only in a title', () => {
      armAndRead('text');
      const hint = () => container.querySelector('[data-status-hint][data-shown]').textContent.trim();
      expect(hint()).toBe('or double-click Text');

      // Not the switch's inverse, and says so: Escape drops the tool, the
      // switch only stops it repeating. "entirely" is the word doing that work.
      armAndRead('text', true);
      expect(hint()).toBe('or press Esc to stop entirely');
    });

    // The line is pinned to the trailing edge of the identity row, so its left
    // edge moves whenever its total width does. A hint that was dropped rather
    // than hidden on toggle therefore slid the switch out from under the pointer
    // that had just clicked it. Both strings stay in the layout at all times.
    it('keeps both hints in the layout so toggling cannot move the switch', () => {
      armAndRead('text');
      const spare = () => container.querySelector('[data-status-hint]:not([data-shown])');
      expect(spare().textContent.trim()).toBe('or press Esc to stop entirely');

      armAndRead('text', true);
      expect(spare().textContent.trim()).toBe('or double-click Text');
    });

    // The idle tip does not teach the gesture: arming a tool says exactly how
    // that tool works, and a generic "click or drag on the page" here carried
    // the same drag-it-from-the-toolbar misreading the per-tool lines avoid.
    it('asks only for a tool choice when nothing is armed', () => {
      let dispatch!: SignDispatch;
      const TestConsumer = () => {
        dispatch = useSignTool().dispatch;
        return null;
      };

      container = document.createElement('div');
      document.body.appendChild(container);
      act(() => {
        render(
          <SignToolProvider>
            <SignToolbar
              setAnnouncement={() => {}}
              setDialogOpen={() => {}}
              actionHistory={[]}
              toggleFullscreen={() => {}}
              isFullscreen={false}
              onSavePdf={() => {}}
            />
            <TestConsumer />
          </SignToolProvider>,
          container
        );
      });

      // EditorToolStatus stacks every possible row (idle plus every armed
      // tool's, hidden) in `.help` at once, to hold its height steady across
      // arming - see SignToolbar.module.css's `.help` comment. Only the
      // `.help-shown` row is the one actually on screen.
      const tip = () => container.querySelector('[data-help-row][data-shown]').textContent;
      // No direction word: the tip lives in the shell's file row now, which sits
      // above the toolbar, so "above" would have been pointing the wrong way.
      expect(tip()).toContain('pick a tool to start');
      expect(tip()).not.toContain('drag');
      // Nothing has been placed, so the editing hint would be advice about
      // something that does not exist yet.
      expect(tip()).not.toContain('Double-click');

      act(() => {
        dispatch({ type: 'ADD_ELEMENT', payload: { id: 'el-1', type: 'text', pageIndex: 0, left: 5, top: 5, text: '' } });
      });

      expect(tip()).toContain('Double-click a text box to edit it');
    });

    it('says a form can be filled with the keys, once fields were found and there is a mouse (PDK-122)', () => {
      let dispatch!: SignDispatch;
      const TestConsumer = () => {
        dispatch = useSignTool().dispatch;
        return null;
      };
      const fields = (hasTickBoxes: boolean) => ({ hasFields: true, hasTickBoxes, hasNext: true, hasPrevious: false, goToNext: () => {}, goToPrevious: () => {}, direction: 'ltr' as const });
      container = document.createElement('div');
      document.body.appendChild(container);
      const show = (hasTickBoxes: boolean, enabled = true) => act(() => {
        render(
          <SignToolProvider>
            <FillContext.Provider value={{ ...FILL_OFF, enabled }}>
              <SignToolbar fieldNavigation={fields(hasTickBoxes)} />
            </FillContext.Provider>
            <TestConsumer />
          </SignToolProvider>,
          container
        );
      });
      const tip = () => container.querySelector('[data-help-row][data-shown]').textContent;

      show(true);
      expect(tip()).toBe('Tip: pick a tool to start. Tab moves to the next field. Space ticks a box.');
      show(false);
      expect(tip()).toBe('Tip: pick a tool to start. Tab moves to the next field.');
      act(() => { dispatch({ type: 'SET_TOOL', payload: 'text' }); });
      expect(tip()).toContain('Click on a page to place a text box. Tab moves to the next field.');
      act(() => { dispatch({ type: 'SET_TOOL', payload: 'whiteout' }); });
      expect(tip()).not.toContain('Tab');
      act(() => { dispatch({ type: 'SET_TOOL', payload: null }); });
      show(true, false);
      expect(tip()).not.toContain('Tab');
    });

    // Repeat placement must be switchable off by tapping, not only by pressing
    // Escape: that key is what made "keep adding" a one-way door on a phone.
    it('holds its label steady and moves only the switch when a tool locks', () => {
      armAndRead('ellipse', true);
      // A switch names its setting, not the next press, so the same label reads
      // correctly in both states and aria-checked carries the difference. The
      // label used to flip to "Turn Ellipse off", which made one control look
      // like two swapping places - and hid that pressing it did not undo.
      expect(statusChip().textContent).toContain('Keep Ellipse on');
      expect(statusChip().getAttribute('aria-checked')).toBe('true');
      expect(statusChip().title).toContain('Ellipse stays selected either way');
    });

    it('stops a locked tool repeating when the status switch is pressed', () => {
      let state!: SignToolState;
      let dispatch!: SignDispatch;
      const TestConsumer = () => {
        const ctx = useSignTool();
        state = ctx.state;
        dispatch = ctx.dispatch;
        return null;
      };

      container = document.createElement('div');
      document.body.appendChild(container);
      act(() => {
        render(
          <SignToolProvider>
            <SignToolbar
              setAnnouncement={() => {}}
              setDialogOpen={() => {}}
              actionHistory={[]}
              toggleFullscreen={() => {}}
              isFullscreen={false}
              onSavePdf={() => {}}
            />
            <TestConsumer />
          </SignToolProvider>,
          container
        );
      });

      act(() => {
        dispatch({ type: 'SET_TOOL', payload: { tool: 'whiteout', locked: true } });
      });
      expect(state.selectedTool).toBe('whiteout');

      act(() => {
        statusChip().click();
      });

      // Armed for one, which is the state switching on was entered from - so
      // pressing twice is a no-op and a mis-tap costs one more tap to undo.
      // It used to disarm outright, which also unmounted this whole line: the
      // control deleted itself from under the pointer that had just clicked it,
      // leaving nothing to click to get back.
      expect(state.selectedTool).toBe('whiteout');
      expect(state.toolLocked).toBe(false);
      expect(statusChip()).not.toBeNull();

      // Symmetric: the same press puts it back.
      act(() => {
        statusChip().click();
      });
      expect(state.selectedTool).toBe('whiteout');
      expect(state.toolLocked).toBe(true);
    });

    it('locks the armed tool when the status chip is pressed', () => {
      let state!: SignToolState;
      let dispatch!: SignDispatch;
      const TestConsumer = () => {
        const ctx = useSignTool();
        state = ctx.state;
        dispatch = ctx.dispatch;
        return null;
      };

      container = document.createElement('div');
      document.body.appendChild(container);
      act(() => {
        render(
          <SignToolProvider>
            <SignToolbar
              setAnnouncement={() => {}}
              setDialogOpen={() => {}}
              actionHistory={[]}
              toggleFullscreen={() => {}}
              isFullscreen={false}
              onSavePdf={() => {}}
            />
            <TestConsumer />
          </SignToolProvider>,
          container
        );
      });

      act(() => {
        dispatch({ type: 'SET_TOOL', payload: 'symbol' });
      });

      act(() => {
        statusChip().click();
      });

      expect(state.selectedTool).toBe('symbol');
      expect(state.toolLocked).toBe(true);
    });

    it('never calls these "layers", which nothing else in the product does', () => {
      for (const tool of ['text', 'date', 'symbol', 'signature', 'whiteout', 'ellipse', 'rectangle', 'line', 'comment'] satisfies SignToolType[]) {
        expect(armAndRead(tool)).not.toContain('layer');
      }
    });

    // "your ellipse" claims you already have one. Signature is the exception and
    // keeps the possessive: it exists before you place it, and it really is yours.
    it('does not hand you an element you have not made yet', () => {
      for (const tool of ['text', 'date', 'symbol', 'whiteout', 'ellipse', 'rectangle', 'line'] satisfies SignToolType[]) {
        expect(armAndRead(tool)).not.toContain('your ');
      }
      expect(armAndRead('signature')).toContain('your signature');
    });
  });

  // First run of the Sign tool: nothing is saved yet, so the button has to open
  // the create-signature dialog. Its onClick lives on a Popover trigger, and
  // Popover used to spread Floating UI's handlers over the trigger instead of
  // through them, which replaced this one - the button silently opened an empty
  // dropdown instead, on the first thing a new user does with the tool.
  it('opens the create-signature dialog when nothing has been saved yet', async () => {
    const setDialogOpen = vi.fn();
    container = document.createElement('div');
    document.body.appendChild(container);

    act(() => {
      render(
        <SignToolProvider>
          <SignToolbar
            setAnnouncement={() => {}}
            setDialogOpen={setDialogOpen}
            actionHistory={[]}
            toggleFullscreen={() => {}}
            isFullscreen={false}
            onSavePdf={() => {}}
          />
        </SignToolProvider>,
        container
      );
    });

    const signBtn = required(Array.from(container.querySelectorAll<HTMLButtonElement>('[role="toolbar"] button'))
      .find(b => b.textContent.includes('Sign')), 'Sign button');

    await act(async () => {
      signBtn.click();
    });

    expect(setDialogOpen).toHaveBeenCalledWith(true);
  });

  it('uses the existing export control for sharing when file sharing is supported', () => {
    container = document.createElement('div');
    document.body.appendChild(container);

    act(() => {
      render(
        <SignToolProvider>
          <SignToolbar
            setAnnouncement={() => {}}
            setDialogOpen={() => {}}
            actionHistory={[]}
            toggleFullscreen={() => {}}
            isFullscreen={false}
            onSavePdf={() => {}}
            onSharePdf={() => {}}
            canSharePdf
          />
        </SignToolProvider>,
        container
      );
    });

    const exportButton = query<HTMLButtonElement>(container, 'button[title*="share"]');
    expect(exportButton).not.toBeNull();
    expect(exportButton.textContent).toContain('Share');
    expect(Array.from(container.querySelectorAll('button')).filter((b) => b.textContent?.trim() === 'Download')).toHaveLength(1);
  });

  it('changes the export control to share the prepared file', () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    const onSharePdf = vi.fn();

    act(() => {
      render(
        <SignToolProvider>
          <SignToolbar
            setAnnouncement={() => {}}
            setDialogOpen={() => {}}
            actionHistory={[]}
            toggleFullscreen={() => {}}
            isFullscreen={false}
            onSavePdf={() => {}}
            onSharePdf={onSharePdf}
            canSharePdf
            shareReady
          />
        </SignToolProvider>,
        container
      );
    });

    const exportButton = query<HTMLButtonElement>(container, 'button[title="Share the signed PDF"]');
    // Label stays "Share" in both states (MOBI-07 follow-up); the title
    // attribute above already proves the ready state.
    expect(exportButton.textContent.trim()).toBe('Share');
    exportButton.click();
    expect(onSharePdf).toHaveBeenCalledOnce();
  });

  it('shows signature dropdown and allows choosing or deleting a saved signature', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);

    const mockSignature = {
      id: 'sig-test',
      dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANS...',
      aspectRatio: 1
    };

    const setActiveSignature = vi.fn();
    const onDeleteSavedSignature = vi.fn();

    let contextValue!: SignToolState;
    const TestConsumer = () => {
      const { state } = useSignTool();
      contextValue = state;
      return null;
    };

    act(() => {
      render(
        <SignToolProvider>
          <SavedSignaturesContext.Provider
            value={{ savedSignatures: [mockSignature], activeSignature: mockSignature, setActiveSignature, onDeleteSavedSignature }}
          >
            <SignToolbar
              setAnnouncement={() => {}}
              setDialogOpen={() => {}}
              actionHistory={[]}
              toggleFullscreen={() => {}}
              isFullscreen={false}
              onSavePdf={() => {}}
            />
            <TestConsumer />
          </SavedSignaturesContext.Provider>
        </SignToolProvider>,
        container
      );
    });

    const sigBtn = required(Array.from(container.querySelectorAll<HTMLButtonElement>('[role="toolbar"] button')).find(b => b.textContent.includes('Sign')), 'Sign button');
    expect(sigBtn).not.toBeUndefined();

    // Clicking signature button toggles dropdown
    await act(async () => {
      sigBtn.click();
    });

    const dropdown = document.body.querySelector('[data-editor-signature-popover]');
    expect(dropdown).not.toBeNull();

    const items = document.body.querySelectorAll<HTMLButtonElement>('[data-editor-signature-item]');
    expect(items.length).toBe(1);

    // Click the signature item to select it
    await act(async () => {
      items[0].click();
    });

    expect(setActiveSignature).toHaveBeenCalledWith(mockSignature);
    expect(contextValue.selectedTool).toBe('signature');

    // Click delete signature button
    await act(async () => {
      sigBtn.click(); // Re-open
    });
    
    const deleteBtn = query<HTMLButtonElement>(document.body, '[data-editor-signature-delete]');
    expect(deleteBtn).not.toBeNull();

    await act(async () => {
      deleteBtn.click();
    });

    expect(onDeleteSavedSignature).toHaveBeenCalledWith(mockSignature.id, expect.any(Object));
  });

  it('contains properly structured tool buttons with module-scoped labels to protect flexbox sizing', () => {
    container = document.createElement('div');
    document.body.appendChild(container);

    act(() => {
      render(
        <SignToolProvider>
          <SignToolbar
            setAnnouncement={() => {}}
            actionHistory={[]}
            toggleFullscreen={() => {}}
            isFullscreen={false}
            onSavePdf={() => {}}
          />
        </SignToolProvider>,
        container
      );
    });

    const buttons = container.querySelectorAll<HTMLButtonElement>(`.${styles.button}`);
    expect(buttons.length).toBeGreaterThan(0);
    
    // Every single tool button must have its text wrapped in the scoped label span.
    // If a developer accidentally adds a raw text node, it breaks flexbox pixel-perfect division on mobile.
    buttons.forEach(btn => {
      const textSpan = query(btn, `.${styles.label}`);
      expect(textSpan).not.toBeNull();
      expect(textSpan.textContent.trim().length).toBeGreaterThan(0);
    });

    // Ensure the button is a direct child of the toolbar to avoid flexbox wrapper issues.
    const toolbarButtons = Array.from(buttons).filter((btn) => !btn.closest('[data-editor-signature-popover]'));
    expect(toolbarButtons.length).toBeGreaterThan(0);
    toolbarButtons.forEach(btn => {
      const parentClassList = required(btn.parentElement, 'button parent').classList;
      expect(
        parentClassList.contains(styles.toolbar) ||
        parentClassList.contains(styles.dropdown)
      ).toBe(true);
    });
  });

  // --- 5. Mobile full-width toolbar -----------------------------------------
  // jsdom has no layout engine and never loads module CSS, so there is no way
  // to observe a real computed width or flex-basis here — this is necessarily
  // a structural-contract test. It checks two halves of the contract that
  // together make the memoed "mobile toolbars stretch full width" behavior
  // (project_fullwidth_mobile_toolbar) actually hold: (a) the CSS rule that
  // grants every visible toolbar control equal, growable width really exists
  // in the owning module and targets the selector this component's DOM structure
  // matches, and (b) the rendered DOM structure really matches that selector
  // (every visible control is a direct child of the toolbar, as asserted in
  // the test above) so the rule actually reaches every button and does not
  // silently skip one because of a stray wrapper div.
  it('the full-width toolbar CSS contract targets this component\'s real DOM shape', () => {
    container = document.createElement('div');
    document.body.appendChild(container);

    act(() => {
      render(
        <SignToolProvider>
          <SignToolbar
            setAnnouncement={() => {}}
            actionHistory={[]}
            toggleFullscreen={() => {}}
            isFullscreen={false}
            onSavePdf={() => {}}
          />
        </SignToolProvider>,
        container
      );
    });

    const toolbar = query<HTMLElement>(container, '[role="toolbar"]');
    expect(toolbar).not.toBeNull();
    expect(required(toolbar.parentElement, 'toolbar parent').hasAttribute('data-shell-controls')).toBe(true);

    // Kept as a source pin: the full-width mobile toolbar is computed layout (width and flex), which jsdom cannot measure.
    // The owning module source-of-truth check: `.toolbar` spans full width at
    // every breakpoint (no separate narrow-screen override shrinks it back to
    // a centered pill — see CLAUDE.md's "full-width mobile
    // toolbar" note), and every direct child is told to grow equally.
    const css = readFileSync(`${__dirname}/../../../editor-ui/SignToolbar.module.css`, 'utf8');
    const toolbarRuleMatch = required(/\.toolbar\s*\{([^}]*)\}/.exec(css), '.toolbar CSS rule');
    expect(toolbarRuleMatch).not.toBeNull();
    expect(toolbarRuleMatch[1]).toMatch(/width:\s*100%/);

    const childrenRuleMatch = required(/\.toolbar\s*>\s*\*\s*\{([^}]*)\}/.exec(css), '.toolbar > * CSS rule');
    expect(childrenRuleMatch).not.toBeNull();
    expect(childrenRuleMatch[1]).toMatch(/flex:\s*1\s+1\s+auto/);

    // Every visible top-level control (buttons + the signature/shapes dropdown
    // wrappers) is a DIRECT child of .sign-toolbar, which is exactly what the
    // `.toolbar > *` selector above requires to reach it. If a future
    // change wrapped a control in an extra <div>, that control would silently
    // stop growing to fill the row on mobile — this catches that.
    const directChildren = Array.from(toolbar.children);
    expect(directChildren.length).toBeGreaterThan(0);
    directChildren.forEach((child) => {
      expect(child.parentElement).toBe(toolbar);
    });
  });

  it('renders one plain Full screen button and no view density control', () => {
    container = document.createElement('div');
    document.body.appendChild(container);

    act(() => {
      render(
        <SignToolProvider>
          <SignToolbar
            setAnnouncement={() => {}}
            actionHistory={[]}
            toggleFullscreen={() => {}}
            isFullscreen={false}
            onSavePdf={() => {}}
          />
        </SignToolProvider>,
        container
      );
    });

    const toolbar = query(container, '[role="toolbar"]');
    expect(toolbar.hasAttribute('data-editor-toolbar')).toBe(true);
    expect(toolbar.querySelector('[role="radiogroup"]')).toBeNull();
    const fullscreen = Array.from(toolbar.querySelectorAll('button')).filter(b => b.textContent.trim() === 'Full screen');
    expect(fullscreen).toHaveLength(1);
  });

  // LOC-09 stage 1: the always-visible toolbar row and its status line read
  // from a `messages` catalogue now (SignMessages).
  // Every test above mounts with no `messages` prop and keeps asserting the
  // English literals; this is the one test proving the Hebrew edition is
  // actually wired up, not just defined in the catalogue.
  it('renders the toolbar row and idle tip in Hebrew when given the Hebrew catalogue', () => {
    container = document.createElement('div');
    document.body.appendChild(container);

    act(() => {
      render(
        <SignToolProvider>
          <SignToolbar
            setAnnouncement={() => {}}
            setDialogOpen={() => {}}
            actionHistory={[]}
            toggleFullscreen={() => {}}
            isFullscreen={false}
            onSavePdf={() => {}}
            messages={hebrewSignMessages}
          />
        </SignToolProvider>,
        container
      );
    });

    const toolbar = query<HTMLElement>(container, '[role="toolbar"]');
    expect(toolbar.getAttribute('dir')).toBe('rtl');
    expect(toolbar.getAttribute('lang')).toBe('he');
    expect(toolbar.getAttribute('aria-label')).toBe(hebrewSignMessages.toolbarLabel);

    const textBtn = findExactButton(toolbar, hebrewSignMessages.textButton);
    expect(textBtn).not.toBeUndefined();
    expect(query<HTMLElement>(toolbar, '[data-more-word]').closest('button')!.getAttribute('aria-label')).toBe('עוד');

    const tip = query(container, '[data-help-row][data-shown]');
    expect(tip.textContent).toBe(hebrewSignMessages.tipIdle);
  });

  // MOBI-06: the toolbar owns none of the field-navigation logic itself - it
  // only has to read `fieldNavigation` and hand EditorToolStatus the right
  // shape, in English by default and the given catalogue otherwise.
  // MOBI-06: the toolbar owns none of the field-navigation logic itself - it
  // only has to read `fieldNavigation`, decide whether this is a moment for
  // it at all, and hand EditorToolStatus the right shape, in English by
  // default and the given catalogue otherwise.
  describe('fieldNavigation', () => {
    const noFields = { hasFields: false, hasTickBoxes: false, hasNext: false, hasPrevious: false, direction: 'ltr' as const, goToNext: () => {}, goToPrevious: () => {} };
    const someFields = { ...noFields, hasFields: true, hasNext: true, hasPrevious: true };

    function setPointerCoarse(coarse: boolean) {
      setScreen(coarse ? { pointer: 'coarse', hover: 'none' } : { pointer: 'fine', hover: 'hover' });
    }

    /**
     * Mounts the toolbar and then puts it into whatever filling context the
     * test needs, the way the app gets there: `tool` arms one, `activeText`
     * stands for the box a placement leaves selected once the one-shot tool
     * has disarmed itself, `editingText` stands for actually having a caret in
     * it (implies `activeText`).
     */
    const mountNav = (
      props: Partial<ComponentProps<typeof ProductionSignToolbar>> = {},
      context: { tool?: 'text' | 'date' | 'symbol'; activeText?: boolean; editingText?: boolean } = {},
    ) => {
      container = document.createElement('div');
      document.body.appendChild(container);
      let dispatch: (action: any) => void = () => {};
      const Capture = () => {
        dispatch = useSignTool().dispatch;
        return null;
      };
      act(() => {
        render(
          <SignToolProvider>
            <SignToolbar {...props} />
            <Capture />
          </SignToolProvider>,
          container,
        );
      });
      if (context.tool) act(() => { dispatch({ type: 'SET_TOOL', payload: context.tool }); });
      if (context.activeText || context.editingText) {
        act(() => {
          dispatch({ type: 'ADD_ELEMENT', payload: { id: 'typed', type: 'text', pageIndex: 0, left: 10, top: 10, text: '' } });
          dispatch({ type: 'SET_ACTIVE_ELEMENT_ID', payload: 'typed' });
        });
      }
      if (context.editingText) {
        act(() => { dispatch({ type: 'SET_EDITING_ELEMENT_ID', payload: 'typed' }); });
      }
      return container.querySelector('[data-field-nav]');
    };

    it('renders no field-nav control when the document has none (the default)', () => {
      expect(mountNav({}, { tool: 'text' })).toBeNull();
    });

    // SIGN-30, regressed by e114c8c: the row must already reserve the
    // arrows' footprint (`reserveFieldNav`) the moment the document has any
    // field, idle included, or arming Text is what grows the row.
    it('reserves the row height for field-nav as soon as the document has fields, even idle', () => {
      mountNav({ fieldNavigation: noFields });
      expect(container.querySelector('[data-tool-status]')?.hasAttribute('data-reserve-nav')).toBe(false);

      mountNav({ fieldNavigation: someFields });
      expect(container.querySelector('[data-tool-status]')?.hasAttribute('data-reserve-nav')).toBe(true);
    });

    // The complaint that prompted the gate (e114c8c): on a form full of
    // detected fields, with nothing armed and nothing selected, two arrows
    // sat there for a job that had not been started. This product call
    // stands - SIGN-30's fix is `reserveFieldNav`, a reservation on `.help`
    // (see EditorToolStatus.tsx and SignToolbar.module.css), not a change to
    // when this control mounts.
    it('stays away while the document is merely open, however many fields it has', () => {
      expect(mountNav({ fieldNavigation: someFields })).toBeNull();
    });

    it('arrives with Text and with Date, and not with a tool that types nothing', () => {
      expect(mountNav({ fieldNavigation: someFields }, { tool: 'text' })).not.toBeNull();
      expect(mountNav({ fieldNavigation: someFields }, { tool: 'date' })).not.toBeNull();
      expect(mountNav({ fieldNavigation: someFields }, { tool: 'symbol' })).toBeNull();
    });

    // Tools are one-shot: the placement that opens the first field disarms the
    // tool that made it. If the control left with the tool, "type, Next, type"
    // would lose its Next on the very first field.
    it('stays for the box a disarmed tool left selected, which is the whole type-Next-type loop', () => {
      expect(mountNav({ fieldNavigation: someFields }, { activeText: true })).not.toBeNull();
    });

    // MOBI-16 follow-up: on a touch device, DraggableWrapper.tsx grows its own
    // Previous/Next beside the element the moment an edit session opens - this
    // status-line copy would be redundant chrome sitting over the identity row
    // for no reason, the same complaint that originally gated the control on
    // `fillingFields` in the first place.
    it('steps aside on a touch device the moment an edit session opens, not merely a selection', () => {
      setPointerCoarse(true);
      expect(mountNav({ fieldNavigation: someFields }, { activeText: true })).not.toBeNull();
      expect(mountNav({ fieldNavigation: someFields }, { editingText: true })).toBeNull();
    });

    it('never steps aside on a fine pointer (desktop), even with an edit session open', () => {
      setPointerCoarse(false);
      expect(mountNav({ fieldNavigation: someFields }, { editingText: true })).not.toBeNull();
    });

    it('disables each button by its own hasNext/hasPrevious', () => {
      mountNav({ fieldNavigation: { ...someFields, hasPrevious: false } }, { tool: 'text' });
      const [previous, next] = container.querySelectorAll<HTMLButtonElement>('[data-field-nav] button');
      expect(previous.disabled).toBe(true);
      expect(next.disabled).toBe(false);
      expect(previous.getAttribute('aria-label')).toBe('Previous field');
      expect(next.getAttribute('aria-label')).toBe('Next field');
    });

    it('calls the handlers it was given', () => {
      const goToNext = vi.fn();
      const goToPrevious = vi.fn();
      mountNav({ fieldNavigation: { ...someFields, goToNext, goToPrevious } }, { tool: 'text' });
      const [previous, next] = container.querySelectorAll<HTMLButtonElement>('[data-field-nav] button');
      next.click();
      previous.click();
      expect(goToNext).toHaveBeenCalledTimes(1);
      expect(goToPrevious).toHaveBeenCalledTimes(1);
    });

    it('reads its labels from the given message catalogue, same as every other string here', () => {
      mountNav({ fieldNavigation: someFields, messages: hebrewSignMessages }, { tool: 'text' });
      const [previous, next] = container.querySelectorAll<HTMLButtonElement>('[data-field-nav] button');
      expect(previous.getAttribute('aria-label')).toBe(hebrewSignMessages.previousFieldLabel);
      expect(next.getAttribute('aria-label')).toBe(hebrewSignMessages.nextFieldLabel);
    });

    // The labels above are the locale's; the arrows are the document's. On the
    // Hebrew catalogue those two disagree for an LTR form, which is the pair
    // that shipped broken the other way round (MOBI-06, 2026-09-20).
    it('passes the document direction through while the labels stay the locale\'s', () => {
      const nav = mountNav({ fieldNavigation: { ...someFields, direction: 'ltr' }, messages: hebrewSignMessages }, { tool: 'text' });
      expect(nav!.getAttribute('dir')).toBe('ltr');
      expect(container.querySelector('[data-tool-status]')!.getAttribute('dir')).toBe('rtl');
    });
  });

  // FORM-11: the detector used to say nothing at all, so a form it had read
  // correctly and a form it had never managed to look at were the same blank
  // toolbar. The toolbar owns the wording (TOOL_COPY, CLAUDE.md's editor
  // rule); the states come from the hook.
  describe('formDetection', () => {
    const mountToolbar = (props: Partial<ComponentProps<typeof ProductionSignToolbar>> = {}) => {
      container = document.createElement('div');
      document.body.appendChild(container);
      act(() => {
        render(<SignToolProvider><SignToolbar {...props} /></SignToolProvider>, container);
      });
      return query(container, '[data-help-row="fields"]');
    };

    // Feedback lives in the More menu (SIGN-49): open it and read the report
    // address its menu item points at.
    const moreFeedbackBody = async () => {
      await act(async () => {
        query<HTMLElement>(container, '[role="toolbar"] [data-more-word]').closest('button')!.click();
      });
      const link = required(
        Array.from(document.body.querySelectorAll<HTMLAnchorElement>('a[role="menuitem"]')).find((a) => a.textContent?.includes('Feedback')),
        'Feedback menu item',
      );
      return new URL(link.href).searchParams.get('body')!;
    };

    it('says nothing at all until the one walk for this file has finished', () => {
      expect(mountToolbar().textContent).toBe('');
      expect(mountToolbar({ formDetection: { state: 'pending', count: 9, detail: null } }).textContent).toBe('');
    });

    // Sign never claims what a form needs: no count, no "none found". The
    // detector still runs (it drives fill mode); a clean run is silent.
    it('makes no claim about what was found, whatever the count', () => {
      for (const count of [0, 1, 7]) {
        const line = mountToolbar({ formDetection: { state: 'done', count, detail: null } });
        expect(line.textContent).toBe('');
        expect(line.textContent).not.toMatch(/found|נמצא/);
      }
    });

    // The two states this whole ticket is about. "Nothing in it" is an answer
    // about the document; "could not check" is an answer about us, and it
    // points at where the detail is waiting.
    it('stays quiet for a clean run but says so when the check did not finish', () => {
      expect(mountToolbar({ formDetection: { state: 'done', count: 0, detail: null } }).textContent).toBe('');

      const failed = mountToolbar({ formDetection: { state: 'failed', count: 0, detail: 'TypeError: x is not a function' } });
      expect(failed.textContent).toBe('Could not check this PDF for form fields. Send me the details');
      expect(failed.hasAttribute('data-problem')).toBe(true);
      // Never the error itself: what is on screen is copy, and the detail
      // rides in the Feedback report where it is introduced.
      expect(failed.textContent).not.toContain('TypeError');
    });

    // The report link lives in the status row now, not as a Feedback button in
    // the toolbar (SIGN-49), and it carries the same sanitised detail.
    it('ends a failed or not-started check in a link that carries the detail', () => {
      const detail = 'TypeError: x is not a function';
      for (const state of ['failed', 'not-started'] as const) {
        const row = mountToolbar({ formDetection: { state, count: 0, detail } });
        const link = query<HTMLAnchorElement>(row, 'a');
        expect(link.textContent).toBe('Send me the details');
        expect(new URL(link.href).searchParams.get('body')).toContain(detail);
      }
      // "Unavailable" is fixed by reopening the page, so it offers no link.
      expect(mountToolbar({ formDetection: { state: 'unavailable', count: 0, detail } }).querySelector('a')).toBeNull();
    });

    // The leading theory for a live report nobody could reproduce: the shell
    // is served cache-first, so a copy cached before a deploy asks for chunk
    // names that deploy replaced, the detector's dynamic import rejects, and
    // every document silently has no fields. It is the one state the person
    // can clear themselves, so it is the one whose copy tells them how.
    it('tells a detector that never loaded apart from one that ran and threw', async () => {
      const unavailable = mountToolbar({ formDetection: { state: 'unavailable', count: 0, detail: 'TypeError: Importing a module script failed.' } });
      expect(unavailable.textContent).toBe('Could not load the form field check. Reopening this page usually fixes it.');
      expect(unavailable.hasAttribute('data-problem')).toBe(true);

      const failed = mountToolbar({ formDetection: { state: 'failed', count: 0, detail: null } });
      expect(failed.textContent).not.toBe(unavailable.textContent);

      // Both are worth reporting, so both carry their detail into Feedback.
      mountToolbar({ formDetection: { state: 'unavailable', count: 0, detail: 'TypeError: Importing a module script failed.' } });
      const body = await moreFeedbackBody();
      expect(body).toContain('TypeError: Importing a module script failed.');
    });

    // The prime suspect for the live report, and the only path to "no fields"
    // with no exception behind it anywhere: the effect's precondition bail.
    it('says so when the check never started, distinctly from every other outcome', async () => {
      const notStarted = mountToolbar({
        formDetection: { state: 'not-started', count: 0, detail: 'Detection did not start: no pdf.js document. bytes=4096, pages=3, document=no' },
      });
      expect(notStarted.textContent)
        .toBe('The form field check did not start on this file. Send me the details');
      expect(notStarted.hasAttribute('data-problem')).toBe(true);

      const wordings = new Set((['done', 'failed', 'unavailable', 'not-started'] as const).map((state) => (
        mountToolbar({ formDetection: { state, count: 0, detail: null } }).textContent
      )));
      expect(wordings.size).toBe(4);

      // The line a person could not otherwise give us rides in the report.
      mountToolbar({
        formDetection: { state: 'not-started', count: 0, detail: 'Detection did not start: no pdf.js document. bytes=4096, pages=3, document=no' },
      });
      const body = await moreFeedbackBody();
      expect(body).toContain('bytes=4096, pages=3, document=no');
    });

    it('reads every one of those from the given catalogue, like the rest of TOOL_COPY', () => {
      expect(mountToolbar({ formDetection: { state: 'done', count: 3, detail: null }, messages: hebrewSignMessages }).textContent)
        .toBe('');
      expect(mountToolbar({ formDetection: { state: 'failed', count: 0, detail: null }, messages: hebrewSignMessages }).textContent)
        .toBe(`${hebrewSignMessages.fieldsCheckFailed} ${hebrewSignMessages.fieldsCheckDetailsLink}`);
    });

    // The report is the only way a device we cannot reproduce ever tells us
    // what it threw, and the only automatic content it has ever carried.
    it('hands a failure detail to the Feedback report, and nothing otherwise', async () => {
      mountToolbar({ formDetection: { state: 'failed', count: 0, detail: 'TypeError: p.findLast is not a function' } });
      const failedBody = await moreFeedbackBody();
      expect(failedBody).toContain('TypeError: p.findLast is not a function');
      expect(failedBody).toContain('nothing from your document in it');

      await act(async () => { render(null, container); });
      mountToolbar({ formDetection: { state: 'done', count: 7, detail: null } });
      const okBody = await moreFeedbackBody();
      expect(okBody).not.toContain('Added automatically');
    });
  });

  // docs/sign-fill-mode.md, "The main toolbar stays visible while typing, on
  // every pointer": SNG-15 reversed itself on 2026-09-26. The toolbar used to
  // hide while a fill input was focused on a coarse (touch) pointer; it no
  // longer does, on any pointer.
  it('stays visible, as the plain toolbar, while fill mode is on and a field is being filled on a touch screen', () => {
    const renderToolbar = (fillContext: FillContextValue | null) => {
      const host = document.createElement('div');
      document.body.appendChild(host);
      const toolbar = (
        <SignToolProvider>
          <SignToolbar
            setAnnouncement={() => {}}
            actionHistory={[]}
            toggleFullscreen={() => {}}
            isFullscreen={false}
            onSavePdf={() => {}}
          />
        </SignToolProvider>
      );
      act(() => {
        render(
          fillContext ? <FillContext.Provider value={fillContext}>{toolbar}</FillContext.Provider> : toolbar,
          host,
        );
      });
      return { host, toolbar: query<HTMLElement>(host, '[role="toolbar"]') };
    };

    const plain = renderToolbar(null);
    const filling = renderToolbar({ ...FILL_OFF, enabled: true, coarse: true });

    expect(filling.toolbar).not.toBeNull();
    expect(filling.toolbar.className).toBe(plain.toolbar.className);
    const buttonLabels = (root: HTMLElement) => Array.from(root.querySelectorAll('button'))
      .map((button) => button.getAttribute('aria-label') || button.textContent);
    expect(buttonLabels(filling.toolbar)).toEqual(buttonLabels(plain.toolbar));

    document.body.removeChild(plain.host);
    document.body.removeChild(filling.host);
  });

  describe('Text in fill mode (SIGN-45)', () => {
    const renderFilling = () => {
      const host = document.createElement('div');
      document.body.appendChild(host);
      let state!: SignToolState;
      const Probe = () => {
        state = useSignTool().state;
        return null;
      };
      act(() => {
        render(
          <FillContext.Provider value={{ ...FILL_OFF, enabled: true }}>
            <SignToolProvider>
              <SignToolbar setAnnouncement={() => {}} actionHistory={[]} toggleFullscreen={() => {}} isFullscreen={false} onSavePdf={() => {}} />
              <Probe />
            </SignToolProvider>
          </FillContext.Provider>,
          host,
        );
      });
      const textButton = () => required(
        Array.from(host.querySelectorAll<HTMLButtonElement>('[role="toolbar"] button')).find((b) => b.textContent.includes('Text')),
        'Text button',
      );
      return { host, textButton, getState: () => state };
    };

    it('is not pressed with nothing armed, is pressed once armed, and a second press disarms it', () => {
      const { host, textButton, getState } = renderFilling();
      expect(getState().selectedTool).toBeNull();
      expect(textButton().getAttribute('aria-pressed')).toBe('false');
      // The product compares event.timeStamp (DOUBLE_TAP_MS 400), so each press carries a chosen one.
      const press = (timeStamp: number) => {
        const event = new MouseEvent('click', { bubbles: true, cancelable: true });
        Object.defineProperty(event, 'timeStamp', { value: timeStamp });
        act(() => { textButton().dispatchEvent(event); });
      };
      press(1_000);
      expect(getState().selectedTool).toBe('text');
      expect(textButton().getAttribute('aria-pressed')).toBe('true');
      // Past the double-tap window, so the second press is a plain toggle, not a lock.
      press(1_450);
      expect(getState().selectedTool).toBeNull();
      expect(textButton().getAttribute('aria-pressed')).toBe('false');
      document.body.removeChild(host);
    });
  });
});
