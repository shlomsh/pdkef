import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import useFinishStrip from './useFinishStrip.ts';
import type { FinishPhase } from '../lib/finishState.ts';

describe('useFinishStrip: where a running save shows its bar', () => {
  let strip: ReturnType<typeof useFinishStrip>;
  const root = document.createElement('div');
  function Probe({ phase }: { phase: FinishPhase }) { strip = useFinishStrip(phase, 1); return null; }
  const at = (phase: FinishPhase) => act(() => render(<Probe phase={phase} />, root));
  const press = (run: () => void) => act(run);
  beforeEach(() => at('ready'));
  afterEach(() => act(() => render(null, root)));

  it('under the toolbar from the press there until the save ends', () => {
    press(() => strip.startToolbarSave());
    at('exporting');
    expect(strip.underToolbar).toBe(true);
    at('checking');
    expect(strip.underToolbar).toBe(true);
    at('saved');
    expect(strip.underToolbar).toBe(false);
  });

  it('under the pages for a save pressed there, even after a toolbar press that made no copy', () => {
    press(() => strip.startedIn('toolbar'));
    press(() => strip.startedIn('page'));
    at('exporting');
    expect(strip.underToolbar).toBe(false);
  });

  it('under the pages after a toolbar Fix it whose save failed', () => {
    press(() => strip.startToolbarSave());
    at('held');
    press(() => strip.followFix());
    at('exporting');
    expect(strip.underToolbar).toBe(true);
    at('ready');
    press(() => strip.startedIn('page'));
    at('exporting');
    expect(strip.underToolbar).toBe(false);
  });
});
