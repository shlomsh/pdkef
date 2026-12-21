// @vitest-environment jsdom
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import useLinkedBoxes, { type UseLinkedBoxesResult } from './useLinkedBoxes.ts';
import type { LinkedElement } from '../lib/links.ts';

type Box = LinkedElement & { colorMode?: string };

const box = (id: string, pageIndex: number, extra: Partial<Box> = {}): Box => ({
  id, pageIndex, type: 'whiteout', left: 1, top: 2, width: 10, height: 5, color: '#ffffff', colorMode: 'auto', ...extra,
});
const derive = (el: Box, c: Partial<Box>): Partial<Box> => ('left' in c ? { color: `#00000${el.pageIndex}` } : {});

describe('useLinkedBoxes: derive', () => {
  let container: HTMLDivElement;
  afterEach(() => { act(() => { render(null, container); }); container.remove(); });

  function mount(elements: Box[], withDerive = true) {
    container = document.createElement('div');
    let tool!: UseLinkedBoxesResult<Box>;
    const commands = { add: vi.fn(), update: vi.fn(), remove: vi.fn() };
    let n = 0;
    function Harness() {
      tool = useLinkedBoxes<Box>({
        elements, numPages: 3, uniqueId: () => `new-${++n}`, commands, select: () => {},
        ...(withDerive ? { derive } : {}),
      });
      return null;
    }
    act(() => { render(h(Harness, {}), container); });
    return { tool, commands };
  }
  const pair = () => [box('a', 0, { repeatGroupId: 'g' }), box('b', 1, { repeatGroupId: 'g' })];

  it('adds the derived colour to every box an edit reaches and names the primary change', () => {
    const { tool, commands } = mount(pair());
    act(() => { tool.updateElement('a', { left: 10 }); });
    expect(commands.update).toHaveBeenCalledWith(
      'a',
      [
        { id: 'a', changes: { left: 10, color: '#000000' } },
        { id: 'b', changes: { left: 10, color: '#000001' } },
      ],
      { primary: { left: 10 } },
    );
  });

  it('passes no options when derive adds nothing', () => {
    const { tool, commands } = mount(pair());
    act(() => { tool.updateElement('a', { strength: 0.5 }); });
    expect(commands.update.mock.calls[0]).toHaveLength(2);
  });

  it('gives each duplicate its own derived colour', () => {
    const { tool, commands } = mount(pair());
    act(() => { tool.duplicateElement('a'); });
    const [additions] = commands.add.mock.calls[0];
    expect(additions.map((a: Box) => a.color)).toEqual(['#000000', '#000001']);
  });

  it('gives each Every page copy the colour of its own page', () => {
    const { tool, commands } = mount([box('a', 0)]);
    act(() => { tool.repeatOnEveryPage('a'); });
    const [additions] = commands.add.mock.calls[0];
    expect(additions.map((a: Box) => [a.pageIndex, a.color])).toEqual([[1, '#000001'], [2, '#000002']]);
  });

  it('leaves today\'s calls unchanged without derive', () => {
    const { tool, commands } = mount(pair(), false);
    act(() => { tool.updateElement('a', { left: 10 }); });
    expect(commands.update).toHaveBeenCalledWith('a', [
      { id: 'a', changes: { left: 10 } },
      { id: 'b', changes: { left: 10 } },
    ]);
    act(() => { tool.repeatOnEveryPage('b'); });
    expect(commands.add.mock.calls[0][0].map((a: Box) => a.color)).toEqual(['#ffffff']);
  });

  it('keepOnlyThis removes every other box of the group in one step and leaves other boxes alone', () => {
    const elements = [box('a', 0, { repeatGroupId: 'g' }), box('b', 1, { repeatGroupId: 'g' }), box('c', 2, { repeatGroupId: 'g' }), box('d', 1)];
    const { tool, commands } = mount(elements);
    act(() => { tool.keepOnlyThis('b'); });
    expect(commands.remove).toHaveBeenCalledTimes(1);
    const [ids, options] = commands.remove.mock.calls[0];
    expect([...ids].sort()).toEqual(['a', 'c']);
    expect(options).toMatchObject({ type: 'KEEP_ON_THIS_PAGE_ONLY', description: 'Removed the box from 2 other pages' });
  });

  it('keepOnlyThis on a box on its own does nothing', () => {
    const { tool, commands } = mount([box('a', 0)]);
    act(() => { tool.keepOnlyThis('a'); });
    expect(commands.remove).not.toHaveBeenCalled();
  });
});

// PDK-171: Cover all makes thousands of boxes; the page menu must cost its own page, not the document.
describe('useLinkedBoxes: clearPageOptions cost', () => {
  let container: HTMLDivElement;
  afterEach(() => { act(() => { render(null, container); }); container.remove(); });

  function countedElements(repeatedGroups: number) {
    const raw: Box[] = [];
    for (let page = 0; page < 300; page += 1) {
      for (let i = 0; i < 50; i += 1) {
        const shared = i < repeatedGroups;
        raw.push(box(`b-${page}-${i}`, page, shared ? { repeatGroupId: `g-${i}` } : {}));
      }
    }
    const reads = { count: 0 };
    const proxy = new Proxy(raw, {
      get(target, key, receiver) {
        if (typeof key === 'string' && /^\d+$/.test(key)) reads.count += 1;
        return Reflect.get(target, key, receiver);
      },
    });
    return { raw, proxy, reads };
  }

  function mountCounted(elements: Box[]) {
    container = document.createElement('div');
    let tool!: UseLinkedBoxesResult<Box>;
    function Harness() {
      tool = useLinkedBoxes<Box>({
        elements, numPages: 300, uniqueId: () => 'x', commands: { add: vi.fn(), update: vi.fn(), remove: vi.fn() }, select: () => {},
      });
      return null;
    }
    act(() => { render(h(Harness, {}), container); });
    return tool;
  }

  it.each([0, 3])('reads each element a bounded number of times across every page (%i repeated groups)', (repeatedGroups) => {
    const { raw, proxy, reads } = countedElements(repeatedGroups);
    const tool = mountCounted(proxy);
    reads.count = 0;
    for (let page = 0; page < 300; page += 1) tool.clearPageOptions(page);
    expect(reads.count).toBeLessThan(3 * raw.length);
  });

  it('with no repeated box, no page asks before clearing', () => {
    const tool = mountCounted(countedElements(0).proxy);
    for (let page = 0; page < 300; page += 1) expect(tool.clearPageOptions(page)).toBeUndefined();
  });

  it('with a repeated box on every page, every page asks before clearing', () => {
    const tool = mountCounted(countedElements(3).proxy);
    for (let page = 0; page < 300; page += 1) expect(tool.clearPageOptions(page)).toHaveLength(2);
  });
});
