import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { reportBrowserSeen } from '#lib/telemetry/browserTrail.ts';
import { reportToolLifecycleEvent, resetUsageEventsForTests } from '#lib/telemetry/productAnalytics.ts';
import { usePageView } from './usePageView.ts';

vi.mock('#lib/telemetry/productAnalytics.ts', { spy: true });
vi.mock('#lib/telemetry/browserTrail.ts', { spy: true });

let host: HTMLDivElement;
function Probe({ tool }: { tool: Parameters<typeof usePageView>[0] }) {
  usePageView(tool);
  return null;
}
const mount = (tool: Parameters<typeof usePageView>[0]) => act(() => { render(<Probe tool={tool} />, host); });

beforeEach(() => {
  vi.clearAllMocks();
  resetUsageEventsForTests();
  host = document.createElement('div');
});
afterEach(() => render(null, host));

it('waits for the tool to be known, then says the view and the visitor once, whatever the tool becomes', () => {
  mount(undefined);
  expect(reportBrowserSeen).not.toHaveBeenCalled();
  mount('unlock');
  mount('protect');
  expect(vi.mocked(reportToolLifecycleEvent).mock.calls).toEqual([['tool_page_viewed', 'unlock', { began: { came_from: 'direct', first_page: location.pathname, language: 'en' } }]]);
  expect(vi.mocked(reportBrowserSeen).mock.calls).toEqual([['unlock']]);
});
