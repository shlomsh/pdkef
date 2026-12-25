import { render, type ComponentChildren, type ComponentProps } from 'preact';
import { act } from 'preact/test-utils';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { setScreen } from '../../../../test/support/screen.ts';
import RawTextNode from './TextNode.tsx';
import { WYSIWYG_STRING_CASES } from '../../../../test/support/fixtures/wysiwygStrings.js';
import { cssNumber } from '../../../../test/support/cssNumber.ts';
import { TextFillContext } from '../fill/FillContext.tsx';
import type { TextFillProps } from '../../lib/fill/fillTypes.ts';
import type { EditorElementPatch, TextElement } from '#editor/model/editorModel.ts';
import type { ElementNodeChange, NodeResizeStart } from '#editor-ui/nodeProps.ts';

const onChange: ElementNodeChange<TextElement> = () => {};
const onSelect = (_event: Event) => {};
const onBeginEdit = () => {};
const onResizeStart: NodeResizeStart = () => {};

type TextFixture = EditorElementPatch<TextElement> & { type?: 'text' };
type TextNodeTestProps = { element: TextFixture } & Partial<Omit<ComponentProps<typeof RawTextNode>, 'element'>>;
interface WysiwygStringCase {
  id: string;
  text: string;
  direction: 'ltr' | 'rtl';
  family: string;
  support: 'compatible' | 'fallback' | 'incompatible';
}

const wysiwygStringCases = WYSIWYG_STRING_CASES as readonly WysiwygStringCase[];

function textElement(overrides: TextFixture): TextElement {
  return { id: 'text-1', type: 'text', pageIndex: 0, left: 0, top: 0, text: '', ...overrides };
}

function TextNode({ element, ...props }: TextNodeTestProps) {
  return <RawTextNode
    element={textElement(element)}
    isActive={false}
    isEditing={false}
    onChange={onChange}
    onSelect={onSelect}
    onBeginEdit={onBeginEdit}
    onResizeStart={onResizeStart}
    pageWidthPoints={600}
    {...props}
  />;
}

function requireElement<T extends Element>(parent: ParentNode, selector: string): T {
  const element = parent.querySelector<T>(selector);
  if (!element) throw new Error(`Expected ${selector} to be rendered`);
  return element;
}

function mount(vnode: ComponentChildren): HTMLDivElement {
  const host = document.createElement('div');
  host.setAttribute('data-page-wrapper', '');
  host.getBoundingClientRect = () => new DOMRect(0, 0, 600, 800);
  document.body.appendChild(host);
  act(() => {
    render(vnode, host);
  });
  return host;
}

