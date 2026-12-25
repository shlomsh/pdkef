import type { Ref } from 'preact';
import type { SecurityMessages } from '../messages.ts';
import styles from '../PdfSecurityTool.module.css';
import { SubmitButton } from './SecurityActions.tsx';

interface PasswordFormProps {
  t: SecurityMessages;
  mode: string;
  status: string;
  password: string;
  /** Unlock or Protect was pressed with nothing typed. */
  missing: boolean;
  inputRef: Ref<HTMLInputElement>;
  onInput: (event: Event) => void;
  onSubmit: (event: Event) => void;
}

const MISSING_ID = 'security-password-missing';

export const missingPasswordText = (t: SecurityMessages, mode: string) => (mode === 'unlock' ? t.passwordMissingUnlock : t.passwordMissingProtect);

/** The password field and its one primary control. */
export default function PasswordForm({ t, mode, status, password, missing, inputRef, onInput, onSubmit }: PasswordFormProps) {
  const unlock = mode === 'unlock';
  return (
    <form class={styles['unlock-form']} onSubmit={onSubmit}>
      <label class={styles['unlock-label']} htmlFor="security-password">
        {unlock ? t.passwordLabelUnlock : t.passwordLabelProtect}
      </label>
      <input
        ref={inputRef}
        id="security-password"
        class={styles['unlock-password-input']}
        type="password"
        value={password}
        onInput={onInput}
        placeholder={unlock ? t.passwordPlaceholderUnlock : t.passwordPlaceholderProtect}
        autoComplete={unlock ? 'off' : 'new-password'}
        autoFocus
        aria-invalid={missing || undefined}
        aria-describedby={missing ? MISSING_ID : undefined}
      />
      {missing && (
        <p class={styles.line} id={MISSING_ID} data-password-missing>
          {missingPasswordText(t, mode)}
        </p>
      )}

      {/* One primary control with states: when the output exists, Download takes its place. */}
      {status !== 'done' && (
        <SubmitButton processing={status === 'processing'} label={unlock ? t.unlockPdf : t.protectPdf} busyLabel={unlock ? t.unlocking : t.protecting} />
      )}
    </form>
  );
}
