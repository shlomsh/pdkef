import { formatMessage } from '#lib/text/formatMessage.ts';
import type { SaveProgressNow } from './exportProgress.ts';
import type { SaveDetail } from './saveWork.ts';
import type { RedactMessages } from '../messages.ts';

function detailText(detail: SaveDetail | null, m: RedactMessages['saving']): string {
  switch (detail?.step) {
    case 'delete': return formatMessage(m.deleting, { page: detail.page });
    case 'cover': return formatMessage(m.covering, { box: detail.box, boxes: detail.boxes, page: detail.page });
    case 'draw': return formatMessage(m.drawing, { page: detail.page, pages: detail.pages });
    case 'write': return m.writing;
    case 'check': return detail.page && detail.pages ? formatMessage(m.checkingPage, { page: detail.page, pages: detail.pages }) : m.checking;
    default: return m.opening;
  }
}

/** The words over and under the bar of a running save. Pure. */
export function saveLines({ fraction, detail, again }: SaveProgressNow, fileName: string, { saving: m }: RedactMessages) {
  return {
    title: formatMessage(again ? m.again : m.title, { name: fileName }),
    pct: `${Math.round(fraction * 100)}%`,
    detail: detailText(detail, m),
  };
}
