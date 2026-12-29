/**
 * Watches how a real pdf.js render is stepped: how often it asked for an animation frame, and whether each
 * next step came a task later rather than in the turn (or its microtasks) pdf.js offered it in.
 */
import { vi } from 'vitest';
import type { PDFPageProxy } from 'pdfjs-dist';

const MICROTASK_HOPS = 50;

export function watchSlices(page: PDFPageProxy) {
  const frames = vi.spyOn(window, 'requestAnimationFrame');
  const closedPorts = vi.spyOn(MessagePort.prototype, 'close');
  const seen: { afterTask: boolean }[] = [];
  const render = page.render.bind(page);
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: only pdf.js's own hook shows when a step is taken; the real render runs
  vi.spyOn(page, 'render').mockImplementation((params) => {
    const task = render(params);
    let installed: ((cont: () => void) => void) | null = null;
    Object.defineProperty(task, 'onContinue', {
      configurable: true,
      set: (handler) => {
        installed = handler;
      },
      get: () => installed && ((cont: () => void) => {
        let hops = 0;
        const hop = () => void (++hops < MICROTASK_HOPS && queueMicrotask(hop));
        queueMicrotask(hop);
        installed!(() => {
          seen.push({ afterTask: hops === MICROTASK_HOPS });
          cont();
        });
      }),
    });
    return task;
  });
  return { frames, closedPorts, seen };
}
