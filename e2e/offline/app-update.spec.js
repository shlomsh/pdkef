import { test, expect } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { startTwoBuildServer } from './twoBuildServer.js';
import { makePdfBuffer as buildPdf } from '../support/pdf.js';
import { waitForIsland } from '../support/tool.js';

/*
 * MEM-10: tabs on an old build, a new build deployed. The next navigation in
 * any tab moves every tab onto the new build with its work intact, unless a
 * tab holds work a reload would lose; then the other tabs say why, quietly.
 * Only one build exists, so twoBuildServer.js serves its own origin and fakes
 * the deploy by changing the worker's build id and tagging every page with the
 * build that rendered it. What this proves that no unit test can: a real
 * waiting worker asking real tabs, a real takeover, a real controllerchange
 * reload in every tab, the old cache gone, and a draft that was still inside
 * its debounce window surviving. It does not single out the reload flush (the
 * reload lands after the debounce, and pagehide flushes too); the draft hooks'
 * unit tests pin that it awaits. Chromium only (a live service worker).
 */

test.skip(!existsSync('dist/precache-manifest.json'), 'needs a built dist/ (npm run build)');

// The critical deploy is the shipped CRITICAL_VERSION plus one (twoBuildServer), so its cache is
// named from the source, and bumping the constant for a real fix needs no spec edit.
const SHIPPED_CRITICAL = Number(/const CRITICAL_VERSION = (\d+);/.exec(readFileSync('public/sw.js', 'utf8'))[1]);
const CRITICAL_CACHE = new RegExp(`^pdkef-c${SHIPPED_CRITICAL + 1}-.*e2e$`);

let server;
let context;

test.beforeAll(async () => { server = await startTwoBuildServer(); });
test.afterAll(async () => { await server?.close(); });

test.beforeEach(async ({ browser }) => {
  server.setPhase('old');
  context = await browser.newContext({ baseURL: server.origin, serviceWorkers: 'allow' });
  // MEM-39: the worker registers only after a file was opened on the device.
  // These specs are about update mechanics, not that trigger (offline-workflows
  // covers it), so every page here starts as a device that has opened a file.
  await context.addInitScript(() => { try { localStorage.setItem('pdkef:file-opened', '1'); } catch {} });
  await context.addInitScript(recordLineAnswer);
});
test.afterEach(async () => { server.releaseHolds(); await context?.close(); });

// The page sets its update line from the waiting worker's status reply, in the same task, so once its
// latest question is answered a hidden line is the page's decision and not one it has yet to make.
function recordLineAnswer() {
  const answers = new WeakMap();
  const RealChannel = window.MessageChannel;
  window.MessageChannel = class extends RealChannel {
    constructor() {
      super();
      answers.set(this.port2, new Promise((resolve) => {
        this.port1.addEventListener('message', (event) => resolve(event.data), { once: true });
      }));
    }
  };
  let asked;
  let latest = new Promise((resolve) => { asked = resolve; });
  const post = ServiceWorker.prototype.postMessage;
  ServiceWorker.prototype.postMessage = function postMessage(message, transfer) {
    if (message?.type === 'pdkef:update-status') {
      latest = answers.get(transfer[0]);
      asked(latest);
    }
    return post.call(this, message, transfer);
  };
  window.__pdkefLineAnswer = async () => {
    let question;
    let answer;
    do {
      question = latest;
      answer = await question;
    } while (question !== latest);
    return answer;
  };
}
const lineAnswer = (page) => page.evaluate(() => window.__pdkefLineAnswer());
// Runs the forced takeover to its end in every worker; only a waiting one does anything.
const forcedTakeoverDone = () => Promise.all(context.serviceWorkers().map((worker) => worker.evaluate(() => tryForcedTakeover())));
const newerWorker = (page) => page.evaluate(async () => {
  const { installing, waiting } = await navigator.serviceWorker.getRegistration();
  return { installing: installing?.state ?? null, waiting: waiting?.state ?? null };
});

const makePdfBuffer = (label) => buildPdf(label, { title: false, lines: [{ text: label }] });

