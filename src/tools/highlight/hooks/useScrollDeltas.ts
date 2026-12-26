import { useEffect, useMemo } from 'preact/hooks';

function emitter<A extends unknown[]>() {
  const subs = new Set<(...args: A) => void>();
  return {
    subscribe(fn: (...args: A) => void) { subs.add(fn); return () => { subs.delete(fn); }; },
    emit(...args: A) { subs.forEach((fn) => fn(...args)); },
  };
}

/** What full screen's capsule listens to: how far the workspace just scrolled, and a press on a page. */
export function useScrollDeltas(workspaceRef: { current: HTMLDivElement | null }, fullscreen: boolean) {
  const events = useMemo(() => ({ scrollEvents: emitter<[number]>(), pagePressEvents: emitter<[]>() }), []);
  useEffect(() => {
    const ws = workspaceRef.current;
    if (!ws || !fullscreen) return;
    let last = ws.scrollTop;
    const onScroll = () => { events.scrollEvents.emit(ws.scrollTop - last); last = ws.scrollTop; };
    ws.addEventListener('scroll', onScroll, { passive: true });
    return () => ws.removeEventListener('scroll', onScroll);
  }, [workspaceRef, fullscreen, events]);
  return events;
}
