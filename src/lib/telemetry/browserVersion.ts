/** The browser's own main version: the brand's number before the Chromium one under it, and never a WebView's `Version/4.0`. Pure. */
export function browserVersion(ua: string): number | undefined {
  const hit = /(?:SamsungBrowser|EdgiOS|EdgA?|OPR|CriOS|FxiOS|Firefox)\/(\d{1,4})/.exec(ua)
    ?? /Chrome\/(\d{1,4})/.exec(ua) ?? /Version\/(\d{1,4})/.exec(ua);
  return hit ? Number(hit[1]) : undefined;
}