// A timeout here has been seen about once in sixty whole-file runs and never reproduced
// on demand (QUAL-55), so the failure carries what the tab and its registrations looked
// like: an active worker that never claimed this tab reads differently from no worker.
async function waitForController(page) {
  try {
    await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller !== null, null, {
      timeout: 20_000,
    });
  } catch (error) {
    const state = await page.evaluate(async () => ({
      url: location.href,
      controller: navigator.serviceWorker.controller?.state ?? null,
      fileOpened: localStorage.getItem('pdkef:file-opened'),
      registrations: (await navigator.serviceWorker.getRegistrations()).map((r) => ({
        active: r.active?.state ?? null, waiting: r.waiting?.state ?? null, installing: r.installing?.state ?? null,
      })),
    })).catch((e) => `unreadable: ${e.message}`);
    error.message += `\nno controller after 20 s: ${JSON.stringify(state)}`;
    throw error;
  }
}

// Registration happens after load; a first visit is uncontrolled until the
// worker activates and claims, so wait on the registration, then the control.
async function waitControlled(page) {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await waitForController(page);
}

async function addText(page, text, xRatio, yRatio) {
  const textTool = page.getByRole('toolbar', { name: 'PDF annotations' }).getByRole('button', { name: 'Text', exact: true });
  if ((await textTool.getAttribute('aria-pressed')) !== 'true') await textTool.click();
  const overlay = page.locator('[class*="page-overlay"]').first();
  await overlay.scrollIntoViewIfNeeded();
  const box = await overlay.boundingBox();
  if (!box) throw new Error('PDF overlay has no bounding box');
  await overlay.click({ position: { x: box.width * xRatio, y: box.height * yRatio } });
  const input = page.locator('[data-editor-element][data-editor-active] [data-editor-text-input]');
  await expect(input).toBeVisible();
  await input.fill(text);
  await expect(input).toHaveValue(text);
  await page.keyboard.press('Escape');
}

async function openWithFile(page, path, buffer) {
  await page.goto(path);
  await waitForIsland(page);
  const chooser = page.waitForEvent('filechooser');
  await page.getByText('Choose file', { exact: true }).click();
  await (await chooser).setFiles({ name: 'update-e2e.pdf', mimeType: 'application/pdf', buffer });
}

async function openSignWithFile(page, buffer) {
  await openWithFile(page, '/sign/?next=0', buffer);
  await expect(page.locator('[class*="page-overlay"]')).toBeVisible();
}

const checkForUpdate = (page) => page.evaluate(async () => {
  const registration = await navigator.serviceWorker.getRegistration();
  await registration.update();
});

const build = (page) => page.locator('meta[name="pdkef-e2e-build"]');
// The build that rendered the page, or null mid-navigation.
const buildOf = (page) => page.evaluate(() => document.querySelector('meta[name="pdkef-e2e-build"]')?.content ?? null)
  .catch(() => null);

const line = (page) => page.locator('[data-app-update]');

// MEM-35: a build caches a page on its first controlled visit, in the background.
// A deploy before that finishes leaves the page out of the old build, and the old
// worker can only answer it from the network, which serves the new build. A test
// that expects the old build to keep a page waits here, before it deploys.
const waitOldBuildHolds = (page, path) => {
  const closure = JSON.parse(readFileSync('dist/precache-manifest.json', 'utf8')).pages[path];
  return expect.poll(() => page.evaluate(async (urls) => {
    const keys = (await caches.keys()).filter((k) => k.startsWith('pdkef-'));
    if (keys.length !== 1) return false;
    const cache = await caches.open(keys[0]);
    const held = await Promise.all(urls.map((url) => cache.match(new URL(url, location.origin).href)));
    return held.every(Boolean);
  }, closure), { timeout: 15_000 }).toBe(true);
};

// Polled with evaluate: waitForFunction treats an async predicate's promise as
// truthy and returns at once, mid-install.
const waitForWaitingWorker = (page) => expect.poll(() => page.evaluate(async () => {
  const registration = await navigator.serviceWorker.getRegistration();
  return registration?.waiting?.state ?? null;
}), { timeout: 20_000 }).toBe('installed');

