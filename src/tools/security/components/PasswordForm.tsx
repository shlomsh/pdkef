import type { RefObject } from 'preact';
import { useState } from 'preact/hooks';
import type { SecurityMessages } from '../messages.ts';
import styles from '../PdfSecurityTool.module.css';
import { SubmitButton } from './SecurityActions.tsx';

interface PasswordFormProps {
  t: SecurityMessages;
  mode: string;
  status: string;
  inputRef: RefObject<HTMLInputElement>;
  /** The password changed, so an output made with the old one no longer stands. */
  onEdit: () => void;
  announce: (text: string) => void;
  onSubmit: (password: string) => void;
}

const MISSING_ID = 'security-password-missing';

/** The password field and its one primary control. */
export default function PasswordForm({ t, mode, status, inputRef, onEdit, announce, onSubmit }: PasswordFormProps) {
  const [password, setPassword] = useState('');
  const [missing, setMissing] = useState(false); // Unlock or Protect was pressed with nothing typed
  const unlock = mode === 'unlock';
  const missingText = unlock ? t.passwordMissingUnlock : t.passwordMissingProtect;

  const handleInput = (event: Event) => {
    setPassword((event.currentTarget as HTMLInputElement).value);
    setMissing(false);
    onEdit();
  };

  const handleSubmit = (event: Event) => {
    event.preventDefault();
    if (password) { onSubmit(password); return; }
    // The button is never dead: with nothing typed it goes to the field and says what is missing.
    setMissing(true);
    announce(missingText);
    inputRef.current?.focus();
  };

  return (
    <form class={styles['unlock-form']} onSubmit={handleSubmit}>
      <label class={styles['unlock-label']} htmlFor="security-password">
        {unlock ? t.passwordLabelUnlock : t.passwordLabelProtect}
      </label>
      <input
        ref={inputRef}
        id="security-password"
        class={styles['unlock-password-input']}
        type="password"
        value={password}
        onInput={handleInput}
        placeholder={unlock ? t.passwordPlaceholderUnlock : t.passwordPlaceholderProtect}
        autoComplete={unlock ? 'off' : 'new-password'}
        autoFocus
        aria-invalid={missing || undefined}
        aria-describedby={missing ? MISSING_ID : undefined}
      />
      {missing && (
        <p class={styles.line} id={MISSING_ID} data-password-missing>
          {missingText}
        </p>
      )}

      {/* One primary control with states: when the output exists, Download takes its place. */}
      {status !== 'done' && (
        <SubmitButton processing={status === 'processing'} label={unlock ? t.unlockPdf : t.protectPdf} busyLabel={unlock ? t.unlocking : t.protecting} />
      )}
    </form>
  );
}
