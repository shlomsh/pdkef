import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PicturesOnlyNotice from './PicturesOnlyNotice.tsx';
import { ToolShellContext } from '#shell/ToolShell.tsx';

let container = document.createElement('div');
afterEach(() => {
  act(() => render(null, container));
  container.remove();
  container = document.createElement('div');
});

const words = { titleId: 'notice-title', title: 'Only pictures', body: 'The pages become pictures.', continueLabel: 'Continue', chooseLabel: 'Choose another file' };

function mount(label = words) {
  const onContinue = vi.fn();
  const requestReplace = vi.fn();
  document.body.appendChild(container);
  act(() => {
    render(
      <ToolShellContext.Provider value={{ requestReplace, requestClear: vi.fn() }}>
        <PicturesOnlyNotice open {...label} onContinue={onContinue} />
      </ToolShellContext.Provider>,
      container,
    );
  });
  return { onContinue, requestReplace };
}
const press = (label: string) => act(() => { (Array.from(container.querySelectorAll('dialog button')).find((b) => b.textContent?.trim() === label) as HTMLElement).click(); });

describe('PicturesOnlyNotice', () => {
  it('shows the words it is given', () => {
    mount();
    const dialog = container.querySelector('dialog')!;
    expect(dialog.getAttribute('aria-labelledby')).toBe('notice-title');
    expect(dialog.textContent).toContain('Only pictures');
    expect(dialog.textContent).toContain('The pages become pictures.');
    expect(Array.from(dialog.querySelectorAll('button')).map((b) => b.textContent?.trim())).toEqual(expect.arrayContaining(['Continue', 'Choose another file']));
  });

  it('shows another tool\'s words', () => {
    mount({ ...words, title: 'Lain', continueLabel: 'Lanjutkan', chooseLabel: 'Pilih file lain' });
    expect(Array.from(container.querySelectorAll('dialog button')).map((b) => b.textContent?.trim())).toEqual(expect.arrayContaining(['Lanjutkan', 'Pilih file lain']));
  });

  it('Continue continues and does not replace the file', () => {
    const { onContinue, requestReplace } = mount();
    press('Continue');
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(requestReplace).not.toHaveBeenCalled();
  });

  it('Escape continues', () => {
    const { onContinue, requestReplace } = mount();
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(requestReplace).not.toHaveBeenCalled();
  });

  it('the close button continues', () => {
    const { onContinue, requestReplace } = mount();
    act(() => { (container.querySelector('button[aria-label="Close dialog"]') as HTMLElement).click(); });
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(requestReplace).not.toHaveBeenCalled();
  });

  it('Choose another file runs the shell Replace and does not continue', () => {
    const { onContinue, requestReplace } = mount();
    press('Choose another file');
    expect(requestReplace).toHaveBeenCalledTimes(1);
    expect(onContinue).not.toHaveBeenCalled();
  });

  it('an Escape after Choose another file still continues', () => {
    const { onContinue, requestReplace } = mount();
    press('Choose another file');
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
    expect(requestReplace).toHaveBeenCalledTimes(1);
    expect(onContinue).toHaveBeenCalledTimes(1);
  });
});
