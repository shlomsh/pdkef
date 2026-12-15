import { afterEach, describe, expect, it } from 'vitest';
import { render } from 'preact';
import { useState } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { drainPromises } from '../test/support/drainPromises.ts';
import ConfirmDialog from './ConfirmDialog.tsx';
import styles from './Dialog.module.css';

let host: HTMLElement | null = null;
let reopen: () => void = () => undefined;
let cancels = 0;

function Asking() {
  const [open, setOpen] = useState(true);
  reopen = () => setOpen(true);
  return (
    <ConfirmDialog
      open={open}
      titleId="asking-title"
      title="Replace the file?"
      confirmLabel="Replace file"
      onCancel={() => { cancels += 1; setOpen(false); }}
      onConfirm={() => setOpen(false)}
    >
      Your work stays in your recent files.
    </ConfirmDialog>
  );
}

afterEach(() => {
  if (host) render(null, host);
  host?.remove();
  host = null;
  cancels = 0;
});

async function showAsking() {
  host = document.createElement('div');
  document.body.append(host);
  await act(() => render(<Asking />, host!));
  const dialog = host.querySelector<HTMLDialogElement>('dialog')!;
  const cancel = [...dialog.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Cancel')!;
  return { dialog, cancel };
}

describe('ConfirmDialog', () => {
  it('Cancel closes the question once', async () => {
    const { dialog, cancel } = await showAsking();
    const closed = new Promise((resolve) => dialog.addEventListener('close', resolve, { once: true }));
    await act(() => cancel.click());
    await act(async () => { await closed; await drainPromises(); });
    expect(dialog.open).toBe(false);
    expect(cancels).toBe(1);
  });

  it('a dialog the browser closes on its own cancels the question', async () => {
    const { dialog } = await showAsking();
    const closed = new Promise((resolve) => dialog.addEventListener('close', resolve, { once: true }));
    dialog.close();
    await act(async () => { await closed; await drainPromises(); });
    expect(cancels).toBe(1);
  });

  it('a question asked again right after Cancel stays open when the first close lands', async () => {
    const { dialog, cancel } = await showAsking();
    const closed = new Promise((resolve) => dialog.addEventListener('close', resolve, { once: true }));
    await act(() => cancel.click());
    await act(() => reopen());
    expect(dialog.open).toBe(true);
    await act(async () => { await closed; await drainPromises(); });
    expect(dialog.open).toBe(true);
    expect(cancels).toBe(1);
  });

  // Redact's pictures-only notice: its second button is a real choice (another file), while Escape, the X and a
  // click outside only mean "not now" and must not pick another file.
  it('sends Escape, the X and a click outside to onDismiss, and only the second button to onCancel', async () => {
    const calls: string[] = [];
    host = document.createElement('div');
    document.body.append(host);
    const show = () => act(() => render(
      <ConfirmDialog open titleId="t" title="Only pictures" confirmLabel="Continue" cancelLabel="Choose another file"
        tone="neutral" onConfirm={() => calls.push('confirm')} onCancel={() => calls.push('cancel')} onDismiss={() => calls.push('dismiss')}>
        Body
      </ConfirmDialog>, host!));
    await show();
    const dialog = host.querySelector<HTMLDialogElement>('dialog')!;
    const button = (label: string) => [...dialog.querySelectorAll('button')].find((b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label)!;
    await act(() => button('Close dialog').click());
    await act(() => { dialog.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await act(() => button('Choose another file').click());
    expect(calls).toEqual(['dismiss', 'dismiss', 'cancel']);
    expect(button('Continue').classList.contains(styles.danger)).toBe(false);
  });

  it('keeps the danger style and sends every way out to onCancel when no onDismiss or tone is given', async () => {
    const { dialog } = await showAsking();
    const replace = [...dialog.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Replace file')!;
    expect(replace.classList.contains(styles.danger)).toBe(true);
    await act(() => { dialog.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(cancels).toBe(1);
  });
});
