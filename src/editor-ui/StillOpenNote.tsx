import pdfToolStyles from '#shell/PdfTool.module.css';

/**
 * PDK-253: over the open document, when the file picked to replace it could not be read: what happened to each. The
 * session announces the same line, so this is no live region of its own.
 */
export default function StillOpenNote({ line }: { line: string | null }) {
  return line ? <p class={`${pdfToolStyles['hint-message']} ${pdfToolStyles.danger}`} data-still-open>{line}</p> : null;
}
