import { delay, http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { answerNetwork, server } from '../../test/support/network.ts';
import { answers, canOpenPage, type AvailabilityEnv } from './pageAvailability.ts';

/** A worker that answers `pdkef:keep-page` with `answer(save)`, or never answers when it returns undefined. */
const workerThat = (answer: (save: boolean) => boolean | undefined) => ({
  asked: [] as unknown[],
  postMessage(message: { save: boolean }, ports: MessagePort[]) {
    this.asked.push(message);
    const saved = answer(message.save);
    if (saved !== undefined) ports[0].postMessage({ saved });
  },
});

/** A server that answers or does not, and counts how often it was asked. */
const probeServer = (up: boolean) => {
  const probe = { asked: 0, reachable: async () => { probe.asked += 1; return up; } };
  return probe;
};

const env = (over: Partial<AvailabilityEnv> = {}): AvailabilityEnv => ({
  worker: async () => null,
  online: () => true,
  held: async () => false,
  reachable: async () => false,
  timeouts: { ask: 20, save: 20 },
  ...over,
});

describe('canOpenPage', () => {
  it('says yes for a page saved on the device, offline, without asking the network', async () => {
    const probe = probeServer(false);
    const worker = workerThat(() => true);
    await expect(canOpenPage('/scan-to-pdf/', { save: true }, env({ worker: async () => worker, online: () => false, reachable: probe.reachable }))).resolves.toBe(true);
    expect(probe.asked).toBe(0);
  });

  it('says no for an unsaved page when offline', async () => {
    const worker = workerThat(() => false);
    await expect(canOpenPage('/scan-to-pdf/', { save: true }, env({ worker: async () => worker, online: () => false }))).resolves.toBe(false);
  });

  it('says no when the browser claims to be online but nothing answers (dead Wi-Fi)', async () => {
    const worker = workerThat(() => false);
    await expect(canOpenPage('/scan-to-pdf/', { save: true }, env({ worker: async () => worker }))).resolves.toBe(false);
  });

  it('saves the page before saying yes when asked to', async () => {
    const probe = probeServer(true);
    const worker = workerThat((save) => save);
    await expect(canOpenPage('/scan-to-pdf/', { save: true }, env({ worker: async () => worker, reachable: probe.reachable }))).resolves.toBe(true);
    expect(worker.asked).toEqual([
      { type: 'pdkef:keep-page', path: '/scan-to-pdf/', save: false },
      { type: 'pdkef:keep-page', path: '/scan-to-pdf/', save: true },
    ]);
    expect(probe.asked).toBe(0);
  });

  it('without saving, says yes when the server answers and downloads nothing', async () => {
    const worker = workerThat(() => false);
    await expect(canOpenPage('/scan-to-pdf/', { save: false }, env({ worker: async () => worker, reachable: async () => true }))).resolves.toBe(true);
    expect(worker.asked).toHaveLength(1);
  });

  it('a page the worker could not save (a newer release shipped) still opens when the server answers', async () => {
    const worker = workerThat(() => false);
    await expect(canOpenPage('/scan-to-pdf/', { save: true }, env({ worker: async () => worker, reachable: async () => true }))).resolves.toBe(true);
  });

  it('an older worker that does not answer: goes by the server', async () => {
    const worker = workerThat(() => undefined);
    await expect(canOpenPage('/scan-to-pdf/', { save: true }, env({ worker: async () => worker, online: () => false }))).resolves.toBe(false);
    await expect(canOpenPage('/scan-to-pdf/', { save: true }, env({ worker: async () => worker, reachable: async () => true }))).resolves.toBe(true);
  });

  it('an older or slow worker that does not answer does not block a page the device holds', async () => {
    const worker = workerThat(() => undefined);
    await expect(canOpenPage('/sign/', { save: false }, env({ worker: async () => worker, online: () => false, held: async () => true }))).resolves.toBe(true);
  });

  it('a check that itself throws goes by the browser, as a hand-off did before there was a check', async () => {
    const worker = { postMessage: () => { throw new Error('gone'); } };
    await expect(canOpenPage('/sign/', { save: false }, env({ worker: async () => worker }))).resolves.toBe(true);
    await expect(canOpenPage('/sign/', { save: false }, env({ worker: async () => worker, online: () => false }))).resolves.toBe(false);
  });

  it('with no worker, follows the browser', async () => {
    await expect(canOpenPage('/scan-to-pdf/', { save: true }, env())).resolves.toBe(true);
    await expect(canOpenPage('/scan-to-pdf/', { save: true }, env({ online: () => false }))).resolves.toBe(false);
  });
});

describe('answers', () => {
  answerNetwork();
  const url = 'https://pdkef.test/scan-to-pdf/';

  it('a refusal still means the server is there', async () => {
    server.use(http.head(url, () => new HttpResponse(null, { status: 403 })));
    await expect(answers(url, 1000)).resolves.toBe(true);
  });

  it('no network is no answer', async () => {
    server.use(http.head(url, () => HttpResponse.error()));
    await expect(answers(url, 1000)).resolves.toBe(false);
  });

  it('a slow server is not a refusal: the page is opened, as it was before there was a check', async () => {
    server.use(http.head(url, async () => { await delay('infinite'); return new HttpResponse(); }));
    await expect(answers(url, 30)).resolves.toBe(true);
  });
});
