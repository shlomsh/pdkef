import { Component, type ComponentChildren, type ComponentType } from 'preact';
import { installUncaughtErrorReporting, isReported, markReported, reportUncaught } from './errorReport.ts';
import { watchPageSignals } from './stepDiary.ts';

/**
 * The one boundary every island renders inside (ARCH-72). It installs the window
 * `error` / `unhandledrejection` reporting once per page (the install is idempotent, so any
 * number of islands share it), and reports a render error a child throws, then throws it again:
 * what a person sees is exactly what they would see with no boundary at all.
 * @testSeam The default export is the component itself, which the tests render directly.
 */
export default class IslandErrorBoundary extends Component<{ island?: string; children?: ComponentChildren }> {
  componentDidMount(): void {
    installUncaughtErrorReporting();
    watchPageSignals();
  }

  componentDidCatch(error: unknown): void {
    // Marked first, so an outer boundary or the window handler that sees this same throw next skips it.
    if (!isReported(error)) {
      markReported(error);
      reportUncaught(error, 'island_render', { island: this.props.island });
    }
    throw error;
  }

  render() {
    return this.props.children;
  }
}

/** An island's exported component, rendered inside the shared boundary. `island` is its name as a literal, since a build shortens the component's own. */
export function withIslandBoundary<P extends object>(Wrapped: ComponentType<P>, island: string): ComponentType<P> {
  const Bounded = (props: P) => (
    <IslandErrorBoundary island={island}>
      <Wrapped {...props} />
    </IslandErrorBoundary>
  );
  Bounded.displayName = `withIslandBoundary(${Wrapped.displayName || Wrapped.name || 'Island'})`;
  return Bounded;
}
