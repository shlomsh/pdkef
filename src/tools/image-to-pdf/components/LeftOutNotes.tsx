import { isolateName } from '#lib/text/format.js';
import { formatMessage } from '#lib/text/formatMessage.ts';
import pdfToolStyles from '#shell/PdfTool.module.css';
import type { ImageToPdfMessages } from '../messages';

/**
 * Which pictures are not in the PDF, and why: files refused when added (not a JPG or PNG), and pictures the
 * build left out because nothing could read them (PDK-253). The second kind stays in the list, so it is named.
 */
export default function LeftOutNotes({ refused, unreadable, t }: { refused: string[]; unreadable: string[]; t: ImageToPdfMessages }) {
  return (
    <>
      {refused.length > 0 && (
        <p class={pdfToolStyles['hint-message']} role="status">
          {refused.length === 1
            ? formatMessage(t.skippedOne, { name: refused[0] })
            : formatMessage(t.skippedMany, { count: refused.length })}
        </p>
      )}
      {unreadable.length > 0 && (
        <p class={pdfToolStyles['hint-message']} role="status">
          {unreadable.length === 1
            ? formatMessage(t.unreadableOne, { name: isolateName(unreadable[0], t.dir) })
            : formatMessage(t.unreadableMany, { names: unreadable.map((name) => formatMessage(t.quotedName, { name: isolateName(name, t.dir) })).join(', ') })}
        </p>
      )}
    </>
  );
}
