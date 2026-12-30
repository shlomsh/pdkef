import type { RefObject } from 'preact';
import OpeningLogo from '../OpeningLogo.tsx';
import type { FeedbackFrameProps } from './FeedbackForm.tsx';
import styles from './Feedback.module.css';

/** The bird on its stage beside the title: the top of the window and of the feedback page's card. */
export default function FeedbackTop({ title, lead, size = 'big', crest = 'folded', heading: Heading, headingRef }: Omit<FeedbackFrameProps, 'onClose' | 'children'> & {
  heading: 'h2' | 'h3';
  headingRef: RefObject<HTMLHeadingElement>;
}) {
  return (
    <div class={styles.top} data-size={size} data-crest={crest}>
      <div class={styles.stage} aria-hidden="true"><OpeningLogo size={size === 'big' ? 104 : 60} /></div>
      <div class={styles.say} role={crest === 'open' ? 'status' : undefined}>
        <Heading ref={headingRef} id="feedback-title" class={styles.title} tabIndex={-1} autofocus={Heading === 'h3'}>{title}</Heading>
        <p class={styles.text}>{lead}</p>
      </div>
    </div>
  );
}