describe('TextNode component', () => {
  let host = document.createElement('div');

  afterEach(() => {
    if (host.isConnected) {
      act(() => render(null, host));
      document.body.removeChild(host);
    }
  });

  it('renders correctly with given text, color, and default font details', () => {
    const element: TextFixture = {
      text: 'Hello Preact',
      color: '#ff0000',
      fontSize: 16,
      fontFamily: 'Arimo',
      fontWeight: 'bold',
      fontStyle: 'italic'
    };

    host = mount(
      <TextNode
        element={element}
        isActive={true}
        onChange={() => {}}
        onSelect={() => {}}
        onResizeStart={() => {}}
        pageWidthPoints={600}
      />
    );

    const textarea = requireElement<HTMLTextAreaElement>(host, 'textarea');
    expect(textarea).not.toBeNull();
    expect(textarea.value).toBe('Hello Preact');
    
    // Check that styles are applied. JSDOM parses hex/color styles into standard properties
    expect(textarea.style.color).toBe('rgb(255, 0, 0)');
    expect(textarea.style.fontSize).toBe('16px'); // scale is 1
    expect(textarea.style.fontFamily).toBe('Arimo');
    expect(textarea.style.fontWeight).toBe('bold');
    expect(textarea.style.fontStyle).toBe('italic');
  });

  it('triggers onChange when typing in textarea', () => {
    const element: TextFixture = { text: 'Initial text', fontSize: 12 };
    const onChange = vi.fn();

    host = mount(
      <TextNode
        element={element}
        isActive={true}
        onChange={onChange}
        onSelect={() => {}}
        onResizeStart={() => {}}
        pageWidthPoints={600}
      />
    );

    const textarea = requireElement<HTMLTextAreaElement>(host, 'textarea');
    act(() => {
      textarea.value = 'User typed this';
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({ text: 'User typed this' });
  });

  it('quietly chooses a compatible font when a fresh field receives Hebrew', () => {
    // A new field can inherit the last-used family, but it is still not an
    // explicit choice for this text. Sacramento makes the substitution visible
    // in the patch, unlike the default Arimo which already covers Hebrew.
    const element: TextFixture = { type: 'text', text: '', fontFamily: 'Sacramento', fontFamilyExplicit: false, fontSize: 12 };
    const onChange = vi.fn();
    host = mount(
      <TextNode
        element={element}
        isActive={true}
        isEditing={true}
        onChange={onChange}
        onSelect={() => {}}
        onBeginEdit={() => {}}
        onResizeStart={() => {}}
        pageWidthPoints={600}
      />,
    );

    const textarea = requireElement<HTMLTextAreaElement>(host, 'textarea');
    act(() => {
      textarea.value = 'שלומי';
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });

    expect(onChange).toHaveBeenCalledWith({ text: 'שלומי', fontFamily: 'Gveret Levin' });
  });

  it('keeps an explicitly chosen incompatible font so its fallback remains explainable', () => {
    const element: TextFixture = { type: 'text', text: '', fontFamily: 'Sacramento', fontFamilyExplicit: true, fontSize: 12 };
    const onChange = vi.fn();
    host = mount(
      <TextNode
        element={element}
        isActive={true}
        isEditing={true}
        onChange={onChange}
        onSelect={() => {}}
        onBeginEdit={() => {}}
        onResizeStart={() => {}}
        pageWidthPoints={600}
      />,
    );

    const textarea = requireElement<HTMLTextAreaElement>(host, 'textarea');
    act(() => {
      textarea.value = 'שלומי';
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });

    expect(onChange).toHaveBeenCalledWith({ text: 'שלומי' });
  });

  it('derives direction from typed text; an empty box keeps its seeded direction (SIGN-34)', () => {
    const renderNode = (text: string): HTMLTextAreaElement => {
      act(() => {
        render(
          <TextNode
            element={{ text, textDirection: 'rtl', fontSize: 12 }}
            isActive={true}
            isEditing={true}
            onChange={() => {}}
            onSelect={() => {}}
            onResizeStart={() => {}}
            pageWidthPoints={600}
          />,
          host
        );
      });
      return requireElement<HTMLTextAreaElement>(host, 'textarea');
    };

    host = mount(<div />);
    expect(renderNode('').dir).toBe('rtl');
    expect(renderNode('مرحبا').dir).toBe('rtl');
    expect(renderNode('27/05/2008').dir).toBe('ltr');
  });

  it.each(wysiwygStringCases.map(({ id, text, direction, family, support }) => [id, text, direction, family, support === 'incompatible' ? 'true' : null] as const))(
    '%s: renders the supplied string with editor/export direction and font agreement',
    (_id, text, direction, family, ariaInvalid) => {
      host = mount(
        <TextNode
          element={{ type: 'text', text, fontFamily: 'Arimo', fontSize: 16 }}
          isActive={false}
          isEditing={false}
          onChange={() => {}}
          onSelect={() => {}}
          onBeginEdit={() => {}}
          onResizeStart={() => {}}
          pageWidthPoints={600}
        />,
      );

      const input = requireElement<HTMLTextAreaElement>(host, '[data-editor-text-input]');
      const measure = requireElement<HTMLDivElement>(host, '[data-editor-text-measure]');
      expect(input.value).toBe(text);
      expect(input.dir).toBe(direction);
      expect(measure.dir).toBe(direction);
      expect(input.style.fontFamily.replace(/"/g, '')).toBe(family);
      expect(measure.style.fontFamily.replace(/"/g, '')).toBe(family);
      expect(input.getAttribute('aria-invalid')).toBe(ariaInvalid);
    },
  );

  it('triggers onSelect when textarea receives focus', () => {
    const element: TextFixture = { text: 'Focus test', fontSize: 12 };
    const onSelect = vi.fn();

    host = mount(
      <TextNode
        element={element}
        isActive={false}
        onChange={() => {}}
        onSelect={onSelect}
        onResizeStart={() => {}}
        pageWidthPoints={600}
      />
    );

    const textarea = requireElement<HTMLTextAreaElement>(host, 'textarea');
    act(() => {
      textarea.focus();
    });

    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('takes the caret when an edit session is open, with the cursor at the end', () => {
    const element: TextFixture = { text: 'Hello', fontSize: 12 };
    host = mount(
      <TextNode
        element={element}
        isActive={true}
        isEditing={true}
        onChange={vi.fn()}
        onSelect={() => {}}
        onResizeStart={() => {}}
        pageWidthPoints={600}
      />
    );

    const textarea = requireElement<HTMLTextAreaElement>(host, 'textarea');
    expect(document.activeElement).toBe(textarea);
    expect(textarea.selectionStart).toBe(5);
    expect(textarea.selectionEnd).toBe(5);
    expect(textarea.readOnly).toBe(false);
  });

  it('updates local feedback immediately as text is corrected, without replacing the input or losing its caret', () => {
    const element: TextFixture = { type: 'text', fontFamily: 'Assistant', text: 'שלום Hello مرحبا', fontSize: 12 };
    const show = (changes: TextFixture = {}, active = true) => <TextNode
      element={{ ...element, ...changes }} isActive={active} isEditing={active}
      onChange={() => {}} onSelect={() => {}} onBeginEdit={() => {}}
      onResizeStart={() => {}} pageWidthPoints={600}
    />;
    host = mount(show());
    const input = requireElement<HTMLTextAreaElement>(host, 'textarea');
    const notice = requireElement<HTMLElement>(host, '[data-editor-font-notice]');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(notice.textContent).toContain('separate text boxes');
    expect(notice.textContent).toContain('Assistant');
    expect(notice.textContent).toContain('Vazirmatn');
    expect(document.activeElement).toBe(input);
    // The browser applies an edit before the parent's controlled render.
    input.value = 'שלום Hello';
    input.setSelectionRange(3, 3);

    act(() => render(show({ text: 'שלום Hello' }), host));
    expect(host.querySelector('textarea')).toBe(input);
    expect(input.hasAttribute('aria-invalid')).toBe(false);
    expect(host.querySelector('[data-editor-font-notice]')).toBeNull();
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(3);

    act(() => render(show({ text: 'Hello مرحبا' }), host));
    expect(input.style.fontFamily).toContain('Vazirmatn');
    expect(requireElement<HTMLElement>(host, '[data-editor-font-notice]').textContent)
      .toBe('A fallback font is in use for this text. Choose another font in the font menu.');
    expect(input.hasAttribute('aria-invalid')).toBe(false);
  });

  it('keeps an actionable marker on an unselected incompatible box', () => {
    const onBeginEdit = vi.fn();
    host = mount(<TextNode
      element={{ text: 'שלום مرحبا', fontFamily: 'Arimo' }} isActive={false} isEditing={false}
      onChange={() => {}} onSelect={() => {}} onBeginEdit={onBeginEdit}
      onResizeStart={() => {}} pageWidthPoints={600}
    />);
    const notice = requireElement<HTMLElement>(host, '[data-editor-font-notice]');
    const button = requireElement<HTMLButtonElement>(notice, 'button');
    expect(button.textContent).toBe('');
    expect(button.getAttribute('aria-label')).toContain('Select for font suggestions');
    expect(notice.getAttribute('data-editor-font-marker-side')).toBe('left');
    act(() => button.click());
    expect(onBeginEdit).toHaveBeenCalledOnce();
  });

  it('puts the inactive marker at the bottom end for both text directions', () => {
    const show = (element: TextFixture) => <TextNode
      element={element} isActive={false} isEditing={false}
      onChange={() => {}} onSelect={() => {}} onBeginEdit={() => {}}
      onResizeStart={() => {}} pageWidthPoints={600}
    />;
    host = mount(show({ text: 'Hello 😀', fontFamily: 'Arimo' }));
    expect(requireElement<HTMLElement>(host, '[data-editor-font-marker-side]').getAttribute('data-editor-font-marker-side')).toBe('right');

    act(() => render(show({ text: 'שלום مرحبا', fontFamily: 'Arimo' }), host));
    expect(requireElement<HTMLElement>(host, '[data-editor-font-marker-side]').getAttribute('data-editor-font-marker-side')).toBe('left');
  });

  it('stays inert while selected but not editing, so the click selects instead of typing', () => {
    const element: TextFixture = { text: 'Hello', fontSize: 12 };
    host = mount(
      <TextNode
        element={element}
        isActive={true}
        isEditing={false}
        onChange={vi.fn()}
        onSelect={() => {}}
        onResizeStart={() => {}}
        pageWidthPoints={600}
      />
    );

    const textarea = requireElement<HTMLTextAreaElement>(host, 'textarea');
    expect(document.activeElement).not.toBe(textarea);
    expect(textarea.readOnly).toBe(true);
    expect(textarea.getAttribute('tabindex')).toBe('-1');
  });

  it('opens an edit session on double click', () => {
    const onBeginEdit = vi.fn();
    host = mount(
      <TextNode
        element={{ text: 'Hello', fontSize: 12 }}
        isActive={true}
        isEditing={false}
        onChange={vi.fn()}
        onSelect={() => {}}
        onBeginEdit={onBeginEdit}
        onResizeStart={() => {}}
        pageWidthPoints={600}
      />
    );

    act(() => {
      requireElement<HTMLElement>(host, '[data-editor-text-display]')
        .dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });

    expect(onBeginEdit).toHaveBeenCalledTimes(1);
  });

  it('focuses textarea when style properties change while a toolbar element is focused', () => {
    const element: TextFixture = { text: 'Style focus', fontSize: 12, color: '#000000' };
    const onChange = vi.fn();

    host = mount(
      <TextNode
        element={element}
        isActive={true}
        isEditing={true}
        onChange={onChange}
        onSelect={() => {}}
        onResizeStart={() => {}}
        pageWidthPoints={600}
      />
    );

    const textarea = requireElement<HTMLTextAreaElement>(host, 'textarea');

    // Create a mock toolbar element and focus it
    const toolbar = document.createElement('div');
    toolbar.setAttribute('data-editor-actions', '');
    const button = document.createElement('button');
    toolbar.appendChild(button);
    host.appendChild(toolbar);
    button.focus();
    expect(document.activeElement).toBe(button);
    
    // Now trigger a re-render with a different style (color change)
    act(() => {
      render(
        <TextNode
          element={{ ...element, color: '#ff0000' }}
          isActive={true}
          isEditing={true}
          onChange={onChange}
          onSelect={() => {}}
          onResizeStart={() => {}}
          pageWidthPoints={600}
        />,
        host
      );
    });
    
    // Verify it automatically refocused due to the style change
    expect(document.activeElement).toBe(textarea);
    
    // Clean up
    host.removeChild(toolbar);
  });

  // The editor must render the family the exporter will embed. If it renders
  // the picked family instead, the browser silently patches in a system font
  // for the missing glyphs and the screen stops matching the downloaded PDF.
  it('renders Hebrew in the substituted font when the picked font has no Hebrew glyphs', () => {
    host = mount(
      <TextNode
        element={{ text: '\u05e9\u05dc\u05d5\u05de\u05d9', fontFamily: 'Caveat', fontSize: 16 }}
        isActive={false}
        onChange={() => {}}
        onSelect={() => {}}
        onResizeStart={() => {}}
        pageWidthPoints={600}
      />
    );

    // jsdom serializes a multi-word family with quotes, hence the strip.
    const unquote = (node: HTMLElement) => node.style.fontFamily.replace(/"/g, '');
    expect(unquote(requireElement<HTMLTextAreaElement>(host, '[data-editor-text-input]'))).toBe('Gveret Levin');
    expect(unquote(requireElement<HTMLDivElement>(host, '[data-editor-text-measure]'))).toBe('Gveret Levin');
  });

  it('keeps the picked font for Latin text in that same font', () => {
    host = mount(
      <TextNode
        element={{ text: 'Shlomi', fontFamily: 'Caveat', fontSize: 16 }}
        isActive={false}
        onChange={() => {}}
        onSelect={() => {}}
        onResizeStart={() => {}}
        pageWidthPoints={600}
      />
    );

    expect(requireElement<HTMLTextAreaElement>(host, '[data-editor-text-input]').style.fontFamily).toBe('Caveat');
  });

  // MOBI-16 follow-up: a text box's corner (font size, MOBI-12) and side
  // (comb span) resize handles used to be a fixed 10px/-4px regardless of
  // the box's own height, so a short single-line field packed three of them
  // into a few px of vertical space and they rendered as one overlapping
  // blob (reported live, twice, on the practice form). TextNode.tsx's own
  // job is only the measurement - it hands `[data-editor-text] .resizer` in
  // EditorElement.module.css one raw value, `--half-height`, and that CSS
  // does the actual shrink-and-separate arithmetic (`clamp()`/`max()`) that
  // guarantees the handles never overlap, however short the box gets. jsdom
  // has no CSS engine to evaluate that arithmetic (editor.md: "these need a
  // real browser... jsdom can only assert middleware config and committed
  // state") - `--half-height` reaching the DOM correctly is what a unit
  // test here can prove; a real rendered non-overlap check is
  // resizer-handle-spacing.spec.js (MOBI-19).
  describe('passes its measured box height to the resize handles', () => {
    let originalGetBoundingClientRect: typeof Element.prototype.getBoundingClientRect;
    let mockDisplayHeight = 0;

    beforeEach(() => {
      originalGetBoundingClientRect = Element.prototype.getBoundingClientRect;
      Element.prototype.getBoundingClientRect = function (this: Element) {
        if (this.hasAttribute('data-editor-text-display')) return new DOMRect(0, 0, 100, mockDisplayHeight);
        return originalGetBoundingClientRect.call(this);
      };
    });

    afterEach(() => {
      Element.prototype.getBoundingClientRect = originalGetBoundingClientRect;
    });

    const halfHeightOf = (h: HTMLElement) =>
      requireElement<HTMLElement>(h, '[data-editor-resizer="left"]').style.getPropertyValue('--half-height');

    it('halves the measured box height for a short single-line field', () => {
      mockDisplayHeight = 16;
      host = mount(
        <TextNode element={{ text: 'Hi', fontSize: 12 }} isActive onChange={() => {}} onSelect={() => {}} onResizeStart={() => {}} pageWidthPoints={600} />
      );
      expect(halfHeightOf(host)).toBe('8px');
    });

    it('halves the measured box height for a normal or multi-line box too', () => {
      mockDisplayHeight = 40;
      host = mount(
        <TextNode element={{ text: 'Hi', fontSize: 24 }} isActive onChange={() => {}} onSelect={() => {}} onResizeStart={() => {}} pageWidthPoints={600} />
      );
      expect(halfHeightOf(host)).toBe('20px');
    });

    it('updates every resize handle, not just one', () => {
      mockDisplayHeight = 16;
      host = mount(
        <TextNode element={{ text: 'Hi', fontSize: 12 }} isActive onChange={() => {}} onSelect={() => {}} onResizeStart={() => {}} pageWidthPoints={600} />
      );
      const handles = [...host.querySelectorAll<HTMLElement>('[data-editor-resizer]')];
      expect(handles.length).toBeGreaterThan(0);
      for (const handle of handles) {
        expect(handle.style.getPropertyValue('--half-height')).toBe('8px');
      }
    });
  });

  describe('comb layout', () => {
    const renderComb = (element: TextFixture, isActive = true) => mount(
      <TextNode
        element={{ type: 'text', fontSize: 16, width: 40, ...element }}
        isActive={isActive}
        onChange={() => {}}
        onSelect={() => {}}
        onResizeStart={() => {}}
        pageWidthPoints={600}
      />
    );

    it('places one character per cell at the cell centre', () => {
      host = renderComb({ text: '270' });
      const cells = [...host.querySelectorAll<HTMLElement>('[data-text-part="comb-cell"]')];
      expect(cells.map((cell) => cell.textContent)).toEqual(['2', '7', '0']);
      // Centres, not edges: 1/6, 3/6, 5/6 of the span.
      expect(cells.map((cell) => cell.style.left)).toEqual([
        `${cssNumber((1 / 6) * 100)}%`, '50%', `${cssNumber((5 / 6) * 100)}%`,
      ]);
    });

    it('shows the alignment guides only while selected, so they stay an editing aid', () => {
      host = renderComb({ text: '270' });
      expect(host.querySelectorAll('[data-text-part="comb-guide"]')).toHaveLength(2);
      document.body.removeChild(host);

      host = renderComb({ text: '270' }, false);
      expect(host.querySelectorAll('[data-text-part="comb-guide"]')).toHaveLength(0);
    });

    it('renders blank cells for a field with boxes left empty', () => {
      host = renderComb({ text: '27', combCells: 5 });
      expect([...host.querySelectorAll('[data-text-part="comb-cell"]')].map((c) => c.textContent))
        .toEqual(['2', '7', '', '', '']);
    });

    it('hides the textarea’s own text and its own caret, since the cells (and their own caret) are what you see', () => {
      host = renderComb({ text: '270', color: '#112233' });
      const input = requireElement<HTMLTextAreaElement>(host, '[data-editor-text-input]');
      expect(input.style.color).toBe('transparent');
      // No inline caretColor any more: the native caret is hidden by the
      // static .text-display[data-comb="on"] .text-input rule instead,
      // because it sits at the unspaced text position, not the cell
      // boundary the next character lands at (CombCells' own caret does).
      expect(input.style.caretColor).toBe('');
    });

    it('draws a comb caret at the textarea’s own selectionStart while editing', () => {
      host = mount(
        <TextNode
          element={{ text: '270', width: 40 }}
          isEditing
          onChange={() => {}}
        />
      );
      const input = requireElement<HTMLTextAreaElement>(host, '[data-editor-text-input]');

      act(() => {
        input.focus();
        input.selectionStart = 2;
        input.dispatchEvent(new Event('select', { bubbles: true }));
      });

      const caret = requireElement<HTMLSpanElement>(host, '[data-text-part="comb-caret"]');
      // Boundary between cell 1 and cell 2 of 3, same math as the guide lines.
      expect(caret.style.left).toBe(`${cssNumber((2.5 / 3) * 100)}%`); // the centre of cell 2

      act(() => {
        input.blur();
      });
      expect(host.querySelector('[data-text-part="comb-caret"]')).toBeNull();
    });

    it('mirrors cell position for RTL content, so the first character typed lands nearest the right edge', () => {
      // Hebrew has a strong RTL character, so direction auto-detects without
      // needing textDirection set (see textDirection.js).
      host = renderComb({ text: 'שלום' });
      const cells = [...host.querySelectorAll<HTMLElement>('[data-text-part="comb-cell"]')];
      // Array order (and so which character is "first") is unchanged - only
      // *where* each index renders mirrors. LTR would be 1/8, 3/8, 5/8, 7/8;
      // RTL is that reversed, so the first character ('ש') ends up at 7/8
      // (nearest the right edge), not 1/8.
      expect(cells.map((cell) => cell.textContent)).toEqual(['ש', 'ל', 'ו', 'ם']);
      expect(cells.map((cell) => cell.style.left)).toEqual([
        `${(7 / 8) * 100}%`, `${(5 / 8) * 100}%`, `${(3 / 8) * 100}%`, `${(1 / 8) * 100}%`,
      ]);
    });

    it('leaves a plain text box completely alone', () => {
      host = mount(
        <TextNode
          element={{ type: 'text', text: '270', fontSize: 16 }}
          isActive
          onChange={() => {}}
          onSelect={() => {}}
          onResizeStart={() => {}}
          pageWidthPoints={600}
        />
      );
      expect(host.querySelector('[data-editor-text-comb]')).toBeNull();
      expect(requireElement<HTMLTextAreaElement>(host, '[data-editor-text-input]').style.color).toBe('rgb(0, 0, 0)');
    });
  });
});

// SNG-15: fill mode's per-element props travel by TextFillContext, never by a
// renderer prop (docs/sign-fill-mode.md, "the seams between the pieces").
// TextNode reads it with useTextFill() and, when it is set, turns the
// textarea into a real fill input - focusable and writable with no edit
// session open, so iOS's own keyboard arrows can stop on it. Every test here
// renders with isEditing false: the point is that fill mode needs no edit
// session at all, unlike production's own inert-until-editing textarea.
describe('TextNode fill mode (SNG-15)', () => {
  let host = document.createElement('div');

  afterEach(() => {
    if (host.isConnected) {
      act(() => render(null, host));
      document.body.removeChild(host);
    }
  });

  function fillProps(overrides: Partial<TextFillProps> = {}): TextFillProps {
    return { fillKey: 'el:text-1', enterKeyHint: 'next', onEnter: vi.fn(), onBack: () => false, ...overrides };
  }

  function mountFilled(fill: TextFillProps | null, element: TextFixture = { text: 'Hello', fontSize: 12 }, onSelect = vi.fn()) {
    return mount(
      <TextFillContext.Provider value={fill}>
        <TextNode
          element={element}
          isActive={false}
          isEditing={false}
          onChange={() => {}}
          onSelect={onSelect}
          onBeginEdit={() => {}}
          onResizeStart={() => {}}
          pageWidthPoints={600}
        />
      </TextFillContext.Provider>,
    );
  }

  it('does not take focus back from the stop a fast second hop already reached (PDK-122: the page froze)', () => {
    const next = document.createElement('input');
    next.setAttribute('data-fill-input', '');
    document.body.appendChild(next);
    next.focus();
    host = mount(
      <TextFillContext.Provider value={fillProps()}>
        <TextNode element={{ text: 'Hello', fontSize: 12 }} isActive isEditing onChange={() => {}} onSelect={() => {}}
          onBeginEdit={() => {}} onResizeStart={() => {}} pageWidthPoints={600} />
      </TextFillContext.Provider>,
    );
    expect(document.activeElement).toBe(next);
    next.remove();
  });

  it('leaves focus on Download when a fast Tab from the last field already reached it (PDK-122)', () => {
    const download = document.createElement('button');
    document.body.appendChild(download);
    download.focus();
    host = mount(
      <TextFillContext.Provider value={fillProps()}>
        <TextNode element={{ text: 'Hello', fontSize: 12 }} isActive isEditing onChange={() => {}} onSelect={() => {}}
          onBeginEdit={() => {}} onResizeStart={() => {}} pageWidthPoints={600} />
      </TextFillContext.Provider>,
    );
    expect(document.activeElement).toBe(download);
    download.remove();
  });

  it('turns the textarea into a real fill input, with no edit session open', () => {
    const fill = fillProps({ fillKey: 'el:text-7', enterKeyHint: 'done' });
    host = mountFilled(fill);
    const textarea = requireElement<HTMLTextAreaElement>(host, 'textarea');

    expect(textarea.readOnly).toBe(false);
    expect(textarea.tabIndex).toBe(0);
    expect(textarea.getAttribute('data-fill-input')).toBe('');
    expect(textarea.getAttribute('data-fill-key')).toBe('el:text-7');
    expect(textarea.getAttribute('enterkeyhint')).toBe('done');
    // autocorrect is the boolean `false`, not the string "off" (see the
    // WebKit boolean-IDL-property test below): jsdom has no `autocorrect`
    // DOM property, so Preact falls back to the attribute path, and a
    // boolean `false` value there removes the attribute rather than
    // writing it.
    expect(textarea.hasAttribute('autocorrect')).toBe(false);
  });

  it('sets the real boolean false on WebKit, where autocorrect is a boolean IDL property, not the truthy string "off"', () => {
    // Same bug as FieldSlot's fill input: WebKit's HTMLElement.autocorrect
    // is a boolean IDL property reflecting the "on"/"off" content
    // attribute, so Preact writing the string "off" as a DOM property
    // turns autocorrect ON (ToBoolean("off") === true). jsdom has no such
    // property, so this stub reproduces it for the duration of the test.
    // Fails before the fix (autocorrect === true from the old string),
    // passes after (the real `false`).
    Object.defineProperty(HTMLTextAreaElement.prototype, 'autocorrect', {
      configurable: true,
      get() {
        return this.getAttribute('autocorrect') !== 'off';
      },
      set(v) {
        this.setAttribute('autocorrect', v ? 'on' : 'off');
      },
    });
    try {
      const fill = fillProps({ fillKey: 'el:text-7', enterKeyHint: 'done' });
      host = mountFilled(fill);
      const textarea = requireElement<HTMLTextAreaElement>(host, 'textarea');

      expect(textarea.autocorrect).toBe(false);
    } finally {
      delete (HTMLTextAreaElement.prototype as { autocorrect?: unknown }).autocorrect;
    }
  });

  it('calls onEnter and prevents default on a plain Enter', () => {
    const onEnter = vi.fn();
    host = mountFilled(fillProps({ onEnter }));
    const textarea = requireElement<HTMLTextAreaElement>(host, 'textarea');

    const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    act(() => { textarea.dispatchEvent(event); });

    expect(onEnter).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it('leaves Shift+Enter alone, so a filled field can still start a new line', () => {
    const onEnter = vi.fn();
    host = mountFilled(fillProps({ onEnter }));
    const textarea = requireElement<HTMLTextAreaElement>(host, 'textarea');

    const event = new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true });
    act(() => { textarea.dispatchEvent(event); });

    expect(onEnter).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it('leaves Enter alone mid-composition, so an IME commit is not read as a field move', () => {
    const onEnter = vi.fn();
    host = mountFilled(fillProps({ onEnter }));
    const textarea = requireElement<HTMLTextAreaElement>(host, 'textarea');

    const event = new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true });
    act(() => { textarea.dispatchEvent(event); });

    expect(onEnter).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it('does not call onSelect on focus, since useFillFocus drives selection in fill mode', () => {
    const onSelect = vi.fn();
    host = mountFilled(fillProps(), { text: 'Hello', fontSize: 12 }, onSelect);
    const textarea = requireElement<HTMLTextAreaElement>(host, 'textarea');

    act(() => { textarea.focus(); });

    expect(document.activeElement).toBe(textarea);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('stays exactly as today - inert, and onSelect on focus - when no provider supplies fill props', () => {
    const onSelect = vi.fn();
    host = mountFilled(null, { text: 'Hello', fontSize: 12 }, onSelect);
    const textarea = requireElement<HTMLTextAreaElement>(host, 'textarea');

    expect(textarea.readOnly).toBe(true);
    expect(textarea.tabIndex).toBe(-1);
    expect(textarea.hasAttribute('data-fill-input')).toBe(false);
    expect(textarea.hasAttribute('data-fill-key')).toBe(false);
    expect(textarea.hasAttribute('enterkeyhint')).toBe(false);
    expect(textarea.hasAttribute('autocorrect')).toBe(false);

    act(() => { textarea.focus(); });
    expect(onSelect).toHaveBeenCalledTimes(1);
  });
});

// QUAL-44: two cases that used to need a real browser. Neither asks about
// layout, only about what the node renders for a given element and pointer.
describe('TextNode on a detected cell, and its closed placeholder', () => {
  let host = document.createElement('div');

  function installPointer(coarse: boolean) {
    setScreen(coarse ? { pointer: 'coarse', hover: 'none' } : { pointer: 'fine', hover: 'hover' });
  }

  afterEach(() => {
    if (host.isConnected) {
      act(() => render(null, host));
      document.body.removeChild(host);
    }
  });

  // A box snapped to a blank printed cell carries the cell's span (minWidth)
  // and no `width`: `width` is what makes a comb, so this one stays plain text.
  it('is still plain text, not a comb: no per-character cells appear on a spanned cell box', () => {
    host = mount(
      <TextNode
        element={{ text: 'Shlomi Shemesh', fontSize: 12, minWidth: 20.87 }}
        isActive
        onChange={() => {}}
      />
    );
    expect(host.querySelectorAll('[data-text-part="comb-cell"]')).toHaveLength(0);
    expect(requireElement(host, '[data-editor-text-display]').getAttribute('data-span')).toBe('field');
  });

  it('never tells a phone user to double-click: the closed empty box says "Tap to type"', () => {
    installPointer(true);
    host = mount(<TextNode element={{ text: '', fontSize: 12 }} />);
    const placeholder = requireElement<HTMLTextAreaElement>(host, 'textarea').getAttribute('placeholder') ?? '';
    expect(placeholder).toBe('Tap to type');
    expect(placeholder.toLowerCase()).not.toContain('double');
  });

  it('keeps "Double-click to edit" for a mouse', () => {
    installPointer(false);
    host = mount(<TextNode element={{ text: '', fontSize: 12 }} />);
    expect(requireElement<HTMLTextAreaElement>(host, 'textarea').getAttribute('placeholder')).toBe('Double-click to edit');
  });
});
