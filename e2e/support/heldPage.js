import http from 'node:http';

// A page streams, so a browser can paint after part of it is parsed. This is a tiny proxy of `path`
// that sends the HTML up to `cutAt(html)` and holds the rest until `release()`. `stylesheetsDone`
// resolves once the browser has fetched every stylesheet linked in the part already sent, so the
// page has all it needs to paint what it has.
export async function startHeldPage(baseURL, path, cutAt) {
  const pending = new Set();
  let release;
  const released = new Promise((resolve) => { release = resolve; });
  let markDone;
  const stylesheetsDone = new Promise((resolve) => { markDone = resolve; });
  const server = http.createServer(async (req, res) => {
    const upstream = await fetch(new URL(req.url, baseURL), { headers: { 'accept-encoding': 'identity' } });
    const body = Buffer.from(await upstream.arrayBuffer());
    const headers = Object.fromEntries(upstream.headers);
    for (const name of ['content-length', 'content-encoding', 'transfer-encoding']) delete headers[name];
    if (req.url !== path) {
      res.writeHead(upstream.status, headers);
      res.end(body);
      if (pending.delete(req.url) && pending.size === 0) markDone();
      return;
    }
    const html = body.toString();
    const cut = cutAt(html);
    if (cut < 0) throw new Error(`the point to hold the HTML of ${path} at was not found`);
    const first = html.slice(0, cut);
    // A <noscript> stylesheet is never fetched here.
    const linked = first.replace(/<noscript>[\s\S]*?<\/noscript>/g, '');
    for (const match of linked.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)) pending.add(match[1]);
    if (pending.size === 0) markDone();
    res.writeHead(200, headers);
    res.write(first);
    await released;
    res.end(html.slice(cut));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}${path}`,
    stylesheetsDone,
    release,
    close: async () => {
      release();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

// Waits for a condition on a held page. `waitForFunction` checks once per animation frame by default,
// and a page that rightly holds its first paint runs none, so this one checks on a timer.
export function waitWhileHeld(page, condition) {
  return page.waitForFunction(condition, null, { polling: 50 });
}

// Whether the page gets two animation frames within a second. While rendering is held back no frame
// can run, so the wait ends at the cap with false.
export function paintOpportunities(page) {
  return page.evaluate(() => new Promise((resolve) => {
    const cap = setTimeout(() => resolve(false), 1000);
    let frames = 0;
    const tick = () => {
      if (++frames === 2) { clearTimeout(cap); resolve(true); } else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }));
}
