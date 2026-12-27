// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { peekHandoff, saveHandoff } from '../drafts/draftStore.ts';
import { holdDraftStore } from '../drafts/heldStore.test-helper.ts';
import { drainPromises } from '../../test/support/drainPromises.ts';

// The real store runs on fake-indexeddb; the spy lets a test see when a save settled, and one test forces a reject the real store never produces.
vi.mock('../drafts/draftStore.ts', { spy: true });

// Loaded here so no test pays a cold load of what a hand-off imports on the way.
import './handoffPending.ts';
import { HandoffPageUnavailable } from './handoffRoute.ts';
import { sendHandoff } from './sendHandoff.ts';
import { installBeaconRecorder } from '../../test/support/beaconRecorder.ts';
import { eventsFrom, SINK_HOST } from '../../test/support/sinkEvents.ts';
import { setReportingEnabledForTests } from '../telemetry/errorReport.ts';

const bytes = () => new TextEncoder().encode('%PDF-1.7 hand-off').buffer as ArrayBuffer;
const payload = () => ({ fileName: 'a.pdf', fileType: 'application/pdf', fileBytes: bytes() });
const text = (buffer: ArrayBuffer) => new TextDecoder().decode(buffer);

describe('sendHandoff', () => {
  const navigate = vi.fn();
  beforeEach(() => {
    indexedDB = new IDBFactory();
    localStorage.clear();
    vi.mocked(saveHandoff).mockReset();
    navigate.mockReset();
  });

  it('parks the payload under the target, then navigates to the target page', async () => {
    await expect(sendHandoff('compress', payload(), { navigate })).resolves.toBe(true);
    const parked = await peekHandoff('compress');
    expect(parked).toMatchObject({ fileName: 'a.pdf', fileType: 'application/pdf' });
    expect(text((parked as { fileBytes: ArrayBuffer }).fileBytes)).toBe('%PDF-1.7 hand-off');
    expect(navigate).toHaveBeenCalledWith('/compress/');
  });

  it('stays put, and parks nothing, when the target page cannot be opened', async () => {
    const device = { offline: () => true, has: async () => false, canOpen: async () => false };
    await expect(sendHandoff('scan-to-pdf', payload(), { navigate, device })).rejects.toBeInstanceOf(HandoffPageUnavailable);
    expect(navigate).not.toHaveBeenCalled();
    expect(await peekHandoff('scan-to-pdf')).toBeNull();
  });

  it('counts the refusal as an offline dead end, naming only the target tool (PDK-287)', async () => {
    const beacons = installBeaconRecorder();
    vi.stubEnv('PUBLIC_ANALYTICS_HOST', SINK_HOST);
    vi.stubEnv('PUBLIC_ANALYTICS_KEY', 'k');
    setReportingEnabledForTests(true);
    try {
      const device = { offline: () => false, has: async () => false, canOpen: async () => false };
      await expect(sendHandoff('scan-to-pdf', payload(), { navigate, device })).rejects.toBeInstanceOf(HandoffPageUnavailable);
      expect(eventsFrom(await beacons.bodies())).toEqual([{ name: 'offline_dead_end', properties: { page: 'scan-to-pdf', answer: 'held_back' } }]);
    } finally {
      beacons.restore();
      vi.unstubAllEnvs();
      setReportingEnabledForTests(false);
    }
  });

  it('names the page it was held from opening, not the key it parks under (PDK-287)', async () => {
    const beacons = installBeaconRecorder();
    vi.stubEnv('PUBLIC_ANALYTICS_HOST', SINK_HOST);
    vi.stubEnv('PUBLIC_ANALYTICS_KEY', 'k');
    setReportingEnabledForTests(true);
    try {
      const device = { offline: () => false, has: async () => false, canOpen: async () => false };
      await expect(sendHandoff('compress', payload(), { navigate, device, href: '/compress-image/?from=a' })).rejects.toThrow();
      expect(eventsFrom(await beacons.bodies()).map((e) => e.properties.page)).toEqual(['compress-image']);
    } finally {
      beacons.restore();
      vi.unstubAllEnvs();
      setReportingEnabledForTests(false);
    }
  });

  it('downloads the target page before leaving only when the caller asks', async () => {
    const asked: boolean[] = [];
    const device = { offline: () => false, has: async () => false, canOpen: async (_: string, save: boolean) => { asked.push(save); return true; } };
    await sendHandoff('compress', payload(), { navigate, device });
    await sendHandoff('scan-to-pdf', payload(), { navigate, device, save: true });
    expect(asked).toEqual([false, true]);
  });

  it('holds the page still while a plain check runs, and lets go of it after', async () => {
    const seen: boolean[] = [];
    const canOpen = async () => { seen.push(document.body.inert === true); return true; };
    const device = { offline: () => false, has: async () => false, canOpen };
    await sendHandoff('compress', payload(), { navigate, device });
    await sendHandoff('scan-to-pdf', payload(), { navigate, device, save: true });
    expect(seen).toEqual([true, false]);
    expect(document.body.inert).toBeFalsy();
  });

  it('saves before it navigates', async () => {
    const hold = await holdDraftStore();
    const sent = sendHandoff('sign', payload(), { navigate });
    await drainPromises();
    expect(saveHandoff).toHaveBeenCalledTimes(1);
    expect(navigate).not.toHaveBeenCalled();
    await hold.release();
    await expect(sent).resolves.toBe(true);
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('/sign/');
    expect(await peekHandoff('sign')).not.toBeNull();
  });

  it('files an Edit Pages hand-off under edit-pdf and opens /organize-pdf/', async () => {
    await sendHandoff('edit-pdf', payload(), { navigate });
    expect(vi.mocked(saveHandoff).mock.calls[0][0]).toBe('edit-pdf');
    expect(await peekHandoff('edit-pdf')).not.toBeNull();
    expect(navigate).toHaveBeenCalledWith('/organize-pdf/');
  });

  it('on a localized tool page, goes to that language\'s page where the page lists one, and to English where it does not', async () => {
    const page = document.createElement('div');
    page.setAttribute('data-handoff-hrefs', JSON.stringify({ '/compress/': '/he/compress/' }));
    document.body.append(page);
    try {
      await sendHandoff('compress', payload(), { navigate });
      await sendHandoff('redact', payload(), { navigate });
      await sendHandoff('compress', payload(), { navigate, href: '/compress/?mode=a' });
      await sendHandoff('compress', payload(), { navigate, href: '/he/compress/' });
    } finally {
      page.remove();
    }
    expect(navigate.mock.calls.map(([href]) => href)).toEqual(['/he/compress/', '/redact/', '/he/compress/?mode=a', '/he/compress/']);
  });

  it('offline, goes to the language page only when this device has it cached', async () => {
    const page = document.createElement('div');
    page.setAttribute('data-handoff-hrefs', JSON.stringify({ '/compress/': '/he/compress/', '/sign/': '/he/sign/' }));
    document.body.append(page);
    const device = { offline: () => true, has: async (path: string) => path === '/he/sign/' };
    try {
      await sendHandoff('compress', payload(), { navigate, device });
      await sendHandoff('sign', payload(), { navigate, device });
    } finally {
      page.remove();
    }
    expect(navigate.mock.calls.map(([href]) => href)).toEqual(['/compress/', '/he/sign/']);
  });

  it('files a Compress Image target under the Compress hand-off key', async () => {
    await sendHandoff('compress-image', payload(), { navigate });
    expect(vi.mocked(saveHandoff).mock.calls[0][0]).toBe('compress');
    expect(await peekHandoff('compress')).not.toBeNull();
    expect(navigate).toHaveBeenCalledWith('/compress-image/');
  });

  it('uses the href it is given instead of the registry page (a locale edition, a query)', async () => {
    await sendHandoff('compress', payload(), { navigate, href: '/he/compress/' });
    expect(navigate).toHaveBeenCalledWith('/he/compress/');
  });

  it('passes a multi-file record and a from through untouched', async () => {
    const multi = { files: [payload(), { ...payload(), fileName: 'b.pdf' }], from: 'redact' };
    await sendHandoff('unlock', multi, { navigate });
    expect(vi.mocked(saveHandoff).mock.calls[0]).toEqual(['unlock', multi]);
    const parked = (await peekHandoff('unlock')) as { files: { fileName: string; fileBytes: ArrayBuffer }[]; from: string };
    expect(parked.from).toBe('redact');
    expect(parked.files.map((f) => f.fileName)).toEqual(['a.pdf', 'b.pdf']);
    expect(parked.files.map((f) => text(f.fileBytes))).toEqual(['%PDF-1.7 hand-off', '%PDF-1.7 hand-off']);
    expect(navigate).toHaveBeenCalledWith('/unlock/');
  });

  it('throws and stays put when the store did not take it', async () => {
    // A function in the payload fails the real write: structured clone refuses it and the store answers false.
    const uncloneable = { ...payload(), fileName: (() => 'a.pdf') as unknown as string };
    await expect(sendHandoff('compress', uncloneable, { navigate })).rejects.toMatchObject({ name: 'HandoffNotStored' });
    expect(navigate).not.toHaveBeenCalled();
  });

  it('lets a store error through and does not navigate', async () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the real store never rejects, it answers false
    vi.mocked(saveHandoff).mockRejectedValueOnce(new Error('boom'));
    await expect(sendHandoff('compress', payload(), { navigate })).rejects.toThrow('boom');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('stays put, resolving false, when proceed() says the run was superseded', async () => {
    await expect(sendHandoff('compress', payload(), { navigate, proceed: () => false })).resolves.toBe(false);
    expect(saveHandoff).toHaveBeenCalled();
    expect(await peekHandoff('compress')).not.toBeNull();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('falls back to /<target>/ for a target the registry has no page for', async () => {
    await sendHandoff('elsewhere', payload(), { navigate });
    expect(await peekHandoff('elsewhere')).not.toBeNull();
    expect(navigate).toHaveBeenCalledWith('/elsewhere/');
  });
});
