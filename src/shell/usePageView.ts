import { useEffect, useRef } from 'preact/hooks';
import { reportBrowserSeen } from '#lib/telemetry/browserTrail.ts';
import { reportToolLifecycleEvent, type AnalyticsTool } from '#lib/telemetry/productAnalytics.ts';

/** One page view per mount, sent as soon as the page's tool is known, and beside it that this browser came by. */
export function usePageView(viewedTool: AnalyticsTool | undefined): void {
  const pageViewedRef = useRef(false);
  useEffect(() => {
    if (!viewedTool || pageViewedRef.current) return;
    pageViewedRef.current = true;
    reportToolLifecycleEvent('tool_page_viewed', viewedTool);
    void reportBrowserSeen(viewedTool); // reason: it catches everything itself, and waits for the page to settle
  }, [viewedTool]);
}