const ownCaches = (page) => page.evaluate(async () => (await caches.keys()).filter((k) => k.startsWith('pdkef-')));

test('one navigation moves two idle tabs onto the new build, work intact, with no line', async () => {
  const tabA = await context.newPage();
  await openSignWithFile(tabA, await makePdfBuffer('update e2e'));
  await addText(tabA, 'first edit', 0.3, 0.3);
  await expect(tabA.locator('[data-tool-shell]').getByText('Draft saved')).toBeVisible({ timeout: 10_000 });

  const tabB = await context.newPage();
  await tabB.goto('/merge/');
  await waitControlled(tabA);
  await waitControlled(tabB);
  await expect(build(tabA)).toHaveAttribute('content', 'old');

  server.setPhase('new');
  await checkForUpdate(tabB);
  await waitForWaitingWorker(tabB);
  // Sign keeps its work in drafts, so neither tab holds: nothing to say.
  for (const tab of [tabA, tabB]) {
    expect(await lineAnswer(tab)).toMatchObject({ ready: true });
    await expect(line(tab)).toBeHidden();
  }

  // A second edit, still inside the 700ms draft debounce when tab B navigates.
  await addText(tabA, 'second edit', 0.3, 0.55);
  // The test navigates tab B only: tab A must reload itself on
  // controllerchange. It was the context's first page, so it only came under
  // control when the old worker claimed it.
  const reloadedA = tabA.waitForEvent('load', { timeout: 30_000 });
  await expect(tabA.locator('[data-tool-shell]').getByText('Saving draft…')).toBeVisible();
  // Tab B gets a blank page that loads it again a second later, once the new
  // build is active (Playwright's locators stall on that refresh, so poll).
  await tabB.reload();
  await reloadedA;
  for (const tab of [tabA, tabB]) await expect.poll(() => buildOf(tab), { timeout: 15_000 }).toBe('new');

  await expect.poll(() => ownCaches(tabB)).toEqual([expect.stringMatching(/e2e$/)]);

  // Tab A restores its document from the draft: both edits, the last included.
  await waitForIsland(tabA);
  await expect(tabA.locator('[class*="page-overlay"]')).toBeVisible({ timeout: 15_000 });
  await expect(tabA.locator('[data-editor-element]')).toHaveCount(2, { timeout: 15_000 });
  await expect.poll(() => tabA.locator('[data-editor-text-input]').evaluateAll((els) => els.map((el) => el.value).sort()))
    .toEqual(['first edit', 'second edit']);
});

test('a file open in a tool without drafts holds the update, and only the other tab says so', async () => {
  const busy = await context.newPage();
  await openWithFile(busy, '/compress/', await makePdfBuffer('held e2e'));
  await expect(busy.locator('[data-tool-shell]')).toBeVisible();

  const other = await context.newPage();
  await other.goto('/merge/');
  await waitControlled(busy);
  await waitControlled(other);
  await waitOldBuildHolds(other, '/merge/');

  server.setPhase('new');
  await checkForUpdate(other);
  await waitForWaitingWorker(other);

  await expect(line(other)).toBeVisible({ timeout: 10_000 });
  await expect(line(other)).toContainText("It loads once you're done in your other PDkef tab.");
  expect(await lineAnswer(busy)).toMatchObject({ ready: true });
  await expect(line(busy)).toBeHidden();

  // The idle tab's own navigation cannot take the busy tab's work with it.
  await other.reload();
  await expect(build(other)).toHaveAttribute('content', 'old');
  await expect(build(busy)).toHaveAttribute('content', 'old');
  await expect(busy.locator('[data-tool-shell]')).toBeVisible();
  await expect(line(other)).toBeVisible({ timeout: 10_000 });

  // Dismissed, it stays hidden for this page.
  await other.locator('[data-app-update-dismiss]').click();
  await expect(line(other)).toBeHidden();

  // Leaving the file is the busy tab's own choice: that navigation updates both.
  const reloadedOther = other.waitForEvent('load', { timeout: 30_000 });
  await busy.goto('/merge/');
  await reloadedOther;
  for (const tab of [busy, other]) await expect.poll(() => buildOf(tab), { timeout: 15_000 }).toBe('new');
  await expect.poll(() => ownCaches(other)).toEqual([expect.stringMatching(/e2e$/)]);
});

