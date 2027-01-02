import { expect } from '@playwright/test';

// Reads the 1.5px outline Download and its Drive arrow share (SIGN-51): a 1px border plus a 0.5px inset ring.

// Resolves a CSS custom property to the rgb string a computed style reports.
export const token = (page, name) => page.evaluate((n) => {
  const probe = document.createElement('div');
  probe.style.background = `var(${n})`;
  document.body.append(probe);
  const colour = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return colour;
}, name);

// The sides an inset ring paints, read from the computed box-shadow, with each ring's colour.
export async function frame(locator) {
  return locator.evaluate((el) => {
    const cs = getComputedStyle(el);
    const rings = [...cs.boxShadow.matchAll(/(rgba?\([^)]*\)) (-?[\d.]+)px (-?[\d.]+)px (-?[\d.]+)px (-?[\d.]+)px inset/g)].map(([, colour, x, y, , spread]) => ({ colour, x: +x, y: +y, spread: +spread }));
    const sides = new Set();
    for (const r of rings) {
      if (r.spread > 0) ['top', 'right', 'bottom', 'left'].forEach((s) => sides.add(s));
      if (r.x > 0) sides.add('left');
      if (r.x < 0) sides.add('right');
      if (r.y > 0) sides.add('top');
      if (r.y < 0) sides.add('bottom');
    }
    const widths = rings.map((r) => Math.max(Math.abs(r.x), Math.abs(r.y), r.spread));
    return {
      border: { top: cs.borderTopWidth, right: cs.borderRightWidth, bottom: cs.borderBottomWidth, left: cs.borderLeftWidth },
      borderColour: cs.borderTopColor,
      ringColours: [...new Set(rings.map((r) => r.colour))],
      ringWidths: [...new Set(widths)],
      sides: [...sides].sort(),
    };
  });
}

// A 1px border plus a 0.5px ring, both in `colour`, the ring on `sides` only.
export async function expectFrame(locator, colour, sides, what) {
  // Colours ease in (border-color transitions); the frame is read once the border has settled.
  await expect.poll(async () => (await frame(locator)).borderColour, { message: what, timeout: 3000 }).toBe(colour);
  const f = await frame(locator);
  const detail = `${what}: ${JSON.stringify(f)}`;
  for (const side of sides) expect(f.border[side], detail).toBe('1px');
  expect(f.borderColour, detail).toBe(colour);
  expect(f.ringColours, detail).toEqual([colour]);
  expect(f.ringWidths, detail).toEqual([0.5]);
  expect(f.sides, detail).toEqual([...sides].sort());
}
