# Blur ideas, parked 2026-12-28

Not on main. Shlomi: a separate, nice-to-have feature, on a branch, with its own tests.

1. **Made-up blur** (this branch's code, `docs/blur-made-up.md`). Safe, but loses the hint of what was there. On hold.
2. **Format kept.** Before blurring, digits become `8` and letters `n` or `H` in a plain font; length, spaces, slashes and
   hyphens stay. 40 of 40 different nine digit numbers saved the same picture, so the attack did no better than guessing.
   `mk.py` builds the prototype from this branch's files, `run.cjs` exports with it, `attack.py` attacks. Scans, drawn
   signatures and photos have no characters to swap: the prototype leaves them blank, and they need their own answer.
3. **Strength from size.** Save one base strength, work out each element's strength from it and the element's size, and
   work back to the base when the slider moves. Today: radius = strength x max(height, 24pt); width is ignored.