test('no update line without a waiting worker', async () => {
  const tab = await context.newPage();
  await tab.goto('/merge/');
  await waitControlled(tab);
  // update() resolves only after a changed worker has started installing.
  await checkForUpdate(tab);
  expect(await newerWorker(tab)).toEqual({ installing: null, waiting: null });
  await expect(tab.locator('[data-app-update]')).toBeHidden();
});

// The silent path: one tab can switch builds at its own next navigation
// without pulling a cache out from under anyone, so it never sees the line.
test('a single tab never sees the line and lands on the new build at its next reload, work intact', async () => {
  const tab = await context.newPage();
  await openSignWithFile(tab, await makePdfBuffer('silent update e2e'));
  await addText(tab, 'first edit', 0.3, 0.3);
  await expect(tab.locator('[data-tool-shell]').getByText('Draft saved')).toBeVisible({ timeout: 10_000 });
  await waitControlled(tab);

  server.setPhase('new');
  await checkForUpdate(tab);
  await waitForWaitingWorker(tab);
  expect(await lineAnswer(tab)).toMatchObject({ ready: true });
  await expect(line(tab)).toBeHidden();

  await tab.reload();
  await expect.poll(() => buildOf(tab), { timeout: 15_000 }).toBe('new');
  await expect.poll(() => ownCaches(tab)).toEqual([expect.stringMatching(/e2e$/)]);
  await expect(tab.locator('[data-editor-text-input]')).toHaveValue('first edit', { timeout: 15_000 });
});

// MEM-40: every install stores the / document, so the next build used to read it as "the home
// page was held" and installed the home page's whole closure for a person who only used a tool.
test('an update carries the tool a tab used, and no file only the home page needs', async () => {
  const manifest = JSON.parse(readFileSync('dist/precache-manifest.json', 'utf8'));
  const toolPage = '/sign/';
  // What the home page loads and the tool page does not (/shared/home.js, its sheets).
  const homeOnly = manifest.pages['/'].filter((url) => url !== '/' && !manifest.pages[toolPage].includes(url));
  expect(homeOnly).toContain('/shared/home.js');

  const tab = await context.newPage();
  await openSignWithFile(tab, await makePdfBuffer('home not carried e2e'));
  await waitControlled(tab);
  await waitOldBuildHolds(tab, toolPage);

  server.setPhase('new');
  await checkForUpdate(tab);
  await waitForWaitingWorker(tab);
  await tab.reload();
  await expect.poll(() => buildOf(tab), { timeout: 15_000 }).toBe('new');

  const held = await tab.evaluate(async ({ urls }) => {
    const [key] = (await caches.keys()).filter((k) => k.startsWith('pdkef-'));
    const cache = await caches.open(key);
    return Promise.all(urls.map(async (url) => [url, !!await cache.match(new URL(url, location.origin).href)]));
  }, { urls: [...manifest.pages[toolPage], ...homeOnly] });
  const heldUrls = new Set(held.filter(([, there]) => there).map(([url]) => url));
  expect(manifest.pages[toolPage].filter((url) => !heldUrls.has(url))).toEqual([]);
  expect(homeOnly.filter((url) => heldUrls.has(url))).toEqual([]);
});

// A late request from the document being replaced reaches the old worker as it
// stops; Chromium restarts it, and the takeover page's refresh must still be answered.
test('a late request from the page being replaced does not strand the tab on the takeover page', async () => {
  const tab = await context.newPage();
  await openSignWithFile(tab, await makePdfBuffer('late request e2e'));
  await waitControlled(tab);

  server.setPhase('new');
  await checkForUpdate(tab);
  await waitForWaitingWorker(tab);

  await tab.evaluate(() => {
    const poke = () => { for (let i = 0; i < 3; i++) fetch('/robots.txt', { keepalive: true }).catch(() => {}); };
    addEventListener('beforeunload', poke);
    addEventListener('pagehide', poke);
  });
  await tab.reload();
  await expect.poll(() => buildOf(tab), { timeout: 15_000 }).toBe('new');
});

