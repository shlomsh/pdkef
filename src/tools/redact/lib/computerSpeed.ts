/** How this computer does, asked only after a slow save so that the save's time can be read against it (PDK-249). */

/** Whether the browser draws with a graphics card, never which one. */
function graphics(): 'card' | 'software' | 'none' | 'unknown' {
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    if (!gl) return 'none';
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name) ? 'software' : 'card';
  } catch {
    // expected: a browser that refuses to say
    return 'unknown';
  }
}

/** How long one fixed sum takes, to tell a slow computer from slow work. */
function fixedWorkMs(): number {
  const started = performance.now();
  // Stored, or the browser may leave the loop out.
  const kept = new Int32Array(1024);
  for (let i = 1; i < 5_000_000; i += 1) kept[i & 1023] = Math.imul(kept[(i - 1) & 1023], 31) + i;
  return Math.round((performance.now() - started) * 10) / 10;
}

export const computerSpeed = () => ({ graphics: graphics(), fixed_work: fixedWorkMs() });
