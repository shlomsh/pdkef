// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { browserVersion, recordEnvironment, resetEnvironmentForTest } from './environmentSteps.ts';
import { deviceLimits } from './deviceLimits.ts';
import { recentSteps, resetStepsForTest } from './stepDiary.ts';

const MiB = 1024 * 1024;
const touched: string[] = [];

function stub(name: string, value: unknown) {
  touched.push(name);
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no deviceMemory, connection, storage or serviceWorker
  Object.defineProperty(navigator, name, { configurable: true, value });
}
const codes = () =>
  recentSteps()
    .split(' ')
    .filter(Boolean)
    .map((t) => t.split('.')[0]);
/** The stubs resolve at once, so a few microtask turns let every async step finish. */
async function settle() {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

beforeEach(() => {
  resetStepsForTest();
  resetEnvironmentForTest();
});
afterEach(() => {
  for (const name of touched.splice(0)) {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: undoes the navigator overrides made by stub()
    Reflect.deleteProperty(navigator, name);
  }
});

const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36';

describe('browserVersion', () => {
  it.each([
    [CHROME, 156],
    [`${CHROME} Edg/156.0.0.0`, 156],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15', 26],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/156.0.1.2 Mobile/15E148 Safari/604.1', 156],
    ['Mozilla/5.0 (X11; Linux x86_64; rv:148.0) Gecko/20100101 Firefox/148.0', 148],
    ['something else', undefined],
  ])('%s is %s', (ua, version) => {
    expect(browserVersion(ua)).toBe(version);
  });
});

describe('recordEnvironment', () => {
  it('records nothing in a plain environment', async () => {
    recordEnvironment();
    await settle();
    expect(codes()).toEqual([]);
  });
  it('records mem_low for 2 GB or less, not for 4', () => {
    stub('deviceMemory', 2);
    recordEnvironment();
    expect(codes()).toEqual(['mem_low']);
    resetStepsForTest();
    resetEnvironmentForTest();
    stub('deviceMemory', 4);
    recordEnvironment();
    expect(codes()).toEqual([]);
  });
  it('records net_slow for saveData or 2g, not for 4g', () => {
    stub('connection', { saveData: true, effectiveType: '4g' });
    recordEnvironment();
    expect(codes()).toEqual(['net_slow']);
    resetStepsForTest();
    resetEnvironmentForTest();
    stub('connection', { saveData: false, effectiveType: '2g' });
    recordEnvironment();
    expect(codes()).toEqual(['net_slow']);
    resetStepsForTest();
    resetEnvironmentForTest();
    stub('connection', { saveData: false, effectiveType: '4g' });
    recordEnvironment();
    expect(codes()).toEqual([]);
  });
  it('records disk_low under 100 MB free, not above', async () => {
    stub('storage', { estimate: async () => ({ quota: 500 * MiB, usage: 450 * MiB }) });
    recordEnvironment();
    await settle();
    expect(codes()).toEqual(['disk_low']);
    resetStepsForTest();
    resetEnvironmentForTest();
    // exactly 100 MiB free is the edge: not low
    stub('storage', { estimate: async () => ({ quota: 500 * MiB, usage: 400 * MiB }) });
    recordEnvironment();
    await settle();
    expect(codes()).toEqual([]);
    resetStepsForTest();
    resetEnvironmentForTest();
    // one byte under the edge: low
    stub('storage', { estimate: async () => ({ quota: 500 * MiB, usage: 400 * MiB + 1 }) });
    recordEnvironment();
    await settle();
    expect(codes()).toEqual(['disk_low']);
  });
  it('records nothing when estimate rejects asynchronously', async () => {
    stub('storage', { estimate: () => Promise.reject(new Error('no')) });
    expect(() => recordEnvironment()).not.toThrow();
    await settle();
    expect(codes()).toEqual([]);
  });
  it('records sw_waiting only when a worker is waiting', async () => {
    stub('serviceWorker', { getRegistration: async () => ({ waiting: {} }) });
    recordEnvironment();
    await settle();
    expect(codes()).toEqual(['sw_waiting']);
    resetStepsForTest();
    resetEnvironmentForTest();
    stub('serviceWorker', { getRegistration: async () => ({ waiting: null }) });
    recordEnvironment();
    await settle();
    expect(codes()).toEqual([]);
  });
  it('keeps the memory and free storage for a later error report (PDK-162)', async () => {
    stub('deviceMemory', 4);
    stub('storage', { estimate: async () => ({ quota: 400 * MiB, usage: 100 * MiB }) });
    recordEnvironment();
    await settle();
    expect(deviceLimits).toMatchObject({ memory_gb: 4, free_storage: 'under_1gb' });
  });
  it('leaves out what the browser does not say', async () => {
    recordEnvironment();
    await settle();
    expect(deviceLimits).not.toHaveProperty('memory_gb');
    expect(deviceLimits).not.toHaveProperty('free_storage');
  });
  it('records once per page', () => {
    stub('deviceMemory', 1);
    recordEnvironment();
    resetStepsForTest();
    recordEnvironment();
    expect(codes()).toEqual([]);
  });
  it('records nothing and does not throw when estimate or getRegistration reject', async () => {
    stub('storage', {
      estimate: () => {
        throw new Error('no');
      },
    });
    stub('serviceWorker', { getRegistration: () => Promise.reject(new Error('no')) });
    expect(() => recordEnvironment()).not.toThrow();
    await settle();
    expect(codes()).toEqual([]);
  });
});
