type Box = [left: number, top: number, right: number, bottom: number];

/** A night sky of round dots, one path per brightness, the same on every build. `keepOff` holds it clear of words. */
export function stars(width: number, height: number, count: number, keepOff: Box[]): string[] {
  const paths = ['', '', ''];
  let seed = 7;
  const next = (below: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % below;
  for (let i = 0; i < count; i++) {
    const [x, y] = [next(width), next(height)];
    if (keepOff.some(([l, t, r, b]) => x >= l && x <= r && y >= t && y <= b)) continue;
    paths[i % 3] += `M${x} ${y}h0`;
  }
  return paths;
}
