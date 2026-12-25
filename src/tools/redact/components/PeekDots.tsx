import styles from '../PdfRedactTool.module.css';

/** The fine round dots Peek draws round a place. An SVG, because CSS cannot space the dots of a dotted line. Shown by `data-peeking` alone, which a press and hold writes straight to the DOM. */
export default function PeekDots() {
  return <svg className={styles['peek-dots']} aria-hidden="true"><rect width="100%" height="100%" rx="3" /></svg>;
}
