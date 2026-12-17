// @vitest-environment jsdom
// DEBT-55: the page-tree event names the tool whose page opened the file. jsdom gives `location` a real path to move.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reportMaintenanceEvent } from '../telemetry/maintenanceTelemetry';
import { noPagesKey } from '../../test/support/pdfPageTreeFixtures';
import { openPdfDoc } from './openPdfDoc';

vi.mock('../telemetry/maintenanceTelemetry', { spy: true });

const pageTreeEvents = () => vi.mocked(reportMaintenanceEvent).mock.calls.map(([event]) => event).filter((event) => event.name === 'pdf_page_tree');

describe('openPdfDoc: the page-tree event names the tool', () => {
  beforeEach(() => vi.mocked(reportMaintenanceEvent).mockClear());
  afterEach(() => history.replaceState(null, '', '/'));

  it('on a tool page in any edition', async () => {
    history.replaceState(null, '', '/he/sign/');
    await openPdfDoc(noPagesKey(), { repair: true });
    expect(pageTreeEvents().map((event) => event.properties)).toEqual([{ outcome: 'repaired', shape: 'no_pages_key', roots: 'one', tool: 'sign' }]);
  });

  it('and none off a tool page', async () => {
    history.replaceState(null, '', '/open/');
    await openPdfDoc(noPagesKey(), { repair: true });
    expect(pageTreeEvents()).toHaveLength(1);
    expect(pageTreeEvents()[0].properties).not.toHaveProperty('tool');
  });
});