// PDK-58: clients.claim() passes over a page whose navigation is still waiting for its response,
// and that page then commits with an active worker and no controller. The server holds the
// install until the second tab has asked for its page, and that page until the claim is done.
test('a tab opened while the first worker is taking control still gets it, and works offline', async () => {
  const install = server.hold((req) => req.url === '/precache-manifest.json');
  const navigation = server.hold((req) => req.url === '/merge/' && req.headers['sec-fetch-mode'] === 'navigate');
  const first = await context.newPage();
  await openWithFile(first, '/compress/', await makePdfBuffer('claim e2e'));
  const second = await context.newPage();
  const navigations = navigationsOf(second);
  const arrived = second.goto('/merge/');
  try {
    await navigation.requested;
    install.release();
    await waitControlled(first);
  } finally {
    // The server is shared: a request left waiting would hang the next test.
    install.release();
    navigation.release();
  }
  await arrived;

  await waitControlled(second);
  await waitOldBuildHolds(second, '/merge/');
  // Taking control late is not an update: nothing reloads the page.
  expect(navigations.count).toBe(1);
  await context.setOffline(true);
  await second.reload();
  await expect(second.locator('h1')).toBeVisible();
});

// A refresh is missed the same way, and is not a hard reload: it started before the worker was
// active. `?next=0` keeps the held page apart from the /merge/ the install itself fetches.
test('a tab refreshed while the first worker is taking control still gets it', async () => {
  const install = server.hold((req) => req.url === '/precache-manifest.json');
  const second = await context.newPage();
  await second.goto('/merge/?next=0');
  await install.requested;
  const navigation = server.hold((req) => req.url === '/merge/?next=0' && req.headers['sec-fetch-mode'] === 'navigate');
  const arrived = second.reload();
  try {
    await navigation.requested;
    const first = await context.newPage();
    await first.goto('/compress/');
    install.release();
    await waitControlled(first);
  } finally {
    install.release();
    navigation.release();
  }
  await arrived;

  await waitControlled(second);
  await waitOldBuildHolds(second, '/merge/');
});

// Offline stays whole: activation deletes the old cache, so a build only takes
// over online. Offline, the reload keeps the old build working; back online,
// the next reload switches.
test('offline, a single tab keeps the old build until it is back online', async () => {
  const tab = await context.newPage();
  await tab.goto('/merge/');
  await waitControlled(tab);
  await waitOldBuildHolds(tab, '/merge/');

  server.setPhase('new');
  await checkForUpdate(tab);
  await waitForWaitingWorker(tab);

  await context.setOffline(true);
  await tab.reload();
  await expect(build(tab)).toHaveAttribute('content', 'old');
  await expect(tab.locator('h1')).toBeVisible();
  await lineAnswer(tab);
  await expect(tab.locator('[data-app-update]')).toBeHidden();

  await context.setOffline(false);
  await tab.reload();
  await expect.poll(() => buildOf(tab), { timeout: 15_000 }).toBe('new');
});

// MEM-13: a build that bumps CRITICAL_VERSION does not wait for a navigation or
// for a file open in a draftless tool. The test never navigates: discovery is
// what a real tab does (registration.update() on visible, online and hourly),
// and the rest is the worker asking every tab, then taking over.

// Records, from outside the page, every moment the line is shown in its critical
// state. The binding survives the reload that follows, which a page-side flag
// would not, and the reload lands too soon after the line to poll for it.
async function watchCriticalLine(page, seen, onSeen) {
  await page.exposeFunction('__pdkefCriticalSeen', () => { seen.add(page); onSeen?.(); });
  await page.evaluate(() => {
    const el = document.querySelector('[data-app-update]');
    const report = () => {
      if (!el.hidden && el.dataset.appUpdateState === 'critical') window.__pdkefCriticalSeen();
    };
    new MutationObserver(report).observe(el, { attributes: true, attributeFilter: ['hidden', 'data-app-update-state'] });
    report();
  });
}

