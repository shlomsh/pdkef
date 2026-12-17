import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import PageWorkspace, { workspaceStyles } from './PageWorkspace.tsx';

describe('PageWorkspace', () => {
  let host: HTMLElement | null = null;
  afterEach(() => { act(() => render(null, host!)); host!.remove(); });

  const mount = (props: Record<string, unknown> = {}) => {
    host = document.createElement('div');
    document.body.appendChild(host);
    act(() => render(<PageWorkspace heading={undefined} railContent={<p>rail</p>} {...props}><p>body</p></PageWorkspace>, host!));
    return host;
  };

  it('draws the document header when there is a heading', () => {
    mount({ heading: <h2>file.pdf</h2> });
    expect(host!.querySelector(`.${workspaceStyles['doc-header']}`)).not.toBeNull();
  });

  it('leaves the header row out entirely when there is neither a heading nor a status, so nothing above the body takes space', () => {
    mount({ heading: null, headerStatus: null });
    expect(host!.querySelector(`.${workspaceStyles['doc-header']}`)).toBeNull();
    expect(host!.textContent).toContain('body');
  });

  // Merge's phone header (Shlomi, 2026-12-17): the name line and the phone
  // bar pin together; the hint and the controls scroll with the pages.
  it('with headingFirst, pins the header and the phone bar together, then the hint and the controls', () => {
    mount({ headingFirst: true, heading: <h2>file.pdf</h2>, phoneBar: <div id="bar" />, phoneControls: <div id="controls" />, touchHint: 'Hold to drag' });
    const pinned = host!.querySelector(`.${workspaceStyles['pinned-head']}`) as HTMLElement;
    expect(pinned.hasAttribute('data-sticky-top')).toBe(true);
    expect(Array.from(pinned.children).map((el) => el.id || el.className)).toEqual([workspaceStyles['doc-header'], 'bar']);
    const after = [pinned.nextElementSibling, pinned.nextElementSibling?.nextElementSibling];
    expect(after.map((el) => el?.textContent || el?.id)).toEqual(['Hold to drag', 'controls']);
  });

  it('with headingFirst, a note takes the hint line, and a kept line stays with nothing in it', () => {
    mount({ headingFirst: true, heading: <h2>file.pdf</h2>, touchHint: false, hintNote: <span>Picked up</span>, keepHintLine: true });
    const line = host!.querySelector(`.${workspaceStyles['touch-drag-hint']}`) as HTMLElement;
    expect(line.textContent).toBe('Picked up');
    expect(line.hasAttribute('data-note')).toBe(true);
    act(() => render(<PageWorkspace heading={<h2>file.pdf</h2>} headingFirst touchHint={false} keepHintLine><p>body</p></PageWorkspace>, host!));
    const kept = host!.querySelector(`.${workspaceStyles['touch-drag-hint']}`) as HTMLElement;
    expect(kept.textContent).toBe('');
    expect(kept.hasAttribute('data-keep')).toBe(true);
    expect(kept.hasAttribute('data-note')).toBe(false);
  });
});
