import DoneStrip from '#shell/DoneStrip.tsx';
import type { Leaving } from '../hooks/useLeaving.ts';
import { LEAVING_ANSWERS } from '../lib/leaving/leaving.ts';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import styles from './LeavingStrip.module.css';

const focus = (box: HTMLTextAreaElement | null) => box?.focus({ preventScroll: true });

/** The question to someone about to leave, and the box for a few words, under the toolbar where the Saved message hangs. */
export default function LeavingStrip({ leaving: { step, words, problem, write, answer, send, close } }: { leaving: Leaving }) {
  const { leaving: t, doneStripClose } = useRedactMessages();
  if (step === null) return null;
  const title = { question: t.title, went_wrong: t.wentWrong, feedback: t.feedbackTitle, thanks: t.thanks }[step];
  return (
    <DoneStrip label={title} closeLabel={doneStripClose} onClose={close} className={styles.strip} data-redact-leaving={step}>
      <div>
        <p class={styles.title}>{title}</p>
        {step !== 'thanks' && <p class={styles.line}>{step === 'question' ? t.lead : t.wordsLead}</p>}
      </div>
      {step === 'question' && (
        <div class={styles.answers}>
          {LEAVING_ANSWERS.map((one) => <button key={one} type="button" class={styles.answer} onClick={() => answer(one)}>{t.answers[one]}</button>)}
        </div>
      )}
      {(step === 'went_wrong' || step === 'feedback') && (
        <form class={styles.form} onSubmit={(event) => { event.preventDefault(); send(); }}>
          <textarea ref={focus} class={styles.words} rows={3} maxLength={500} aria-label={title} value={words} onInput={(event) => write(event.currentTarget.value)} />
          {problem && <p class={styles.problem} role="alert">{t[problem]}</p>}
          <div class={styles.end}>
            <p class={styles.line}>{t.onlyWords}</p>
            <button type="submit" class={`${styles.answer} ${styles.send}`} disabled={words.trim() === ''}>{t.send}</button>
          </div>
        </form>
      )}
    </DoneStrip>
  );
}