const controlledBy = (page) => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL ?? null);
const navigationsOf = (page) => {
  const counter = { count: 0 };
  page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) counter.count += 1; });
  return counter;
};

async function twoTabsOneHoldingCompress() {
  const busy = await context.newPage();
  await openWithFile(busy, '/compress/', await makePdfBuffer('critical e2e'));
  await expect(busy.locator('[data-tool-shell]')).toBeVisible();
  const other = await context.newPage();
  await other.goto('/merge/');
  await waitControlled(busy);
  await waitControlled(other);
  return [busy, other];
}

test('a critical build reaches two tabs with no navigation, even past a file open in Compress', async () => {
  const [busy, other] = await twoTabsOneHoldingCompress();
  const seen = new Set();
  let bothSeenNow;
  const bothSeen = new Promise((resolve) => { bothSeenNow = resolve; });
  const onSeen = () => { if (seen.size === 2) bothSeenNow(); };
  for (const tab of [busy, other]) await watchCriticalLine(tab, seen, onSeen);
  const navigations = [navigationsOf(busy), navigationsOf(other)];

  server.setPhase('critical');
  await checkForUpdate(other);

  // The ordinary build above would leave the busy tab silent and untouched;
  // the critical one shows the force line in both.
  await test.step('both tabs show the critical line', async () => { await bothSeen; });

  // Both reload on the worker's controllerchange; nobody navigated them.
  for (const tab of [busy, other]) {
    await expect.poll(() => buildOf(tab), { timeout: 30_000 }).toBe('critical');
    await waitForController(tab);
  }
  expect(navigations.map((n) => n.count)).toEqual([1, 1]);
  expect(await controlledBy(busy)).toBe(await controlledBy(other));
  await expect.poll(() => ownCaches(other)).toEqual([expect.stringMatching(CRITICAL_CACHE)]);
});

test('offline, a critical build does nothing and shows nothing until back online', async () => {
  const [busy, other] = await twoTabsOneHoldingCompress();
  const seen = new Set();
  let bothSeenNow;
  const bothSeen = new Promise((resolve) => { bothSeenNow = resolve; });
  const onSeen = () => { if (seen.size === 2) bothSeenNow(); };
  for (const tab of [busy, other]) await watchCriticalLine(tab, seen, onSeen);
  const navigations = [navigationsOf(busy), navigationsOf(other)];
  const before = await controlledBy(other);

  server.setPhase('critical');
  await context.setOffline(true);
  await checkForUpdate(other).catch(() => {});
  // The new worker's fetches usually get past the offline switch and it installs; sometimes they
  // do not and it is dropped. Installed, its readiness check is what must refuse, in the answer it gives
  // the tabs and in the takeover it tries by itself.
  await expect.poll(async () => (await newerWorker(other)).installing, { timeout: 20_000 }).toBeNull();
  const answers = (await newerWorker(other)).waiting ? await Promise.all([busy, other].map(lineAnswer)) : [];
  expect(answers.filter((answer) => answer.ready)).toEqual([]);
  if (answers.length) await forcedTakeoverDone();
  expect(seen.size).toBe(0);
  for (const tab of [busy, other]) await expect(line(tab)).toBeHidden();
  expect(navigations.map((n) => n.count)).toEqual([0, 0]);
  expect(await controlledBy(other)).toBe(before);
  for (const tab of [busy, other]) expect(await buildOf(tab)).toBe('old');

  // Back online the tabs find the build on their own (the online event); no
  // call from the test and no navigation.
  await context.setOffline(false);
  for (const tab of [busy, other]) {
    await expect.poll(() => buildOf(tab), { timeout: 30_000 }).toBe('critical');
    await waitForController(tab);
  }
  await bothSeen;
  await expect.poll(() => ownCaches(other)).toEqual([expect.stringMatching(CRITICAL_CACHE)]);
});
