import { afterEach, describe, expect, it } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import ConfirmDialog from './ConfirmDialog.tsx';
import styles from './Dialog.module.css';

let host: HTMLElement | null = null;

afterEach(() => {
  if (host) render(null, host);
  host?.remove();
  host = null;
});

function show(props: { onDismiss?: () => void; tone?: 'danger' | 'neutral'; closeLabel?: null }, calls: string[]) {
  host = document.createElement('div');
  document.body.append(host);
  act(() => render(
    <ConfirmDialog open titleId="t" title="Only pictures" confirmLabel="Continue" cancelLabel="Choose another file"
      onConfirm={() => calls.push('confirm')} onCancel={() => calls.push('cancel')} {...props}>
      Body
    </ConfirmDialog>, host!));
  const dialog = host.querySelector<HTMLDialogElement>('dialog')!;
  const button = (label: string) => [...dialog.querySelectorAll('button')].find((b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label)!;
  return { dialog, button };
}

describe('ConfirmDialog', () => {
  // Redact's pictures-only notice: its second button is a real choice (another file), while the X and a click
  // outside only mean "not now" and must not pick another file.
  it('sends the X and a click outside to onDismiss, and only the second button to onCancel; neutral drops the danger style', () => {
    const calls: string[] = [];
    const { dialog, button } = show({ onDismiss: () => calls.push('dismiss'), tone: 'neutral' }, calls);
    act(() => { button('Close dialog').click(); });
    act(() => { dialog.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    act(() => { button('Choose another file').click(); });
    expect(calls).toEqual(['dismiss', 'dismiss', 'cancel']);
    expect(button('Continue').classList.contains(styles.danger)).toBe(false);
  });

  it('keeps the danger style and sends every way out to onCancel when no onDismiss or tone is given', () => {
    const calls: string[] = [];
    const { dialog, button } = show({}, calls);
    expect(button('Continue').classList.contains(styles.danger)).toBe(true);
    act(() => { button('Close dialog').click(); });
    act(() => { dialog.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(calls).toEqual(['cancel', 'cancel']);
  });

  it('has no X when closeLabel is null, and a click outside still closes it', () => {
    const calls: string[] = [];
    const { dialog } = show({ closeLabel: null }, calls);
    expect([...dialog.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Choose another file', 'Continue']);
    dialog.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(calls).toEqual(['cancel']);
  });
});
