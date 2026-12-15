import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import RedactPicturesOnlyNotice from './RedactPicturesOnlyNotice.tsx';
import { ToolShellContext } from '#shell/ToolShell.tsx';
import { RedactMessagesProvider } from '../state/redactMessagesContext.tsx';
import { englishSignMessages } from '#editor/registry/signMessages.ts';
import { englishRedactMessages, type RedactMessages } from '../messages.ts';
import { indonesianRedactMessages } from '../lib/indonesian/messages.ts';

let container = document.createElement('div');
afterEach(() => {
  act(() => render(null, container));
  container.remove();
  container = document.createElement('div');
});

function mount(messages: RedactMessages = englishRedactMessages) {
  const onContinue = vi.fn();
  const requestReplace = vi.fn();
  document.body.appendChild(container);
  act(() => {
    render(
      <ToolShellContext.Provider value={{ requestReplace, requestClear: vi.fn() }}>
        <RedactMessagesProvider messages={messages} editorMessages={englishSignMessages}>
          <RedactPicturesOnlyNotice open onContinue={onContinue} />
        </RedactMessagesProvider>
      </ToolShellContext.Provider>,
      container,
    );
  });
  return { onContinue, requestReplace };
}
const press = (label: string) => act(() => { (Array.from(container.querySelectorAll('dialog button')).find((b) => b.textContent?.trim() === label) as HTMLElement).click(); });

describe('RedactPicturesOnlyNotice', () => {
  it('shows the approved words', () => {
    mount();
    const dialog = container.querySelector('dialog')!;
    expect(dialog.textContent).toContain('This PDF can only be saved as pictures');
    expect(dialog.textContent).toContain("You can still cover what you need. What you cover is gone for good, but the text in the saved file can't be selected or searched.");
    expect(Array.from(dialog.querySelectorAll('button')).map((b) => b.textContent?.trim())).toEqual(expect.arrayContaining(['Continue', 'Choose another file']));
  });

  it('shows the approved Indonesian words', () => {
    mount(indonesianRedactMessages);
    const dialog = container.querySelector('dialog')!;
    expect(dialog.textContent).toContain('PDF ini hanya bisa disimpan sebagai gambar');
    expect(dialog.textContent).toContain('Anda tetap bisa menutupi yang perlu. Yang Anda tutupi hilang untuk selamanya, tetapi teks di file yang disimpan tidak bisa dipilih atau dicari.');
    expect(Array.from(dialog.querySelectorAll('button')).map((b) => b.textContent?.trim())).toEqual(expect.arrayContaining(['Lanjutkan', 'Pilih file lain']));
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
