import { describe, expect, it } from 'vitest';
import { createElementRenderers } from './renderers.ts';

// createElementRenderers() replaced a static import of the Preact node
// components (ARCH-19: the editor core may not import a tool). This guards
// both ends of that contract: a render for a type whose component was not
// supplied is a clear error, not a silent blank, and a render for a supplied
// type returns that component's vnode. Each factory call is independent, so
// one call's components can never leak into another's "no component" case.
describe('registry/renderers createElementRenderers', () => {
  it('throws a clear error when a registerable type has no supplied component', () => {
    const renderers = createElementRenderers({});
    expect(() => renderers.text({
      element: { id: '1', type: 'text', pageIndex: 0, left: 0, top: 0, text: '' } as any,
      onChange: () => {},
      onSelect: () => {},
      pageWidthPoints: 600,
    })).toThrow(/No renderer registered for element type "text"/);
  });

  it('renders the supplied component for a registerable type', () => {
    function FakeTextNode() { return null; }
    const renderers = createElementRenderers({ text: FakeTextNode as any });
    const vnode = renderers.text({
      element: { id: '1', type: 'text', pageIndex: 0, left: 0, top: 0, text: '' } as any,
      onChange: () => {},
      onSelect: () => {},
      pageWidthPoints: 600,
    }) as any;
    expect(vnode.type).toBe(FakeTextNode);
    expect(vnode.props.element.id).toBe('1');
  });

  it('never requires a supplied component for blackout, or for whiteout targeting redact', () => {
    const renderers = createElementRenderers({});
    expect(() => renderers.blackout({
      element: { id: '1', type: 'blackout', pageIndex: 0, left: 0, top: 0, width: 10, height: 10 } as any,
      onChange: () => {},
      onSelect: () => {},
      pageWidthPoints: 600,
    })).not.toThrow();
    expect(() => renderers.whiteout({
      element: { id: '1', type: 'whiteout', pageIndex: 0, left: 0, top: 0, width: 10, height: 10 } as any,
      onChange: () => {},
      onSelect: () => {},
      pageWidthPoints: 600,
      renderTarget: 'redact',
    })).not.toThrow();
  });

  it('still throws for whiteout when it is not targeting redact and no component was supplied', () => {
    const renderers = createElementRenderers({});
    expect(() => renderers.whiteout({
      element: { id: '1', type: 'whiteout', pageIndex: 0, left: 0, top: 0, width: 10, height: 10 } as any,
      onChange: () => {},
      onSelect: () => {},
      pageWidthPoints: 600,
    })).toThrow(/No renderer registered for element type "whiteout"/);
  });

  it('renders a whiteout stroke as a round-capped SVG path in its color, with no supplied component', () => {
    const renderers = createElementRenderers({});
    const base = { id: 's', pageIndex: 0, left: 10, top: 10, width: 20, height: 10, points: [[15, 15], [25, 15]], sizePt: 12 };
    const white = renderers.whiteoutStroke({
      element: { ...base, type: 'whiteoutStroke', color: '#e5e5e5' } as any,
      onChange: () => {}, onSelect: () => {}, pageWidthPoints: 600, pageHeightPoints: 800,
    }) as any;
    expect(white.type).toBe('svg');
    const path = white.props.children;
    expect(path.props).toMatchObject({ stroke: '#e5e5e5', 'stroke-width': 12, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
    expect(path.props.d).toMatch(/^M [\d.]+ [\d.]+ L /);
  });

  // Painting a blur in the core would mean blurring the page itself, and a blur of the words can be read back.
  it.each(['blur', 'blurStroke'] as const)('leaves a %s to the component Redact supplies', (type) => {
    const Painter = () => null;
    const context = { element: { id: 'b', type } as any, onChange: () => {}, onSelect: () => {}, pageWidthPoints: 600 };
    const drawn = createElementRenderers({ [type]: Painter })[type](context) as any;
    expect(drawn.type).toBe(Painter);
    expect(drawn.props).toMatchObject({ element: { id: 'b' }, pageWidthPoints: 600 });
    expect(() => createElementRenderers({})[type](context)).toThrow(/No renderer registered/);
  });
});
